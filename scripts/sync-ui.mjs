import { cpSync, existsSync, mkdirSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  EngineError,
  LOCK_FILENAME,
  assertNoSymlink,
  expandItemsFiles,
  loadRegistry,
  pushBackItems,
  readCombinedLockState,
  resolveItems,
  syncItems,
  verifyTarget,
  writeLinggoLock,
  writeUiLock,
} from './lib/registry-engine.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const [command, targetArg, ...flags] = process.argv.slice(2);
const force = flags.includes('--force');
const apply = flags.includes('--apply');

function usage() {
  console.error(
    [
      '用法：node scripts/sync-ui.mjs <command> <项目路径> [options]',
      '  init <target>                首次接入 LingGo UI 壳层并生成 linggo-ui.lock.json（存在冲突则拒绝）',
      '  sync <target> [--force]      下行同步最新 LingGo UI；若目标文件有本地改动默认拦停，--force 自动备份后覆盖',
      '  push-back <host> [--apply]   上行回流：默认预览差异，加 --apply 将宿主项目通用 UI 改进同步回 linggo/ui',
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

try {
  if (command === 'init') {
    const registry = loadRegistry(root);
    const prevState = readCombinedLockState(targetRoot, { preferUiLock: true });
    const itemIds = resolveItems(registry, ['ui-base']);
    const { files } = expandItemsFiles(root, registry, itemIds, prevState);

    for (const f of files) {
      assertNoSymlink(targetRoot, f.target);
      const dst = join(targetRoot, f.target);
      if (existsSync(dst) && !force) {
        throw new EngineError(
          `目标文件已存在（防静默覆盖）：${f.target}；如要接管请使用 sync --force`,
          1
        );
      }
    }
    for (const f of files) {
      const src = join(root, f.source);
      const dst = join(targetRoot, f.target);
      mkdirSync(dirname(dst), { recursive: true });
      cpSync(src, dst);
    }
    const uiLock = writeUiLock(root, registry, targetRoot, prevState?.uiLock, prevState, files);
    if (existsSync(join(targetRoot, LOCK_FILENAME))) {
      writeLinggoLock(root, registry, targetRoot, {
        itemIds,
        checkedFiles: files,
        prevState: readCombinedLockState(targetRoot, { preferUiLock: false }),
      });
    }
    console.log(`✓ 已初始化 LingGo UI (${uiLock.version}) 至 ${targetRoot}，并写入 linggo-ui.lock.json。`);
    process.exit(0);
  }

  if (command === 'sync') {
    const res = syncItems({
      repoRoot: root,
      targetDir: targetRoot,
      itemIds: ['dot-wipe', 'ui-base'],
      force,
      backupRootName: '.linggo-ui-backup',
      lockMode: 'linggo-ui',
    });
    const uiLock = readCombinedLockState(targetRoot, { preferUiLock: true })?.uiLock;
    if (res.toUpdate.length === 0) {
      console.log(`✓ ${targetRoot} 的 LingGo UI 已是最新，无需覆盖（已刷新 linggo-ui.lock.json）。`);
      process.exit(0);
    }
    console.log(
      `✓ 已同步 ${res.toUpdate.length} 个 LingGo UI 文件 (${uiLock?.version || ''}) 至 ${targetRoot}` +
        (res.backupDir ? `（本地修改已备份至 ${res.backupDir}）` : '')
    );
    process.exit(0);
  }

  if (command === 'push-back') {
    const registry = loadRegistry(root);
    const res = pushBackItems({
      repoRoot: root,
      targetDir: targetRoot,
      itemIds: resolveItems(registry, ['ui-base']),
      apply,
      preferUiLock: true,
    });
    const modified = [...res.added, ...res.modified];
    if (modified.length === 0) {
      console.log(`✓ 无差异：宿主项目 ${targetRoot} 的受控 UI 文件与 linggo/ui 完全一致。`);
      if (res.missingInHost.length > 0) {
        console.log(`  （宿主未包含：${res.missingInHost.map((m) => m.target).join(', ')}）`);
      }
      process.exit(0);
    }
    console.log(`检测到 ${modified.length} 个可回流至 linggo/ui 的 UI 变更：`);
    for (const item of modified) {
      console.log(`  ~ ${item.target}  ->  ${item.source}`);
    }
    if (!apply) {
      console.log('\n（当前为预览模式，未写入任何文件；核对无业务耦合后加 --apply 执行回流）');
      process.exit(0);
    }
    console.log(`\n✓ 已回流 ${modified.length} 个文件到 linggo/ui，请在 linggo 仓库核对 diff 后提交并打新 Tag。`);
    process.exit(0);
  }

  if (command === 'verify') {
    const res = verifyTarget({
      repoRoot: root,
      targetDir: targetRoot,
      itemIds: ['dot-wipe', 'ui-base'],
      preferUiLock: true,
    });
    if (res.warnings.length > 0) {
      console.log('⚠ 提醒：');
      for (const w of res.warnings) console.log(`  - ${w}`);
    }
    if (!res.ok) {
      console.error('✗ LingGo UI 1:1 校验未通过：');
      for (const e of res.errors) console.error(`  - ${e}`);
      process.exit(1);
    }
    if (res.isCustomMode) {
      console.log(
        `✓ LingGo UI 校验通过（${targetRoot}，mode=${res.mode}）：已核对 ${res.customCheckedCount} 个锁定文件。`
      );
    } else {
      console.log(
        `✓ LingGo UI 1:1 校验通过（${targetRoot}）：受控壳层、主题令牌与原版 LingGoDrawer 全部就绪。`
      );
    }
    process.exit(0);
  }
} catch (err) {
  if (err instanceof EngineError) {
    if (err.exitCode === 2 && err.dirtyFiles) {
      console.error('✗ 检测到目标项目对受控 LingGo UI 文件有本地修改，已拦停同步（防覆盖）：');
      for (const f of err.dirtyFiles) console.error(`  - ${f}`);
      console.error('\n建议处理方式：');
      console.error(`  1. 若这些改动值得回流给所有项目：先执行 node scripts/sync-ui.mjs push-back "${targetRoot}"`);
      console.error('  2. 若确认要用上游新版覆盖（会自动备份旧文件）：加 --force 重跑 sync');
    } else {
      console.error(`✗ ${err.message}`);
    }
    process.exit(err.exitCode || 1);
  }
  throw err;
}
