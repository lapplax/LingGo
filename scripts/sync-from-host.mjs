import { existsSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EngineError, pushBackItems } from './lib/registry-engine.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
const apply = args.includes('--apply');
const targetArg = args.find((a) => !a.startsWith('-'));

if (!targetArg) {
  console.error(
    '用法：node scripts/sync-from-host.mjs <宿主项目路径> [--apply]\n' +
      '  默认仅对比差异（不写入）；加 --apply 将宿主 src/components/linggo 同步回本仓库。'
  );
  process.exit(1);
}

const hostRoot = realpathSync(targetArg);
const syncDirRel = 'src/components/linggo';
const hostDir = join(hostRoot, syncDirRel);
const kitDir = join(root, syncDirRel);

if (!existsSync(hostDir)) {
  console.error(`宿主项目不存在 ${syncDirRel}：${hostDir}`);
  process.exit(1);
}

try {
  const res = pushBackItems({
    repoRoot: root,
    targetDir: hostRoot,
    itemIds: ['core'],
    apply,
    scopeDirRel: syncDirRel,
    deleteRemovedInKit: true,
  });

  for (const skipped of res.skippedForeign) {
    if (skipped.changed) {
      console.log(
        `ℹ 跳过归属 ${skipped.ownerItemId} 的受控文件：${skipped.target}（唯一源：${skipped.source}；如需回流请改用 node scripts/linggo.mjs push-back --target "${hostRoot}" --items ${skipped.ownerItemId} --apply 或 node scripts/sync-ui.mjs push-back "${hostRoot}" --apply）`
      );
    }
  }

  const added = res.added.map((f) => f.target.slice(syncDirRel.length + 1));
  const modified = res.modified.map((f) => f.target.slice(syncDirRel.length + 1));
  const removed = res.removed.map((f) => f.target.slice(syncDirRel.length + 1));

  if (added.length === 0 && modified.length === 0 && removed.length === 0) {
    console.log(`✓ 无差异：宿主与独立项目的 ${syncDirRel} 已完全一致。`);
    process.exit(0);
  }

  console.log(`比对范围：${syncDirRel}`);
  if (added.length) console.log('  + 新增:', added.join(', '));
  if (modified.length) console.log('  ~ 修改:', modified.join(', '));
  if (removed.length) console.log('  - 宿主已删除:', removed.join(', '));

  if (!apply) {
    console.log('\n（当前为预览模式，未写入任何文件；确认后加 --apply 执行回流同步）');
    process.exit(0);
  }

  console.log(
    `\n✓ 已回流同步 ${added.length + modified.length} 个变更文件（移除 ${removed.length} 个）到 ${kitDir}。`
  );
} catch (err) {
  if (err instanceof EngineError) {
    console.error(`✗ ${err.message}`);
    process.exit(err.exitCode || 1);
  }
  throw err;
}
