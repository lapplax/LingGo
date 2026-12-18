import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRuntimeBridge } from './runtime-bridge.mjs';

function makeTempRepo() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'linggo-bridge-test-'));
}

test('writeStatus creates .runtime/status.json with expected fields', () => {
  const repoRoot = makeTempRepo();
  try {
    const bridge = createRuntimeBridge({
      repoRoot,
      getBranch: () => 'main',
    });
    const status = bridge.writeStatus();
    assert.ok(status);
    assert.equal(status.mode, 'watch-only');
    assert.equal(status.branch, 'main');
    assert.equal(status.pid, process.pid);
    assert.ok(Array.isArray(status.services));
    assert.equal(status.services[0].name, 'runtime-bridge');
    assert.equal(status.services[0].running, true);

    const onDisk = JSON.parse(fs.readFileSync(bridge.statusFile, 'utf8'));
    assert.equal(onDisk.pid, process.pid);
    assert.equal(onDisk.branch, 'main');
  } finally {
    fs.rmSync(repoRoot, { recursive: true, force: true });
  }
});

test('handleReloadTrigger unlinks RELOAD, keeps services alive on failure, and stops on success', () => {
  const repoRoot = makeTempRepo();
  try {
    const calls = [];
    let restarted = 0;

    const failBridge = createRuntimeBridge({
      repoRoot,
      devMode: true,
      getBranch: () => 'main',
      runCommand: (cmd, args) => {
        calls.push({ cmd, args });
        return { status: 1, stdout: '', stderr: 'check failed' };
      },
    });
    fs.mkdirSync(failBridge.runtimeDir, { recursive: true });
    fs.writeFileSync(
      failBridge.reloadFile,
      JSON.stringify({ check_consumer: true, restart: true, reason: 'fail-case' }),
      'utf8'
    );
    const failRes = failBridge.handleReloadTrigger(() => {
      restarted += 1;
    });
    assert.equal(fs.existsSync(failBridge.reloadFile), false);
    assert.equal(failRes.ok, false);
    assert.equal(failRes.build_rc, 1);
    assert.equal(failRes.restarting, false);
    assert.equal(restarted, 0);

    const okBridge = createRuntimeBridge({
      repoRoot,
      devMode: true,
      getBranch: () => 'main',
      runCommand: (cmd, args) => {
        calls.push({ cmd, args });
        return { status: 0, stdout: 'ok', stderr: '' };
      },
    });
    fs.writeFileSync(
      okBridge.reloadFile,
      JSON.stringify({ git_push: true, tags: true, restart: true, reason: 'push-and-restart' }),
      'utf8'
    );
    const okRes = okBridge.handleReloadTrigger(() => {
      restarted += 1;
    });
    assert.equal(fs.existsSync(okBridge.reloadFile), false);
    assert.equal(okRes.ok, true);
    assert.equal(okRes.restarting, true);
    assert.equal(restarted, 1);
    assert.deepEqual(calls.at(-1), {
      cmd: 'git',
      args: ['push', '-u', 'origin', 'main', '--tags'],
    });
  } finally {
    fs.rmSync(repoRoot, { recursive: true, force: true });
  }
});

test('handleReloadTrigger blocks unsafe git push branches', () => {
  const repoRoot = makeTempRepo();
  try {
    const bridge = createRuntimeBridge({
      repoRoot,
      getBranch: () => 'HEAD',
      runCommand: () => {
        throw new Error('should not run');
      },
    });
    fs.mkdirSync(bridge.runtimeDir, { recursive: true });
    fs.writeFileSync(bridge.reloadFile, JSON.stringify({ git_push: true }), 'utf8');
    const res = bridge.handleReloadTrigger();
    assert.equal(res.ok, false);
    assert.match(res.checks[0].output, /Refused git push/);
  } finally {
    fs.rmSync(repoRoot, { recursive: true, force: true });
  }
});

test('handleReloadTrigger runs whitelisted cross-project sync/status actions and blocks arbitrary paths', () => {
  const repoRoot = makeTempRepo();
  try {
    const calls = [];
    const bridge = createRuntimeBridge({
      repoRoot,
      getBranch: () => 'main',
      runCommand: (cmd, args) => {
        calls.push({ cmd, args });
        return { status: 0, stdout: 'ok', stderr: '' };
      },
    });
    fs.mkdirSync(bridge.runtimeDir, { recursive: true });
    fs.writeFileSync(
      path.join(bridge.runtimeDir, 'hosts.json'),
      JSON.stringify({ 'custom-host': '/tmp/custom-host-repo' }),
      'utf8'
    );

    const status = bridge.writeStatus();
    assert.ok(status.allowed_hosts.includes('bbg-official-2026'));
    assert.ok(status.allowed_hosts.includes('custom-host'));

    fs.writeFileSync(
      bridge.reloadFile,
      JSON.stringify({
        sync_from_host: { target: 'bbg-official-2026', apply: true },
        sync_ui: { command: 'verify', target: 'game-test-sg' },
        host_status: ['travel-bill', 'custom-host'],
        reason: 'cross-project-test',
      }),
      'utf8'
    );
    const okRes = bridge.handleReloadTrigger();
    assert.equal(okRes.ok, true);
    assert.deepEqual(calls, [
      {
        cmd: 'node',
        args: ['scripts/sync-from-host.mjs', '/Users/jaymini/Code/bbg/bbg-official-2026', '--apply'],
      },
      {
        cmd: 'node',
        args: ['scripts/sync-ui.mjs', 'verify', '/Users/jaymini/Code/game-test-sg'],
      },
      {
        cmd: 'git',
        args: ['-C', '/Users/jaymini/Code/lab/travel-bill', 'status', '-sb'],
      },
      {
        cmd: 'git',
        args: ['-C', '/tmp/custom-host-repo', 'status', '-sb'],
      },
    ]);

    // Raw filesystem path must be rejected
    fs.writeFileSync(
      bridge.reloadFile,
      JSON.stringify({ host_status: '/Users/jaymini/Code/bbg/bbg-official-2026' }),
      'utf8'
    );
    const rawPathRes = bridge.handleReloadTrigger();
    assert.equal(rawPathRes.ok, false);
    assert.match(rawPathRes.checks[0].output, /Refused non-whitelisted host target/);

    // Unsafe sync_ui subcommand must be rejected
    fs.writeFileSync(
      bridge.reloadFile,
      JSON.stringify({ sync_ui: { command: 'rm -rf', target: 'game-test-sg' } }),
      'utf8'
    );
    const badCmdRes = bridge.handleReloadTrigger();
    assert.equal(badCmdRes.ok, false);
    assert.match(badCmdRes.checks[0].output, /Refused unsafe sync_ui command/);
  } finally {
    fs.rmSync(repoRoot, { recursive: true, force: true });
  }
});

