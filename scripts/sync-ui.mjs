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
import { dirname, join, relative } from 'node:path';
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
    ].join('\n')
  );
  process.exit(1);
}

if (!command || !targetArg || !['init', 'sync', 'push-back', 'verify'].includes(command)) {
  usage();
}

const targetRoot = realpathSync(targetArg);
const lockPath = join(targetRoot, 'linggo-ui.lock.json');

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

function writeLockfile() {
  const { commit, tag } = getRepoGitInfo();
  const sha256 = {};
  for (const item of manifest.managedFiles) {
    const dst = join(targetRoot, item.target);
    if (existsSync(dst)) {
      sha256[item.target] = sha256File(dst);
    }
  }
  const lock = {
    name: manifest.name,
    version: manifest.version,
    tag,
    commit,
    syncedAt: new Date().toISOString(),
    sha256,
  };
  writeFileSync(lockPath, JSON.stringify(lock, null, 2) + '\n', 'utf8');
  return lock;
}

if (command === 'init') {
  for (const item of manifest.managedFiles) {
    const src = join(root, item.source);
    const dst = join(targetRoot, item.target);
    if (!existsSync(src)) throw new Error(`缺少上游文件：${item.source}`);
    assertNoSymlink(targetRoot, item.target);
    if (existsSync(dst) && !force) {
      throw new Error(`目标文件已存在（防静默覆盖）：${item.target}；如要接管请使用 sync --force`);
    }
  }
  for (const item of manifest.managedFiles) {
    const src = join(root, item.source);
    const dst = join(targetRoot, item.target);
    mkdirSync(dirname(dst), { recursive: true });
    cpSync(src, dst);
  }
  const lock = writeLockfile();
  console.log(`✓ 已初始化 LingGo UI (${lock.version}) 至 ${targetRoot}，并写入 linggo-ui.lock.json。`);
  process.exit(0);
}

