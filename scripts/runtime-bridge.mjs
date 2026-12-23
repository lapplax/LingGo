#!/usr/bin/env node
/**
 * Repo-local .runtime/ file bridge for LingGo.
 *
 * Protocol:
 *   - .runtime/status.json        : written atomically on startup, reload, and every 30s
 *   - .runtime/RELOAD             : trigger file written by agent (unlinked immediately on read)
 *   - .runtime/reload-result.json : written atomically after executing requested checks/push/restart
 *
 * Usage:
 *   node scripts/runtime-bridge.mjs            -> watch-only mode (default for library repo)
 *   node scripts/runtime-bridge.mjs --dev      -> also supervises examples/nextjs `npm run dev`
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_REPO_ROOT = path.resolve(__dirname, '..');

export function buildEnrichedPath(basePath = process.env.PATH || '') {
  const home = os.homedir();
  const candidates = [
    '/opt/homebrew/bin',
    '/usr/local/bin',
    path.join(home, '.volta', 'bin'),
    path.join(home, '.fnm', 'current', 'bin'),
  ];

  const nvmDir = path.join(home, '.nvm', 'versions', 'node');
  try {
    if (fs.existsSync(nvmDir)) {
      const versions = fs.readdirSync(nvmDir).sort().reverse();
      for (const v of versions.slice(0, 3)) {
        candidates.push(path.join(nvmDir, v, 'bin'));
      }
    }
  } catch {
    // ignore nvm scan errors
  }

  const existing = basePath.split(path.delimiter).filter(Boolean);
  const merged = [];
  for (const p of [...candidates, ...existing]) {
    if (p && !merged.includes(p)) {
      merged.push(p);
    }
  }
  return merged.join(path.delimiter);
}

export function writeJsonAtomic(filePath, data) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = path.join(
    dir,
    `.${path.basename(filePath)}.${process.pid}.${Date.now()}.tmp`
  );
  const payload = `${JSON.stringify(data, null, 2)}\n`;
  const fd = fs.openSync(tmpPath, 'w');
  try {
    fs.writeFileSync(fd, payload, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmpPath, filePath);
}

export function getGitVersion(repoRoot) {
  try {
    const res = spawnSync('git', ['rev-parse', '--short', 'HEAD'], {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: 3000,
    });
    if (res.status === 0 && res.stdout) {
      return res.stdout.trim();
    }
  } catch {
    // ignore
  }
  return 'unknown';
}

export function getCurrentGitBranch(repoRoot) {
  try {
    const res = spawnSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: 3000,
    });
    if (res.status === 0 && res.stdout) {
      return res.stdout.trim();
    }
  } catch {
    // ignore
  }
  return '';
}

const PROTECTED_GIT_BRANCHES = new Set(['prod', 'production', 'HEAD', '']);
const SAFE_TAG_RE = /^[a-zA-Z0-9._/-]{1,64}$/;
const SAFE_HOST_KEY_RE = /^[a-zA-Z0-9._-]{1,64}$/;
const ALLOWED_SYNC_UI_COMMANDS = new Set(['init', 'sync', 'push-back', 'verify']);
const ALLOWED_INSPECT_ACTIONS = new Set(['read_lock', 'list_dir']);
const INSPECT_SKIP_DIRS = new Set(['node_modules', '.git', '.next', 'dist']);

function resolveSafeRelativePath(hostPath, rawRelPath) {
  const rel = typeof rawRelPath === 'string' && rawRelPath.trim() ? rawRelPath.trim() : '.';
  if (rel.includes('\0') || path.isAbsolute(rel)) {
    return { ok: false, reason: `Refused unsafe inspect path: "${rel}"` };
  }
  const parts = rel.split(/[\\/]+/).filter(Boolean);
  if (parts.includes('..')) {
    return { ok: false, reason: `Refused path traversal in inspect path: "${rel}"` };
  }
  const base = path.resolve(hostPath);
  const target = path.resolve(base, rel);
  const checkRel = path.relative(base, target);
  if (checkRel.startsWith('..') || path.isAbsolute(checkRel)) {
    return { ok: false, reason: `Refused inspect path outside host root: "${rel}"` };
  }
  return { ok: true, rel: checkRel || '.', target };
}

export function runHostInspect({ hostPath, action, relPath }) {
  if (!fs.existsSync(hostPath)) {
    return { status: 1, stdout: '', stderr: `Host directory not found: ${hostPath}` };
  }
  if (action === 'read_lock') {
    const lockFile = path.join(hostPath, 'linggo-ui.lock.json');
    if (!fs.existsSync(lockFile)) {
      return { status: 1, stdout: '', stderr: 'linggo-ui.lock.json not found in host repo' };
    }
    const text = fs.readFileSync(lockFile, 'utf8');
    return { status: 0, stdout: text.trim(), stderr: '' };
  }
  if (action === 'list_dir') {
    const safe = resolveSafeRelativePath(hostPath, relPath);
    if (!safe.ok) {
      return { status: 1, stdout: '', stderr: safe.reason };
    }
    if (!fs.existsSync(safe.target)) {
      return { status: 1, stdout: '', stderr: `Directory not found: ${safe.rel}` };
    }
    const stat = fs.statSync(safe.target);
    if (!stat.isDirectory()) {
      return { status: 1, stdout: '', stderr: `Not a directory: ${safe.rel}` };
    }
    const entries = fs
      .readdirSync(safe.target, { withFileTypes: true })
      .filter((d) => !INSPECT_SKIP_DIRS.has(d.name))
      .map((d) => `${d.isDirectory() ? 'dir ' : 'file'} ${d.name}`)
      .sort()
      .slice(0, 200);
    return { status: 0, stdout: entries.join('\n') || '(empty)', stderr: '' };
  }
  return { status: 1, stdout: '', stderr: `Refused unsafe host_inspect action: "${action}"` };
}

export const DEFAULT_ALLOWED_HOSTS = {
  'bbg-official-2026': '/Users/jaymini/Code/bbg/bbg-official-2026',
  'web-gm-2027': '/Users/jaymini/Code/bbg/web-gm-2027',
  'kaiwu': '/Users/jaymini/Code/bbg/kaiwu',
  'game-test-sg': '/Users/jaymini/Code/game-test-sg',
  'travel-bill': '/Users/jaymini/Code/lab/travel-bill',
};

export function loadAllowedHosts(repoRoot, extraHosts = null) {
  const merged = { ...DEFAULT_ALLOWED_HOSTS };
  const hostsFile = path.join(repoRoot, '.runtime', 'hosts.json');
  try {
    if (fs.existsSync(hostsFile)) {
      const parsed = JSON.parse(fs.readFileSync(hostsFile, 'utf8'));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const [k, v] of Object.entries(parsed)) {
          if (SAFE_HOST_KEY_RE.test(k) && typeof v === 'string' && path.isAbsolute(v)) {
            merged[k] = v;
          }
        }
      }
    }
  } catch {
    // ignore invalid local hosts.json
  }
  if (extraHosts && typeof extraHosts === 'object') {
    for (const [k, v] of Object.entries(extraHosts)) {
      if (SAFE_HOST_KEY_RE.test(k) && typeof v === 'string' && path.isAbsolute(v)) {
        merged[k] = v;
      }
    }
  }
  return merged;
}

function resolveWhitelistedHost(targetKey, allowedHosts) {
  const key = typeof targetKey === 'string' ? targetKey.trim() : '';
  if (!key || !SAFE_HOST_KEY_RE.test(key) || !Object.prototype.hasOwnProperty.call(allowedHosts, key)) {
    return { ok: false, key, reason: `Refused non-whitelisted host target: "${key || '(empty)'}" (allowed: ${Object.keys(allowedHosts).join(', ')})` };
  }
  return { ok: true, key, hostPath: allowedHosts[key] };
}

function tailText(str, maxChars = 2000) {
  if (!str) return '';
  const clean = str.trim();
  return clean.length > maxChars ? clean.slice(-maxChars) : clean;
}

export function resolveAllowedCommands(
  payload,
  repoRoot,
  getBranchFn = getCurrentGitBranch,
  allowedHosts = loadAllowedHosts(repoRoot)
) {
  const commands = [];

  if (payload.test) {
    commands.push({
      name: 'test',
      cmd: 'node',
      args: ['--test', 'scripts/runtime-bridge.test.mjs', 'scripts/linggo.test.mjs', 'scripts/linggo-mcp.test.mjs', 'scripts/linggo-server.test.mjs', 'scripts/dot-logo-tool.test.mjs'],
    });
  }

  if (payload.demo_install) {
    commands.push({
      name: 'demo_install',
      cmd: 'npm',
      args: ['--prefix', 'demo', 'install', '--no-audit', '--no-fund'],
    });
  }

  if (payload.demo_typecheck) {
    commands.push({
      name: 'demo_typecheck',
      cmd: 'npm',
      args: ['--prefix', 'demo', 'run', 'typecheck'],
    });
  }

  if (payload.prod_install) {
    commands.push({
      name: 'prod_install',
      cmd: 'npm',
      args: ['--prefix', 'examples/nextjs-production', 'install', '--no-audit', '--no-fund'],
    });
  }

  if (payload.prod_typecheck) {
    commands.push({
      name: 'prod_typecheck',
      cmd: 'npm',
      args: ['--prefix', 'examples/nextjs-production', 'run', 'typecheck'],
    });
  }

  if (payload.prod_build) {
    commands.push({
      name: 'prod_build',
      cmd: 'npm',
      args: ['--prefix', 'examples/nextjs-production', 'run', 'build'],
    });
  }

  if (payload.check_production) {
    commands.push({
      name: 'check_production',
      cmd: 'node',
      args: ['scripts/check-production.mjs'],
    });
  }

  if (payload.mysql_probe) {
    commands.push({
      name: 'mysql_probe',
      cmd: 'node',
      args: [
        '-e',
        [
          "const fs = require('node:fs');",
          "const { spawnSync } = require('node:child_process');",
          "const composePath = '/Users/jaymini/Code/bbg/bbg-official-2026/docker-compose.yml';",
          "if (fs.existsSync(composePath)) {",
          "  const txt = fs.readFileSync(composePath, 'utf8');",
          "  const m = txt.match(/image:\s*.*mysql.*/i);",
          "  console.log('official_mysql_image:', m ? m[0].trim() : 'not_found');",
          "}",
          "const ps = spawnSync('docker', ['ps', '--format', '{{.Names}}\t{{.Image}}\t{{.Ports}}'], { encoding: 'utf8' });",
          "console.log('docker_ps_rc:', ps.status);",
          "console.log((ps.stdout || ps.stderr || '').trim());",
        ].join(' '),
      ],
    });
  }

  if (payload.demo_build) {
    commands.push({
      name: 'demo_build',
      cmd: 'npm',
      args: ['--prefix', 'demo', 'run', 'build'],
    });
  }

  if (payload.check_consumer || payload.build || payload.verify) {
    commands.push({
      name: 'check_consumer',
      cmd: 'node',
      args: ['scripts/check-consumer.mjs'],
    });
  }

  if (payload.verify_release) {
    const tag = typeof payload.verify_release === 'string' ? payload.verify_release.trim() : '';
    if (!tag || !SAFE_TAG_RE.test(tag)) {
      commands.push({
        name: 'verify_release',
        blockedReason: `Refused unsafe release tag: "${tag || '(empty)'}"`,
      });
    } else {
      commands.push({
        name: 'verify_release',
        cmd: 'bash',
        args: ['scripts/verify-release.sh', tag],
      });
    }
  }

  if (payload.git_push || payload.push) {
    const branch = String(getBranchFn(repoRoot) || '').trim();
    if (PROTECTED_GIT_BRANCHES.has(branch) || !/^[a-zA-Z0-9._/-]+$/.test(branch)) {
      commands.push({
        name: 'git_push',
        blockedReason: `Refused git push on protected or invalid branch: "${branch || 'unknown'}" (never --force).`,
      });
    } else {
      const pushArgs = ['push', '-u', 'origin', branch];
      if (payload.tags || payload.push_tags) {
        pushArgs.push('--tags');
      }
      commands.push({
        name: 'git_push',
        cmd: 'git',
        args: pushArgs,
      });
    }
  }

  if (payload.sync_from_host) {
    const spec =
      typeof payload.sync_from_host === 'string'
        ? { target: payload.sync_from_host, apply: Boolean(payload.apply) }
        : payload.sync_from_host;
    const resolved = resolveWhitelistedHost(spec?.target, allowedHosts);
    if (!resolved.ok) {
      commands.push({ name: 'sync_from_host', blockedReason: resolved.reason });
    } else {
      const args = ['scripts/sync-from-host.mjs', resolved.hostPath];
      if (spec?.apply) args.push('--apply');
      commands.push({ name: `sync_from_host:${resolved.key}`, cmd: 'node', args });
    }
  }

  if (payload.sync_ui) {
    const spec = typeof payload.sync_ui === 'object' && payload.sync_ui ? payload.sync_ui : {};
    const subcmd = typeof spec.command === 'string' ? spec.command.trim() : '';
    const resolved = resolveWhitelistedHost(spec.target, allowedHosts);
    if (!ALLOWED_SYNC_UI_COMMANDS.has(subcmd)) {
      commands.push({
        name: 'sync_ui',
        blockedReason: `Refused unsafe sync_ui command: "${subcmd || '(empty)'}" (allowed: init, sync, push-back, verify)`,
      });
    } else if (!resolved.ok) {
      commands.push({ name: 'sync_ui', blockedReason: resolved.reason });
    } else {
      const args = ['scripts/sync-ui.mjs', subcmd, resolved.hostPath];
      if (spec.force) args.push('--force');
      if (spec.apply) args.push('--apply');
      commands.push({ name: `sync_ui:${subcmd}:${resolved.key}`, cmd: 'node', args });
    }
  }

  if (payload.host_status) {
    const targets = Array.isArray(payload.host_status) ? payload.host_status : [payload.host_status];
    for (const t of targets) {
      const resolved = resolveWhitelistedHost(t, allowedHosts);
      if (!resolved.ok) {
        commands.push({ name: 'host_status', blockedReason: resolved.reason });
      } else {
        commands.push({
          name: `host_status:${resolved.key}`,
          cmd: 'git',
          args: ['-C', resolved.hostPath, 'status', '-sb'],
        });
      }
    }
  }

  if (payload.host_inspect) {
    const specs = Array.isArray(payload.host_inspect) ? payload.host_inspect : [payload.host_inspect];
    for (const spec of specs) {
      const resolved = resolveWhitelistedHost(spec?.target, allowedHosts);
      const action = typeof spec?.action === 'string' ? spec.action.trim() : '';
      if (!resolved.ok) {
        commands.push({ name: 'host_inspect', blockedReason: resolved.reason });
      } else if (!ALLOWED_INSPECT_ACTIONS.has(action)) {
        commands.push({
          name: 'host_inspect',
          blockedReason: `Refused unsafe host_inspect action: "${action || '(empty)'}" (allowed: read_lock, list_dir)`,
        });
      } else {
        const relPath = typeof spec?.path === 'string' ? spec.path.trim() : '.';
        if (action === 'list_dir') {
          const safe = resolveSafeRelativePath(resolved.hostPath, relPath);
          if (!safe.ok) {
            commands.push({ name: `host_inspect:${action}:${resolved.key}`, blockedReason: safe.reason });
            continue;
          }
        }
        commands.push({
          name: `host_inspect:${action}:${resolved.key}${action === 'list_dir' && relPath !== '.' ? `:${relPath}` : ''}`,
          localAction: 'host_inspect',
          hostPath: resolved.hostPath,
          action,
          relPath,
        });
      }
    }
  }

  return commands;
}

