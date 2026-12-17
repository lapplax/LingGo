import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const manifestPath = join(root, 'ui-shell/manifest.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

const [command, targetArg, ...flags] = process.argv.slice(2);
const force = flags.includes('--force');
const apply = flags.includes('--apply');

function usage() {
  console.error(
    [
      '用法：node scripts/sync-ui.mjs <command> <项目路径> [options]',
      '  init <target>                首次接入 LingGo UI 壳层并生成 linggo-ui.lock.json（存在冲突则拒绝）',
      '  sync <target> [--force]      下行同步最新 LingGo UI；若目标文件有本地改动默认拦停，--force 自动备份后覆盖',
      '  push-back <host> [--apply]   上行回流：默认预览差异，加 --apply 将宿主项目通用 UI 改进同步回 linggo/ui-shell',
      '  verify <target>              1:1 还原度确定性校验（锁文件哈希、CSS 引入、AdminThemeProvider、原版 LingGoDrawer）',
      '',
      '可选扩展：在目标项目 linggo-ui.lock.json 中配置 pathMap 与 verifyPaths，支持 pnpm monorepo 多包目录与自定义布局入口。',
    ].join('\n')
  );
  process.exit(1);
}

if (!command || !targetArg || !['init', 'sync', 'push-back', 'verify'].includes(command)) {
  usage();
}

const targetRoot = realpathSync(targetArg);
const lockPath = join(targetRoot, 'linggo-ui.lock.json');

function readLockfile() {
  if (!existsSync(lockPath)) return null;
  return JSON.parse(readFileSync(lockPath, 'utf8'));
}

function resolveTargetPath(defaultTarget, lock) {
  const mapped = lock?.pathMap?.[defaultTarget];
  return typeof mapped === 'string' && mapped.trim() ? mapped.trim() : defaultTarget;
}

function toStringArray(value, fallback) {
  if (typeof value === 'string' && value.trim()) return [value.trim()];
  if (Array.isArray(value)) {
    const cleaned = value.filter((v) => typeof v === 'string' && v.trim()).map((v) => v.trim());
    if (cleaned.length > 0) return cleaned;
  }
  return fallback;
}

function findNextAppLayouts(baseDir) {
  const found = [];
  const appDir = join(baseDir, 'src/app');
  if (!existsSync(appDir)) return found;
  function walk(dir) {
    for (const name of readdirSync(dir)) {
      if (name === 'node_modules' || name === '.next') continue;
      const full = join(dir, name);
      const st = statSync(full);
      if (st.isDirectory()) {
        walk(full);
      } else if (st.isFile() && /^layout\.(tsx|jsx)$/.test(name)) {
        found.push(full.slice(baseDir.length + 1));
      }
    }
  }
  walk(appDir);
  return found.sort();
}

function sha256File(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

function getRepoGitInfo() {
  try {
    const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
    let tag = manifest.version;
    try {
      tag = execFileSync('git', ['describe', '--tags', '--abbrev=0'], { cwd: root, encoding: 'utf8' }).trim();
    } catch {
      // fallback to manifest.version
    }
    return { commit, tag };
  } catch {
    return { commit: 'unknown', tag: manifest.version };
  }
}

function assertNoSymlink(baseDir, relPath) {
  let cur = baseDir;
  for (const part of relPath.split('/')) {
    cur = join(cur, part);
    if (lstatSync(cur, { throwIfNoEntry: false })?.isSymbolicLink()) {
      throw new Error(`拒绝操作符号链接：${cur}`);
    }
  }
}

function writeLockfile(prevLock = null) {
  const { commit, tag } = getRepoGitInfo();
  const sha256 = {};
  for (const item of manifest.managedFiles) {
    const relTarget = resolveTargetPath(item.target, prevLock);
    const dst = join(targetRoot, relTarget);
    if (existsSync(dst)) {
      sha256[relTarget] = sha256File(dst);
    }
  }
  const lock = {
    name: manifest.name,
    version: manifest.version,
    tag,
    commit,
    syncedAt: new Date().toISOString(),
    ...(prevLock?.pathMap ? { pathMap: prevLock.pathMap } : {}),
    ...(prevLock?.verifyPaths ? { verifyPaths: prevLock.verifyPaths } : {}),
    sha256,
  };
  writeFileSync(lockPath, JSON.stringify(lock, null, 2) + '\n', 'utf8');
  return lock;
}

if (command === 'init') {
  const prevLock = readLockfile();
  for (const item of manifest.managedFiles) {
    const relTarget = resolveTargetPath(item.target, prevLock);
    const src = join(root, item.source);
    const dst = join(targetRoot, relTarget);
    if (!existsSync(src)) throw new Error(`缺少上游文件：${item.source}`);
    assertNoSymlink(targetRoot, relTarget);
    if (existsSync(dst) && !force) {
      throw new Error(`目标文件已存在（防静默覆盖）：${relTarget}；如要接管请使用 sync --force`);
    }
  }
  for (const item of manifest.managedFiles) {
    const relTarget = resolveTargetPath(item.target, prevLock);
    const src = join(root, item.source);
    const dst = join(targetRoot, relTarget);
    mkdirSync(dirname(dst), { recursive: true });
    cpSync(src, dst);
  }
  const lock = writeLockfile(prevLock);
  console.log(`✓ 已初始化 LingGo UI (${lock.version}) 至 ${targetRoot}，并写入 linggo-ui.lock.json。`);
  process.exit(0);
}

if (command === 'sync') {
  const prevLock = readLockfile();
  const dirtyFiles = [];
  const toUpdate = [];

  for (const item of manifest.managedFiles) {
    const relTarget = resolveTargetPath(item.target, prevLock);
    const src = join(root, item.source);
    const dst = join(targetRoot, relTarget);
    if (!existsSync(src)) throw new Error(`缺少上游文件：${item.source}`);
    assertNoSymlink(targetRoot, relTarget);
    const srcHash = sha256File(src);

    if (!existsSync(dst)) {
      toUpdate.push({ item, relTarget, reason: 'missing' });
      continue;
    }

    const dstHash = sha256File(dst);
    if (dstHash === srcHash) continue;

    const lockedHash = prevLock?.sha256?.[relTarget] ?? prevLock?.sha256?.[item.target];
    if (!lockedHash || dstHash !== lockedHash) {
      dirtyFiles.push(relTarget);
    }
    toUpdate.push({
      item,
      relTarget,
      reason: lockedHash && dstHash === lockedHash ? 'clean-upgrade' : 'dirty',
    });
  }

  if (dirtyFiles.length > 0 && !force) {
    console.error('✗ 检测到目标项目对受控 LingGo UI 文件有本地修改，已拦停同步（防覆盖）：');
    for (const f of dirtyFiles) console.error(`  - ${f}`);
    console.error('\n建议处理方式：');
    console.error(`  1. 若这些改动值得回流给所有项目：先执行 node scripts/sync-ui.mjs push-back "${targetRoot}"`);
    console.error(`  2. 若确认要用上游新版覆盖（会自动备份旧文件）：加 --force 重跑 sync`);
    process.exit(2);
  }

  if (toUpdate.length === 0) {
    writeLockfile(prevLock);
    console.log(`✓ ${targetRoot} 的 LingGo UI 已是最新，无需覆盖（已刷新 linggo-ui.lock.json）。`);
    process.exit(0);
  }

  let backupDir = null;
  if (dirtyFiles.length > 0 && force) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    backupDir = join(targetRoot, '.linggo-ui-backup', stamp);
    for (const rel of dirtyFiles) {
      const dst = join(targetRoot, rel);
      const bkp = join(backupDir, rel);
      mkdirSync(dirname(bkp), { recursive: true });
      cpSync(dst, bkp);
    }
  }

  for (const { item, relTarget } of toUpdate) {
    const src = join(root, item.source);
    const dst = join(targetRoot, relTarget);
    mkdirSync(dirname(dst), { recursive: true });
    cpSync(src, dst);
  }

  const lock = writeLockfile(prevLock);
  console.log(
    `✓ 已同步 ${toUpdate.length} 个 LingGo UI 文件 (${lock.version}) 至 ${targetRoot}` +
      (backupDir ? `（本地修改已备份至 ${backupDir}）` : '')
  );
  process.exit(0);
}

if (command === 'push-back') {
  const prevLock = readLockfile();
  const modified = [];
  const missingInHost = [];

  for (const item of manifest.managedFiles) {
    const relTarget = resolveTargetPath(item.target, prevLock);
    const kitFile = join(root, item.source);
    const hostFile = join(targetRoot, relTarget);
    if (!existsSync(hostFile)) {
      missingInHost.push(relTarget);
      continue;
    }
    const hostHash = sha256File(hostFile);
    const kitHash = existsSync(kitFile) ? sha256File(kitFile) : null;
    if (hostHash !== kitHash) {
      modified.push({ ...item, relTarget });
    }
  }

  if (modified.length === 0) {
    console.log(`✓ 无差异：宿主项目 ${targetRoot} 的受控 UI 文件与 linggo/ui-shell 完全一致。`);
    if (missingInHost.length) {
      console.log(`  （宿主未包含：${missingInHost.join(', ')}）`);
    }
    process.exit(0);
  }

  console.log(`检测到 ${modified.length} 个可回流至 linggo/ui-shell 的 UI 变更：`);
  for (const item of modified) {
    console.log(`  ~ ${item.relTarget}  ->  ${item.source}`);
  }

  if (!apply) {
    console.log('\n（当前为预览模式，未写入任何文件；核对无业务耦合后加 --apply 执行回流）');
    process.exit(0);
  }

  for (const item of modified) {
    const kitFile = join(root, item.source);
    const hostFile = join(targetRoot, item.relTarget);
    mkdirSync(dirname(kitFile), { recursive: true });
    cpSync(hostFile, kitFile);
  }
  console.log(`\n✓ 已回流 ${modified.length} 个文件到 linggo/ui-shell，请在 linggo 仓库核对 diff 后提交并打新 Tag。`);
  process.exit(0);
}

if (command === 'verify') {
  const errors = [];
  const warnings = [];
  const lock = readLockfile();
  if (!lock) {
    errors.push('缺少 linggo-ui.lock.json（请先运行 init 或 sync）');
  }

  const isCustomMode = Boolean(
    lock?.mode && lock.mode !== 'nextjs-ui-shell' && lock?.sha256 && typeof lock.sha256 === 'object'
  );

  let customCheckedCount = 0;
  if (isCustomMode) {
    for (const [relTarget, lockedHash] of Object.entries(lock.sha256)) {
      customCheckedCount += 1;
      const dst = join(targetRoot, relTarget);
      if (!existsSync(dst)) {
        errors.push(`缺少受控 UI 文件：${relTarget}`);
        continue;
      }
      const actualHash = sha256File(dst);
      if (lockedHash && actualHash !== lockedHash) {
        warnings.push(`本地已偏离 lockfile 哈希：${relTarget}（若为通用优化请 push-back）`);
      }
      const baseName = relTarget.split('/').pop();
      const upstreamCandidate = baseName ? join(root, 'src/components/linggo', baseName) : null;
      if (upstreamCandidate && existsSync(upstreamCandidate)) {
        const kitHash = sha256File(upstreamCandidate);
        if (actualHash !== kitHash) {
          warnings.push(`与当前 linggo 上游版本不一致：${relTarget}（上游：src/components/linggo/${baseName}）`);
        }
      }
    }
  } else {
    for (const item of manifest.managedFiles) {
      const relTarget = resolveTargetPath(item.target, lock);
      const dst = join(targetRoot, relTarget);
      if (!existsSync(dst)) {
        errors.push(`缺少受控 UI 文件：${relTarget}`);
        continue;
      }
      const actualHash = sha256File(dst);
      const kitHash = sha256File(join(root, item.source));
      const lockedHash = lock?.sha256?.[relTarget] ?? lock?.sha256?.[item.target];
      if (lockedHash && actualHash !== lockedHash) {
        warnings.push(`本地已偏离 lockfile 哈希：${relTarget}（若为通用优化请 push-back）`);
      }
      if (actualHash !== kitHash) {
        warnings.push(`与当前 linggo/ui-shell 上游版本不一致：${relTarget}`);
      }
    }

    const globalsCssList = toStringArray(lock?.verifyPaths?.globalsCss, ['src/app/globals.css']);
    const existingGlobals = globalsCssList.filter((rel) => existsSync(join(targetRoot, rel)));
    if (existingGlobals.length === 0) {
      errors.push(`缺少全局样式入口（已检查：${globalsCssList.join(', ')}）`);
    } else {
      for (const rel of existingGlobals) {
        const css = readFileSync(join(targetRoot, rel), 'utf8');
        for (const imp of manifest.verifyRules.globalsCssImports) {
          if (!css.includes(imp)) errors.push(`${rel} 未引入 ${imp}`);
        }
      }
    }

    let layoutCandidates = toStringArray(lock?.verifyPaths?.layout, ['src/app/layout.tsx']);
    let existingLayouts = layoutCandidates.filter((rel) => existsSync(join(targetRoot, rel)));
    if (existingLayouts.length === 0 && !lock?.verifyPaths?.layout) {
      const discovered = findNextAppLayouts(targetRoot);
      if (discovered.length > 0) {
        layoutCandidates = discovered;
        existingLayouts = discovered;
      }
    }
    if (existingLayouts.length === 0) {
      errors.push(`缺少布局入口（已检查：${layoutCandidates.join(', ')}）`);
    } else {
      const layoutTexts = existingLayouts.map((rel) => readFileSync(join(targetRoot, rel), 'utf8'));
      const combinedLayout = layoutTexts.join('\n');
      for (const token of manifest.verifyRules.layoutContains) {
        if (!combinedLayout.includes(token)) {
          errors.push(`布局入口（${existingLayouts.join(', ')}）缺少 ${token}`);
        }
      }
    }
  }

  const requireDrawer =
    typeof lock?.verifyPaths?.requireRealLingGoDrawer === 'boolean'
      ? lock.verifyPaths.requireRealLingGoDrawer
      : isCustomMode
        ? false
        : Boolean(manifest.verifyRules.requireRealLingGoDrawer);

  if (requireDrawer) {
    const scanDirs = toStringArray(lock?.verifyPaths?.drawerScanDirs, ['src']);
    let foundDrawerMount = false;
    function walk(dir) {
      if (!existsSync(dir) || foundDrawerMount) return;
      for (const name of readdirSync(dir)) {
        if (name === 'linggo' || name === 'node_modules' || name === '.next' || name === 'dist') continue;
        const full = join(dir, name);
        const st = statSync(full);
        if (st.isDirectory()) {
          walk(full);
        } else if (st.isFile() && /\.(tsx|jsx)$/.test(name)) {
          const text = readFileSync(full, 'utf8');
          if (text.includes('<LingGoDrawer')) {
            foundDrawerMount = true;
            return;
          }
        }
      }
    }
    for (const relDir of scanDirs) {
      walk(join(targetRoot, relDir));
      if (foundDrawerMount) break;
    }
    if (!foundDrawerMount) {
      errors.push(
        `未检测到原版 <LingGoDrawer /> 挂载（已扫描：${scanDirs.join(', ')}；禁止用 Mantine Drawer 手写替代 AI 助手）`
      );
    }
  }

  // 强制规则：接入 Agent 时禁止保留纯内存版 store（必须使用真实数据库，哪怕是轻量 SQLite）
  const adapterStores = toStringArray(lock?.verifyPaths?.adapterStore, [
    'src/lib/linggo-adapter/store.ts',
  ]);
  for (const relStore of adapterStores) {
    const adapterStorePath = join(targetRoot, relStore);
    if (existsSync(adapterStorePath)) {
      const storeText = readFileSync(adapterStorePath, 'utf8');
      if (storeText.includes('__linggoKitStore')) {
        errors.push(
          `检测到 ${relStore} 仍在使用内存版 __linggoKitStore（接入 Agent 必须使用数据库持久化，如 MySQL / PostgreSQL / SQLite）`
        );
      }
    }
  }

  if (warnings.length > 0) {
    console.log('⚠ 提醒：');
    for (const w of warnings) console.log(`  - ${w}`);
  }
  if (errors.length > 0) {
    console.error('✗ LingGo UI 1:1 校验未通过：');
    for (const e of errors) console.error(`  - ${e}`);
    process.exit(1);
  }
  if (isCustomMode) {
    console.log(
      `✓ LingGo UI 校验通过（${targetRoot}，mode=${lock.mode}）：已核对 ${customCheckedCount} 个锁定文件。`
    );
  } else {
    console.log(`✓ LingGo UI 1:1 校验通过（${targetRoot}）：受控壳层、主题令牌与原版 LingGoDrawer 全部就绪。`);
  }
}