test('handleReloadTrigger runs whitelisted read-only host_inspect and blocks traversal', () => {
  const repoRoot = makeTempRepo();
  const hostRoot = makeTempRepo();
  try {
    fs.writeFileSync(
      path.join(hostRoot, 'linggo-ui.lock.json'),
      JSON.stringify({ name: 'linggo-ui', version: '1.3.0' }),
      'utf8'
    );
    fs.mkdirSync(path.join(hostRoot, 'packages/gm-ui'), { recursive: true });
    fs.mkdirSync(path.join(hostRoot, 'node_modules/ignored'), { recursive: true });
    fs.writeFileSync(path.join(hostRoot, 'packages/gm-ui/index.ts'), 'export {};', 'utf8');

    const bridge = createRuntimeBridge({
      repoRoot,
      getBranch: () => 'main',
      allowedHosts: { 'mock-host': hostRoot },
    });
    fs.mkdirSync(bridge.runtimeDir, { recursive: true });

    fs.writeFileSync(
      bridge.reloadFile,
      JSON.stringify({
        host_inspect: [
          { target: 'mock-host', action: 'read_lock' },
          { target: 'mock-host', action: 'list_dir', path: 'packages/gm-ui' },
        ],
        reason: 'inspect-test',
      }),
      'utf8'
    );
    const okRes = bridge.handleReloadTrigger();
    assert.equal(okRes.ok, true);
    assert.match(okRes.checks[0].output, /"version"\s*:\s*"1\.3\.0"/);
    assert.equal(okRes.checks[1].output, 'file index.ts');

    // Path traversal must be rejected
    fs.writeFileSync(
      bridge.reloadFile,
      JSON.stringify({
        host_inspect: { target: 'mock-host', action: 'list_dir', path: '../etc' },
      }),
      'utf8'
    );
    const travRes = bridge.handleReloadTrigger();
    assert.equal(travRes.ok, false);
    assert.match(travRes.checks[0].output, /Refused path traversal/);

    // Unknown action must be rejected
    fs.writeFileSync(
      bridge.reloadFile,
      JSON.stringify({
        host_inspect: { target: 'mock-host', action: 'write_file' },
      }),
      'utf8'
    );
    const badActionRes = bridge.handleReloadTrigger();
    assert.equal(badActionRes.ok, false);
    assert.match(badActionRes.checks[0].output, /Refused unsafe host_inspect action/);
  } finally {
    fs.rmSync(repoRoot, { recursive: true, force: true });
    fs.rmSync(hostRoot, { recursive: true, force: true });
  }
});

test('handleReloadTrigger runs demo_install, demo_typecheck, and demo_build actions in demo mode', () => {
  const repoRoot = makeTempRepo();
  try {
    const calls = [];
    let restarted = 0;
    const bridge = createRuntimeBridge({
      repoRoot,
      demoMode: true,
      getBranch: () => 'main',
      runCommand: (cmd, args) => {
        calls.push({ cmd, args });
        return { status: 0, stdout: 'ok', stderr: '' };
      },
    });
    fs.mkdirSync(bridge.runtimeDir, { recursive: true });
    const status = bridge.writeStatus();
    assert.equal(status.mode, 'demo');
    assert.equal(status.services[1].name, 'demo-next-dev');
    assert.equal(status.services[1].port, 3210);

    fs.writeFileSync(
      bridge.reloadFile,
      JSON.stringify({
        demo_install: true,
        demo_typecheck: true,
        demo_build: true,
        restart: true,
        reason: 'demo-ci-test',
      }),
      'utf8'
    );
    const res = bridge.handleReloadTrigger(() => {
      restarted += 1;
    });
    assert.equal(res.ok, true);
    assert.equal(res.restarting, true);
    assert.equal(restarted, 1);
    assert.deepEqual(calls, [
      { cmd: 'npm', args: ['--prefix', 'demo', 'install', '--no-audit', '--no-fund'] },
      { cmd: 'npm', args: ['--prefix', 'demo', 'run', 'typecheck'] },
      { cmd: 'npm', args: ['--prefix', 'demo', 'run', 'build'] },
    ]);
  } finally {
    fs.rmSync(repoRoot, { recursive: true, force: true });
  }
});