export function createRuntimeBridge(options = {}) {
  const repoRoot = options.repoRoot || DEFAULT_REPO_ROOT;
  const runtimeDir = path.join(repoRoot, '.runtime');
  const statusFile = path.join(runtimeDir, 'status.json');
  const reloadFile = path.join(runtimeDir, 'RELOAD');
  const resultFile = path.join(runtimeDir, 'reload-result.json');
  const devMode = Boolean(options.devMode);
  const demoMode = Boolean(options.demoMode);
  const supervisedMode = devMode || demoMode;
  const getBranch = options.getBranch || getCurrentGitBranch;
  const runCommand =
    options.runCommand ||
    ((cmd, args, env) =>
      spawnSync(cmd, args, {
        cwd: repoRoot,
        env: { ...env, GIT_TERMINAL_PROMPT: '0' },
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: cmd === 'git' ? 45_000 : 300_000,
      }));

  const recentLogs = [];
  let childProc = null;
  let shuttingDown = false;
  let handlingReload = false;

  const pushLog = (line) => {
    const clean = String(line || '').trim();
    if (!clean) return;
    const stamped = `[${new Date().toLocaleTimeString('zh-CN', { hour12: false })}] ${clean}`;
    recentLogs.push(stamped);
    while (recentLogs.length > 20) recentLogs.shift();
  };

  const writeStatus = () => {
    try {
      const now = new Date();
      const childRunning = Boolean(childProc && childProc.exitCode === null && !childProc.killed);
      const status = {
        updated_at: now.toISOString(),
        updated_local: now.toLocaleString('zh-CN', { hour12: false }),
        pid: process.pid,
        mode: demoMode ? 'demo' : devMode ? 'dev' : 'watch-only',
        version: getGitVersion(repoRoot),
        branch: getBranch(repoRoot) || 'unknown',
        allowed_hosts: Object.keys(loadAllowedHosts(repoRoot, options.allowedHosts)),
        services: supervisedMode
          ? [
              { name: 'runtime-bridge', pid: process.pid, running: true },
              {
                name: demoMode ? 'demo-next-dev' : 'example-next-dev',
                pid: childProc?.pid ?? null,
                running: childRunning,
                ...(demoMode ? { port: 3210 } : {}),
              },
            ]
          : [{ name: 'runtime-bridge', pid: process.pid, running: true }],
        recent_logs: [...recentLogs],
      };
      writeJsonAtomic(statusFile, status);
      return status;
    } catch (err) {
      pushLog(`writeStatus error: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  };

  const stopChild = () => {
    if (!childProc || childProc.exitCode !== null) return;
    try {
      childProc.kill('SIGTERM');
    } catch {
      // ignore
    }
  };

  const startChild = () => {
    if (!supervisedMode || shuttingDown) return;
    const targetDir = demoMode
      ? path.join(repoRoot, 'demo')
      : path.join(repoRoot, 'examples', 'nextjs');
    const serviceLabel = demoMode ? 'demo-next-dev' : 'example-next-dev';
    const env = { ...process.env, PATH: buildEnrichedPath() };
    pushLog(`Starting ${serviceLabel} (${demoMode ? 'demo port 3210' : 'examples/nextjs'})...`);
    const proc = spawn('npm', ['run', 'dev'], {
      cwd: targetDir,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    childProc = proc;

    proc.stdout?.on('data', (chunk) => {
      const text = chunk.toString('utf8');
      process.stdout.write(text);
      for (const line of text.split(/\r?\n/)) {
        if (line.trim()) pushLog(line);
      }
    });

    proc.stderr?.on('data', (chunk) => {
      const text = chunk.toString('utf8');
      process.stderr.write(text);
      for (const line of text.split(/\r?\n/)) {
        if (line.trim()) pushLog(`[err] ${line}`);
      }
    });

    proc.on('exit', (code, signal) => {
      pushLog(`${serviceLabel} exited (code=${code}, signal=${signal})`);
      if (childProc === proc) childProc = null;
      writeStatus();
      if (!shuttingDown) {
        setTimeout(() => {
          if (!shuttingDown && !childProc) {
            startChild();
            writeStatus();
          }
        }, 1500);
      }
    });

    writeStatus();
  };

  const handleReloadTrigger = (customRestartFn) => {
    if (handlingReload || !fs.existsSync(reloadFile)) return null;
    handlingReload = true;

    let rawContent = '';
    try {
      rawContent = fs.readFileSync(reloadFile, 'utf8');
    } catch {
      rawContent = '';
    } finally {
      try {
        fs.unlinkSync(reloadFile);
      } catch {
        // ignore if already removed
      }
    }

    let payload = {};
    if (rawContent.trim()) {
      try {
        const parsed = JSON.parse(rawContent);
        if (parsed && typeof parsed === 'object') {
          payload = parsed;
        }
      } catch {
        payload = { reason: rawContent.trim() };
      }
    }

    if (
      payload.test === undefined &&
      payload.check_consumer === undefined &&
      payload.build === undefined &&
      payload.verify === undefined &&
      payload.verify_release === undefined &&
      payload.git_push === undefined &&
      payload.push === undefined &&
      payload.sync_from_host === undefined &&
      payload.sync_ui === undefined &&
      payload.host_status === undefined &&
      payload.host_inspect === undefined &&
      payload.demo_install === undefined &&
      payload.demo_typecheck === undefined &&
      payload.demo_build === undefined &&
      payload.prod_install === undefined &&
      payload.prod_typecheck === undefined &&
      payload.prod_build === undefined &&
      payload.check_production === undefined &&
      payload.mysql_probe === undefined &&
      payload.restart === undefined
    ) {
      payload.check_consumer = true;
    }

    const previousVersion = getGitVersion(repoRoot);
    const reason = typeof payload.reason === 'string' ? payload.reason : 'agent-trigger';
    const env = { ...process.env, PATH: buildEnrichedPath() };
    const allowedHosts = loadAllowedHosts(repoRoot, options.allowedHosts);
    const commands = resolveAllowedCommands(payload, repoRoot, getBranch, allowedHosts);

    pushLog(`RELOAD triggered (${reason}): ${commands.map((c) => c.name).join(', ') || 'restart-only'}`);

    const checkResults = [];
    let allOk = true;
    let lastRc = 0;
    let combinedOutput = '';

    for (const item of commands) {
      if (item.blockedReason) {
        checkResults.push({
          name: item.name,
          rc: 1,
          ok: false,
          output: item.blockedReason,
        });
        combinedOutput += `\n=== ${item.name} (blocked) ===\n${item.blockedReason}`;
        lastRc = 1;
        allOk = false;
        pushLog(item.blockedReason);
        break;
      }
      const res =
        item.localAction === 'host_inspect'
          ? runHostInspect(item)
          : runCommand(item.cmd, item.args, env);
      const rc = typeof res.status === 'number' ? res.status : 1;
      const out = `${res.stdout || ''}\n${res.stderr || ''}`.trim();
      checkResults.push({
        name: item.name,
        rc,
        ok: rc === 0,
        output: tailText(out, 1500),
      });
      if (out) {
        combinedOutput += `\n=== ${item.name} (rc=${rc}) ===\n${out}`;
      }
      lastRc = rc;
      if (rc !== 0) {
        allOk = false;
        pushLog(`Check "${item.name}" failed (rc=${rc}); keeping running services intact.`);
        break;
      }
      pushLog(`Check "${item.name}" passed.`);
    }

    const shouldRestart = Boolean(payload.restart) && allOk && supervisedMode;
    const result = {
      ok: allOk,
      at: new Date().toISOString(),
      reason,
      build: Boolean(payload.build || payload.check_consumer || payload.verify),
      build_rc: lastRc,
      build_output: tailText(combinedOutput, 2000),
      checks: checkResults,
      restarting: shouldRestart,
      previous_version: previousVersion,
    };

    try {
      writeJsonAtomic(resultFile, result);
    } catch (err) {
      pushLog(`Failed writing reload-result.json: ${err instanceof Error ? err.message : String(err)}`);
    }

    if (shouldRestart) {
      pushLog('Restarting example-next-dev after successful checks...');
      if (typeof customRestartFn === 'function') {
        customRestartFn();
      } else {
        stopChild();
      }
    }

    writeStatus();
    handlingReload = false;
    return result;
  };

  const runLoop = () => {
    fs.mkdirSync(runtimeDir, { recursive: true });
    pushLog(`Runtime bridge started (mode=${devMode ? 'dev' : 'watch-only'}, pid=${process.pid})`);
    if (supervisedMode) {
      startChild();
    }
    writeStatus();

    const pollTimer = setInterval(() => {
      handleReloadTrigger();
    }, 1000);

    const statusTimer = setInterval(() => {
      writeStatus();
    }, 30_000);

    const shutdown = (sig) => {
      if (shuttingDown) return;
      shuttingDown = true;
      pushLog(`Received ${sig}, shutting down runtime bridge...`);
      clearInterval(pollTimer);
      clearInterval(statusTimer);
      stopChild();
      writeStatus();
      setTimeout(() => process.exit(0), 300);
    };

    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));
  };

  return {
    runtimeDir,
    statusFile,
    reloadFile,
    resultFile,
    writeStatus,
    handleReloadTrigger,
    runLoop,
  };
}

const isDirectEntry =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectEntry) {
  const devMode = process.argv.includes('--dev');
  const demoMode = process.argv.includes('--demo');
  const bridge = createRuntimeBridge({ devMode, demoMode });
  bridge.runLoop();
}
