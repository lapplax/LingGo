// Assemble outside the source tree so undeclared host dependencies cannot mask integration errors.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addItems } from './lib/registry-engine.mjs';

const kit = fileURLToPath(new URL('../', import.meta.url));
const project = mkdtempSync(join(tmpdir(), 'linggo-check-'));
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
function run(...args) {
  execFileSync(npm, args, {
    cwd: project, stdio: 'inherit',
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1' },
  });
}
function copy(from, to) {
  const target = join(project, to);
  mkdirSync(dirname(target), { recursive: true });
  cpSync(join(kit, from), target, { recursive: true });
}
function typecheck(name, paths) {
  console.log('Checking ' + name);
  writeFileSync(join(project, 'tsconfig.check.json'), JSON.stringify({
    extends: './tsconfig.json', include: paths, compilerOptions: { incremental: false },
  }));
  run('run', 'typecheck', '--', '-p', 'tsconfig.check.json');
}
try {
  for (const file of ['package.json', 'package-lock.json', 'tsconfig.json', 'postcss.config.mjs', 'src']) {
    copy('examples/nextjs/' + file, file);
  }
  const deps = JSON.parse(readFileSync(join(kit, 'package.deps.json'), 'utf8'));
  const consumer = JSON.parse(readFileSync(join(project, 'package.json'), 'utf8'));
  for (const name of Object.keys(deps.requiredDependencies)) {
    if (!consumer.dependencies[name]) throw new Error('Missing declared dependency: ' + name);
  }
  run('ci', '--no-audit', '--no-fund');
  copy('src/lib/linggo-core', 'src/lib/linggo-core');
  typecheck('core', ['src/lib/linggo-core/**/*.ts']);
  copy('src/components/linggo', 'src/components/linggo');
  addItems({ repoRoot: kit, targetDir: project, itemIds: ['dot-wipe'], noLock: true });
  copy('templates/app/LingGoMount.tsx', 'src/components/LingGoMount.tsx');
  typecheck('UI', ['src/components/**/*.ts', 'src/components/**/*.tsx']);
  copy('templates/adapter', 'src/lib/linggo-adapter');
  copy('templates/api/linggo', 'src/app/api/linggo');
  run('run', 'typecheck');
  run('run', 'build');
  execFileSync(process.execPath, [join(kit, 'scripts/check-http.mjs')], { cwd: project, stdio: 'inherit' });

  for (const [addon, packages] of Object.entries({
    'image-tools': [], 'vision-locate': [], 'vision-diff': ['pixelmatch@8.0.0'],
    'doc-parser': ['exceljs@4.4.0', 'mammoth@1.13.0', 'unpdf@0.12.2'],
  })) {
    if (packages.length) run('install', '--no-audit', '--no-fund', '--save-exact', ...packages);
    const target = 'src/lib/linggo-adapter/addons/' + addon;
    const paths = [target + '/**/*.ts'];
    if (addon === 'doc-parser') {
      copy('addons/doc-parser/parser.ts', target + '/parser.ts');
      const route = 'src/app/api/linggo/parse-file/route.ts';
      copy('addons/doc-parser/route.ts', route);
      paths.push(route);
    } else {
      copy('addons/' + addon, target);
    }
    typecheck(addon, paths);
  }
  run('run', 'typecheck');
  console.log('PASS independent consumer and all four add-on type checks');
} finally {
  rmSync(project, { recursive: true, force: true });
}
