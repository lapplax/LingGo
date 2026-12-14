import { cpSync, existsSync, mkdirSync, realpathSync, lstatSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const [target, mode] = process.argv.slice(2);
if (!target || (mode && mode !== '--core-only')) {
  throw new Error('用法：node scripts/install.mjs <空白接入项目路径> [--core-only]');
}
const dest = realpathSync(target);
const copies = [
  ['src/lib/linggo-core', 'src/lib/linggo-core'],
  ['src/components/linggo', 'src/components/linggo'],
];
if (!mode) {
  copies.push(
    ['templates/adapter', 'src/lib/linggo-adapter'],
    ['templates/api/linggo', 'src/app/api/linggo'],
    ['templates/app/LingGoMount.tsx', 'src/components/LingGoMount.tsx'],
  );
}
for (const [source, out] of copies) {
  if (!existsSync(join(root, source))) throw new Error('缺少安装文件 ' + source);
  let path = dest;
  for (const part of out.split('/')) {
    path = join(path, part);
    if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error('拒绝写入符号链接 ' + path);
  }
  if (existsSync(path)) throw new Error('目标已存在，请先在隔离目录核对差异：' + path);
}
for (const [source, out] of copies) {
  const path = join(dest, out);
  mkdirSync(dirname(path), { recursive: true });
  cpSync(join(root, source), path, { recursive: true, force: false, errorOnExist: true });
}
console.log('已安装至', dest, '请按 README 接入依赖和认证。');
