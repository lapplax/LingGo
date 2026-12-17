import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
} from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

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

function collectFiles(dir, base = dir) {
  const out = new Map();
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (name === '.DS_Store') continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      for (const [k, v] of collectFiles(full, base)) out.set(k, v);
    } else if (st.isFile()) {
      out.set(relative(base, full), full);
    }
  }
  return out;
}

const hostFiles = collectFiles(hostDir);
const kitFiles = collectFiles(kitDir);

const added = [];
const modified = [];
const removed = [];

for (const [rel, hostFile] of hostFiles) {
  const kitFile = kitFiles.get(rel);
  if (!kitFile) {
    added.push(rel);
  } else {
    const a = readFileSync(hostFile);
    const b = readFileSync(kitFile);
    if (!a.equals(b)) modified.push(rel);
  }
}
for (const rel of kitFiles.keys()) {
  if (!hostFiles.has(rel)) removed.push(rel);
}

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

for (const rel of [...added, ...modified]) {
  const src = hostFiles.get(rel);
  const dst = join(kitDir, rel);
  mkdirSync(dirname(dst), { recursive: true });
  cpSync(src, dst);
}
for (const rel of removed) {
  rmSync(join(kitDir, rel), { force: true });
}

console.log(`\n✓ 已回流同步 ${added.length + modified.length} 个变更文件（移除 ${removed.length} 个）到 ${kitDir}。`);
