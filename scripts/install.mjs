import { cpSync, existsSync, mkdirSync, realpathSync, lstatSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const [target, mode] = process.argv.slice(2);
const ALLOWED_MODES = new Set([undefined, '--core-only', '--upgrade-core']);
if (!target || !ALLOWED_MODES.has(mode)) {
  throw new Error(
    '用法：node scripts/install.mjs <接入项目路径> [--core-only | --upgrade-core]'
  );
}
const dest = realpathSync(target);
const coreCopies = [
  ['src/lib/linggo-core', 'src/lib/linggo-core'],
  ['src/components/linggo', 'src/components/linggo'],
];
const copies = [...coreCopies];
if (!mode) {
  copies.push(
    ['templates/adapter', 'src/lib/linggo-adapter'],
    ['templates/api/linggo', 'src/app/api/linggo'],
    ['templates/app/LingGoMount.tsx', 'src/components/LingGoMount.tsx'],
  );
}

for (const [source, out] of copies) {
  if (!existsSync(join(root, source))) throw new Error('缺少安装文件 ' + source);
  let cur = dest;
  for (const part of out.split('/')) {
    cur = join(cur, part);
    if (lstatSync(cur, { throwIfNoEntry: false })?.isSymbolicLink()) {
      throw new Error('拒绝写入符号链接 ' + cur);
    }
  }
  if (mode !== '--upgrade-core' && existsSync(cur)) {
    throw new Error('目标已存在，禁止静默覆盖，请先核对差异或显式使用 --upgrade-core：' + cur);
  }
}

if (mode === '--upgrade-core') {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = join(dest, '.linggo-backup', stamp);
  let backedUp = false;
  for (const [, out] of coreCopies) {
    const existingPath = join(dest, out);
    if (existsSync(existingPath)) {
      const backupTarget = join(backupDir, out);
      mkdirSync(dirname(backupTarget), { recursive: true });
      cpSync(existingPath, backupTarget, { recursive: true });
      backedUp = true;
      rmSync(existingPath, { recursive: true, force: true });
    }
  }
  for (const [source, out] of coreCopies) {
    const targetPath = join(dest, out);
    mkdirSync(dirname(targetPath), { recursive: true });
    cpSync(join(root, source), targetPath, { recursive: true });
  }
  console.log(
    '已升级 LingGo 核心与 UI 至',
    dest,
    backedUp ? `（旧版已备份至 ${backupDir}，未触碰适配器与 API 路由）` : '（未触碰适配器与 API 路由）'
  );
} else {
  for (const [source, out] of copies) {
    const targetPath = join(dest, out);
    mkdirSync(dirname(targetPath), { recursive: true });
    cpSync(join(root, source), targetPath, { recursive: true, force: false, errorOnExist: true });
  }
  console.log('已安装至', dest, '请按 README 接入依赖和认证。');
}
