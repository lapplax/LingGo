import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  EngineError,
  addItems,
  formatDependencyNotes,
  rollbackCore,
  syncItems,
} from './lib/registry-engine.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const [target, mode, stamp, ...extra] = process.argv.slice(2);
const ALLOWED_MODES = new Set([undefined, '--core-only', '--upgrade-core', '--rollback-core']);
if (!target || !ALLOWED_MODES.has(mode) || extra.length || (mode === '--rollback-core') !== Boolean(stamp)) {
  throw new Error(
    '用法：node scripts/install.mjs <接入项目路径> [--core-only | --upgrade-core | --rollback-core <备份时间戳>]'
  );
}

const dest = realpathSync(target);

try {
  if (mode === '--rollback-core') {
    const count = rollbackCore({ repoRoot: root, targetDir: dest, stamp });
    console.log('已回退 LingGo 核心升级，恢复文件数：', count);
  } else if (mode === '--upgrade-core') {
    const res = syncItems({
      repoRoot: root,
      targetDir: dest,
      itemIds: ['core'],
      force: true,
      noLock: true,
      backupRootName: '.linggo-backup',
    });
    console.log(
      '已升级 LingGo 核心与 UI 至',
      dest,
      res.backupDir
        ? `（旧版已备份至 ${res.backupDir}，未触碰适配器与 API 路由）`
        : '（未触碰适配器与 API 路由）'
    );
    for (const line of formatDependencyNotes(res.depCheck)) {
      console.log(`ℹ ${line}`);
    }
  } else {
    const itemIds = mode === '--core-only' ? ['core'] : ['core-starter'];
    const res = addItems({
      repoRoot: root,
      targetDir: dest,
      itemIds,
      force: false,
      noLock: true,
    });
    console.log('已安装至', dest, '请按 README 接入依赖和认证。');
    for (const line of formatDependencyNotes(res.depCheck)) {
      console.log(`ℹ ${line}`);
    }
  }
} catch (err) {
  if (err instanceof EngineError) {
    console.error(err.message);
    process.exit(err.exitCode || 1);
  }
  throw err;
}
