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