if (command === 'sync') {
  const prevLock = existsSync(lockPath) ? JSON.parse(readFileSync(lockPath, 'utf8')) : null;
  const dirtyFiles = [];
  const toUpdate = [];

  for (const item of manifest.managedFiles) {
    const src = join(root, item.source);
    const dst = join(targetRoot, item.target);
    if (!existsSync(src)) throw new Error(`缺少上游文件：${item.source}`);
    assertNoSymlink(targetRoot, item.target);
    const srcHash = sha256File(src);

    if (!existsSync(dst)) {
      toUpdate.push({ item, reason: 'missing' });
      continue;
    }

    const dstHash = sha256File(dst);
    if (dstHash === srcHash) continue;

    const lockedHash = prevLock?.sha256?.[item.target];
    if (!lockedHash || dstHash !== lockedHash) {
      dirtyFiles.push(item.target);
    }
    toUpdate.push({ item, reason: lockedHash && dstHash === lockedHash ? 'clean-upgrade' : 'dirty' });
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
    writeLockfile();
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

  for (const { item } of toUpdate) {
    const src = join(root, item.source);
    const dst = join(targetRoot, item.target);
    mkdirSync(dirname(dst), { recursive: true });
    cpSync(src, dst);
  }

  const lock = writeLockfile();
  console.log(
    `✓ 已同步 ${toUpdate.length} 个 LingGo UI 文件 (${lock.version}) 至 ${targetRoot}` +
      (backupDir ? `（本地修改已备份至 ${backupDir}）` : '')
  );
  process.exit(0);
}

if (command === 'push-back') {
  const modified = [];
  const missingInHost = [];

  for (const item of manifest.managedFiles) {
    const kitFile = join(root, item.source);
    const hostFile = join(targetRoot, item.target);
    if (!existsSync(hostFile)) {
      missingInHost.push(item.target);
      continue;
    }
    const hostHash = sha256File(hostFile);
    const kitHash = existsSync(kitFile) ? sha256File(kitFile) : null;
    if (hostHash !== kitHash) {
      modified.push(item);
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
    console.log(`  ~ ${item.target}  ->  ${item.source}`);
  }

  if (!apply) {
    console.log('\n（当前为预览模式，未写入任何文件；核对无业务耦合后加 --apply 执行回流）');
    process.exit(0);
  }

  for (const item of modified) {
    const kitFile = join(root, item.source);
    const hostFile = join(targetRoot, item.target);
    mkdirSync(dirname(kitFile), { recursive: true });
    cpSync(hostFile, kitFile);
  }
  console.log(`\n✓ 已回流 ${modified.length} 个文件到 linggo/ui-shell，请在 linggo 仓库核对 diff 后提交并打新 Tag。`);
  process.exit(0);
}

if (command === 'verify') {
  const errors = [];
  const warnings = [];
  const lock = existsSync(lockPath) ? JSON.parse(readFileSync(lockPath, 'utf8')) : null;
  if (!lock) {
    errors.push('缺少 linggo-ui.lock.json（请先运行 init 或 sync）');
  }

  for (const item of manifest.managedFiles) {
    const dst = join(targetRoot, item.target);
    if (!existsSync(dst)) {
      errors.push(`缺少受控 UI 文件：${item.target}`);
      continue;
    }
    const actualHash = sha256File(dst);
    const kitHash = sha256File(join(root, item.source));
    if (lock?.sha256?.[item.target] && actualHash !== lock.sha256[item.target]) {
      warnings.push(`本地已偏离 lockfile 哈希：${item.target}（若为通用优化请 push-back）`);
    }
    if (actualHash !== kitHash) {
      warnings.push(`与当前 linggo/ui-shell 上游版本不一致：${item.target}`);
    }
  }

  const globalsCssPath = join(targetRoot, 'src/app/globals.css');
  if (!existsSync(globalsCssPath)) {
    errors.push('缺少 src/app/globals.css');
  } else {
    const css = readFileSync(globalsCssPath, 'utf8');
    for (const imp of manifest.verifyRules.globalsCssImports) {
      if (!css.includes(imp)) errors.push(`src/app/globals.css 未引入 ${imp}`);
    }
  }

  const layoutPath = join(targetRoot, 'src/app/layout.tsx');
  if (!existsSync(layoutPath)) {
    errors.push('缺少 src/app/layout.tsx');
  } else {
    const layout = readFileSync(layoutPath, 'utf8');
    for (const token of manifest.verifyRules.layoutContains) {
      if (!layout.includes(token)) errors.push(`src/app/layout.tsx 缺少 ${token}`);
    }
  }

  if (manifest.verifyRules.requireRealLingGoDrawer) {
    let foundDrawerMount = false;
    function walk(dir) {
      if (!existsSync(dir) || foundDrawerMount) return;
      for (const name of readdirSync(dir)) {
        if (name === 'linggo' || name === 'node_modules' || name === '.next') continue;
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
    walk(join(targetRoot, 'src'));
    if (!foundDrawerMount) {
      errors.push('未检测到原版 <LingGoDrawer /> 挂载（禁止用 Mantine Drawer 手写替代 AI 助手）');
    }
  }

  // 强制规则：接入 Agent 时禁止保留纯内存版 store（必须使用真实数据库，哪怕是轻量 SQLite）
  const adapterStorePath = join(targetRoot, 'src/lib/linggo-adapter/store.ts');
  if (existsSync(adapterStorePath)) {
    const storeText = readFileSync(adapterStorePath, 'utf8');
    if (storeText.includes('__linggoKitStore')) {
      errors.push(
        '检测到 src/lib/linggo-adapter/store.ts 仍在使用内存版 __linggoKitStore（接入 Agent 必须使用数据库持久化，如 MySQL / PostgreSQL / SQLite）'
      );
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
  console.log(`✓ LingGo UI 1:1 校验通过（${targetRoot}）：受控壳层、主题令牌与原版 LingGoDrawer 全部就绪。`);
}
