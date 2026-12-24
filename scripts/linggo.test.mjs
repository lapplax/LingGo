import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  EngineError,
  LOCK_FILENAME,
  UI_LOCK_FILENAME,
  addItems,
  loadRegistry,
  resolveItems,
  sha256File,
  syncItems,
  verifyTarget,
} from './lib/registry-engine.mjs';

const realRepoRoot = fileURLToPath(new URL('../', import.meta.url));

function makeTempDir(prefix = 'linggo-test-') {
  return mkdtempSync(join(tmpdir(), prefix));
}

function createIsolatedRepo() {
  const repo = makeTempDir('linggo-mock-repo-');
  for (const rel of ['registry.json', 'package.deps.json', 'ui', 'src', 'templates', 'addons', 'scripts']) {
    cpSync(join(realRepoRoot, rel), join(repo, rel), { recursive: true });
  }
  return repo;
}

function runNode(scriptPath, args, cwd = realRepoRoot) {
  return spawnSync(process.execPath, [scriptPath, ...args], {
    cwd,
    encoding: 'utf8',
  });
}

function makeMinimalNextHost(dir, { withDrawer = true, withDbStore = true } = {}) {
  mkdirSync(join(dir, 'src/app'), { recursive: true });
  mkdirSync(join(dir, 'src/components'), { recursive: true });
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({
      name: 'mock-host',
      private: true,
      dependencies: {
        '@mantine/core': '^9.8.2',
        '@mantine/hooks': '^9.8.2',
        'lucide-react': '^1.78.0',
      },
    }),
    'utf8'
  );
  writeFileSync(join(dir, 'src/app/globals.css'), '@import "./globals-custom.css";\n', 'utf8');
  writeFileSync(
    join(dir, 'src/app/layout.tsx'),
    'export default function Layout({ children }: any) { return <body className="bbg-admin-body"><AdminThemeProvider>{children}</AdminThemeProvider></body>; }\n',
    'utf8'
  );
  if (withDrawer) {
    writeFileSync(
      join(dir, 'src/components/LingGoMount.tsx'),
      'export function LingGoMount() { return <LingGoDrawer />; }\n',
      'utf8'
    );
  }
  if (withDbStore) {
    mkdirSync(join(dir, 'src/lib/linggo-adapter'), { recursive: true });
    writeFileSync(
      join(dir, 'src/lib/linggo-adapter/store.ts'),
      'export const linggoStore = { db: "sqlite" };\n',
      'utf8'
    );
  }
}

test('1. 拓扑依赖解析、23 个 Item 声明、过滤规则、安全拦截与依赖体检', () => {
  const registry = loadRegistry(realRepoRoot);
  const deps = JSON.parse(readFileSync(join(realRepoRoot, 'package.deps.json'), 'utf8'));
  assert.equal(registry.version, deps.version);
  assert.match(registry.version, /^\d+\.\d+\.\d+$/);
  assert.equal(Object.keys(registry.items).length, 23);

  assert.deepEqual(resolveItems(registry, ['core-starter']), [
    'core-runtime',
    'dot-wipe',
    'ui-tokens',
    'core',
    'core-starter',
  ]);
  assert.deepEqual(resolveItems(registry, ['server']), ['core-runtime', 'server']);
  assert.deepEqual(resolveItems(registry, ['addon-tool-loopback']), [
    'core-runtime',
    'server',
    'addon-tool-loopback',
  ]);
  assert.deepEqual(resolveItems(registry, ['addon-pi-runner']), [
    'core-runtime',
    'server',
    'addon-pi-runner',
  ]);
  assert.deepEqual(resolveItems(registry, ['ui-base']), ['dot-wipe', 'ui-tokens', 'ui-mantine', 'ui-base']);
  assert.deepEqual(resolveItems(registry, ['addon-doc-parser']), ['addon-doc-parser']);
  assert.deepEqual(resolveItems(registry, ['route-dot-wipe-nextjs']), [
    'dot-wipe',
    'route-dot-wipe-nextjs',
  ]);

  const listRes = runNode(join(realRepoRoot, 'scripts/linggo.mjs'), ['list', '--json']);
  assert.equal(listRes.status, 0);
  const parsedList = JSON.parse(listRes.stdout);
  assert.equal(Object.keys(parsedList.items).length, 23);

  // Verify symlink blocking and ignored files (.DS_Store / __pycache__ / *.pyc)
  const mockRepo = createIsolatedRepo();
  const host = makeTempDir('linggo-host-1-');
  try {
    mkdirSync(join(mockRepo, 'ui/controls/__pycache__'), { recursive: true });
    writeFileSync(join(mockRepo, 'ui/controls/.DS_Store'), 'junk', 'utf8');
    writeFileSync(join(mockRepo, 'ui/controls/__pycache__/x.pyc'), 'pyc', 'utf8');
    writeFileSync(join(mockRepo, 'ui/controls/orphan.pyc'), 'pyc', 'utf8');

    writeFileSync(join(host, 'package.json'), JSON.stringify({ name: 'h', dependencies: {} }), 'utf8');
    const addRes = runNode(
      join(mockRepo, 'scripts/linggo.mjs'),
      ['add', 'ui-controls', '--target', host],
      mockRepo
    );
    assert.equal(addRes.status, 0, addRes.stderr);
    assert.equal(existsSync(join(host, 'src/controls/DatePicker.tsx')), true);
    assert.equal(existsSync(join(host, 'src/controls/.DS_Store')), false);
    assert.equal(existsSync(join(host, 'src/controls/__pycache__')), false);
    assert.equal(existsSync(join(host, 'src/controls/orphan.pyc')), false);
    assert.match(addRes.stdout, /npm install @mantine\/core lucide-react/);

    // Symlink target must be blocked
    const symTarget = makeTempDir('linggo-sym-');
    const realFile = join(symTarget, 'secret.txt');
    writeFileSync(realFile, 'secret', 'utf8');
    mkdirSync(join(host, 'src/app'), { recursive: true });
    symlinkSync(realFile, join(host, 'src/app/globals-custom.css'));
    assert.throws(
      () => addItems({ repoRoot: mockRepo, targetDir: host, itemIds: ['ui-base'], force: true }),
      (err) => err instanceof EngineError && /符号链接/.test(err.message)
    );
    rmSync(symTarget, { recursive: true, force: true });
  } finally {
    rmSync(mockRepo, { recursive: true, force: true });
    rmSync(host, { recursive: true, force: true });
  }
});

test('2. managed 本地修改拦停（退出码 2）与 --force 整目录完整备份及孤儿清理（不误删 dot-wipe）', () => {
  const mockRepo = createIsolatedRepo();
  const host = makeTempDir('linggo-host-2-');
  try {
    makeMinimalNextHost(host, { withDrawer: false, withDbStore: true });

    // Install core (expands dot-wipe + ui-tokens + core)
    const addRes = runNode(
      join(mockRepo, 'scripts/linggo.mjs'),
      ['add', 'core', '--target', host],
      mockRepo
    );
    assert.equal(addRes.status, 0, addRes.stderr);
    assert.equal(existsSync(join(host, 'src/components/linggo/LingGoDotWipeOverlay.tsx')), true);

    // Local edit to a managed file in core
    const drawerPath = join(host, 'src/components/linggo/LingGoDrawer.tsx');
    const originalDrawer = readFileSync(drawerPath, 'utf8');
    writeFileSync(drawerPath, originalDrawer + '\n// local edit\n', 'utf8');

    // Add an obsolete orphan file in src/components/linggo/
    const orphanPath = join(host, 'src/components/linggo/LegacyDeadWidget.tsx');
    writeFileSync(orphanPath, 'export const dead = true;\n', 'utf8');

    // sync without --force must exit with code 2 and leave local edit untouched
    const blockedRes = runNode(
      join(mockRepo, 'scripts/linggo.mjs'),
      ['sync', '--target', host],
      mockRepo
    );
    assert.equal(blockedRes.status, 2);
    assert.match(blockedRes.stderr, /LingGoDrawer\.tsx/);
    assert.equal(readFileSync(drawerPath, 'utf8').includes('// local edit'), true);

    // dry-run should not write anything
    const dryRes = runNode(
      join(mockRepo, 'scripts/linggo.mjs'),
      ['sync', '--target', host, '--force', '--dry-run'],
      mockRepo
    );
    assert.equal(dryRes.status, 0);
    assert.equal(readFileSync(drawerPath, 'utf8').includes('// local edit'), true);
    assert.equal(existsSync(join(host, '.linggo-backup')), false);

    // sync --force must backup the ENTIRE directory, clean orphan, restore latest core, AND preserve dot-wipe
    const forceRes = runNode(
      join(mockRepo, 'scripts/linggo.mjs'),
      ['sync', '--target', host, '--force'],
      mockRepo
    );
    assert.equal(forceRes.status, 0, forceRes.stderr);
    assert.equal(readFileSync(drawerPath, 'utf8'), originalDrawer);
    assert.equal(existsSync(orphanPath), false, '废弃孤儿文件必须被清理');
    assert.equal(
      existsSync(join(host, 'src/components/linggo/LingGoDotWipeOverlay.tsx')),
      true,
      '同目录下由 dot-wipe 落盘的文件不得误删'
    );

    const backupStamps = readdirSync(join(host, '.linggo-backup'));
    assert.equal(backupStamps.length, 1);
    const bkpDir = join(host, '.linggo-backup', backupStamps[0], 'src/components/linggo');
    assert.equal(existsSync(join(bkpDir, 'LingGoDrawer.tsx')), true);
    assert.equal(existsSync(join(bkpDir, 'LingGoMark.tsx')), true, '整目录备份必须包含未改动文件');
    assert.equal(existsSync(join(bkpDir, 'LegacyDeadWidget.tsx')), true);
    assert.equal(existsSync(join(bkpDir, 'LingGoDotWipeOverlay.tsx')), true);
  } finally {
    rmSync(mockRepo, { recursive: true, force: true });
    rmSync(host, { recursive: true, force: true });
  }
});

test('局部同步和追加安装不能把其他模块的本地修改写成干净基线', (t) => {
  const host = makeTempDir();
  t.after(() => rmSync(host, { recursive: true, force: true }));
  const opts = { repoRoot: realRepoRoot, targetDir: host };
  addItems({ ...opts, itemIds: ['core-starter', 'addon-image-tools'] });
  const rel = 'src/lib/linggo-core/config.ts';
  const edited = join(host, rel);
  const originalHash = sha256File(edited);
  writeFileSync(edited, '// 本地未提交改动\n');
  const check = () => {
    const lock = JSON.parse(readFileSync(join(host, LOCK_FILENAME), 'utf8'));
    assert.equal(lock.sha256[rel], originalHash);
    assert.throws(() => syncItems({ ...opts, itemIds: ['core'] }),
      (err) => err.exitCode === 2 && err.dirtyFiles.includes(rel));
    assert.equal(readFileSync(edited, 'utf8'), '// 本地未提交改动\n');
  };
  check();
  syncItems({ ...opts, itemIds: ['addon-image-tools'] });
  check();
  addItems({ ...opts, itemIds: ['ui-controls'] });
  check();
});

test('双锁下同步共享依赖不得接受其他 UI 文件或非 UI 模块的本地修改', (t) => {
  const host = makeTempDir();
  t.after(() => rmSync(host, { recursive: true, force: true }));
  const opts = { repoRoot: realRepoRoot, targetDir: host };
  const init = runNode(join(realRepoRoot, 'scripts/sync-ui.mjs'), ['init', host]);
  assert.equal(init.status, 0, init.stderr);
  addItems({ ...opts, itemIds: ['ui-controls'] });
  const rel = 'src/components/admin/AdminThemeToggle.tsx';
  const originalHash = sha256File(join(host, rel));
  writeFileSync(join(host, rel), '// 修改主题\n');
  syncItems({ ...opts, itemIds: ['dot-wipe'] });
  for (const key of [LOCK_FILENAME, UI_LOCK_FILENAME]) {
    assert.equal(JSON.parse(readFileSync(join(host, key), 'utf8')).sha256[rel], originalHash);
  }
  const ui = { ...opts, itemIds: ['ui-base'], lockMode: 'linggo-ui' };
  assert.throws(() => syncItems(ui), { exitCode: 2 });
  writeFileSync(join(host, 'src/controls/index.ts'), '// 修改控件\n');
  syncItems({ ...ui, force: true });
  assert.throws(() => syncItems({ ...opts, itemIds: ['ui-controls'] }), { exitCode: 2 });
});

test('清理已下架文件时两个锁都移除旧记录，宿主随后重建的文件不会再被删除', (t) => {
  const host = makeTempDir();
  t.after(() => rmSync(host, { recursive: true, force: true }));
  const opts = { repoRoot: realRepoRoot, targetDir: host, itemIds: ['ui-controls'] };
  const init = runNode(join(realRepoRoot, 'scripts/sync-ui.mjs'), ['init', host]);
  assert.equal(init.status, 0, init.stderr);
  addItems(opts);
  const rel = 'src/controls/Retired.ts';
  const file = join(host, rel);
  writeFileSync(file, '// 曾经受控\n');
  for (const name of [LOCK_FILENAME, UI_LOCK_FILENAME]) {
    const path = join(host, name);
    const lock = JSON.parse(readFileSync(path, 'utf8'));
    lock.sha256[rel] = sha256File(file);
    writeFileSync(path, JSON.stringify(lock));
  }
  syncItems(opts);
  assert.equal(existsSync(file), false);
  for (const name of [LOCK_FILENAME, UI_LOCK_FILENAME]) {
    assert.equal(JSON.parse(readFileSync(join(host, name), 'utf8')).sha256[rel], undefined);
  }
  writeFileSync(file, '// 曾经受控\n');
  syncItems(opts);
  assert.equal(existsSync(file), true);
});

test('3. owned 文件永不被 sync 覆盖且 verify 跳过（含 addon-doc-parser 单文件覆写）', () => {
  const mockRepo = createIsolatedRepo();
  const host = makeTempDir('linggo-host-3-');
  try {
    makeMinimalNextHost(host, { withDrawer: true, withDbStore: true });

    // Install addon-doc-parser + core-starter
    const addRes = runNode(
      join(mockRepo, 'scripts/linggo.mjs'),
      ['add', 'addon-doc-parser', 'core-starter', '--target', host, '--force'],
      mockRepo
    );
    assert.equal(addRes.status, 0, addRes.stderr);

    const parserPath = join(host, 'src/lib/linggo-adapter/addons/doc-parser/parser.ts');
    const routePath = join(host, 'src/app/api/linggo/parse-file/route.ts');
    const toolsPath = join(host, 'src/lib/linggo-adapter/tools.ts');
    const storePath = join(host, 'src/lib/linggo-adapter/store.ts');

    // Host customizes owned files (route.ts and tools.ts)
    const customRouteContent = '// custom host auth on parse-file route\nexport async function POST() {}\n';
    const customToolsContent = '// custom business tools\nexport const LINGGO_TOOLS = [];\n';
    writeFileSync(routePath, customRouteContent, 'utf8');
    writeFileSync(toolsPath, customToolsContent, 'utf8');
    const customStoreContent = 'export const linggoStore = { db: "sqlite" };\n';
    writeFileSync(storePath, customStoreContent, 'utf8');

    // Modify upstream managed parser.ts AND owned route.ts in mockRepo
    writeFileSync(
      join(mockRepo, 'addons/doc-parser/parser.ts'),
      readFileSync(join(mockRepo, 'addons/doc-parser/parser.ts'), 'utf8') + '\n// upstream v2\n',
      'utf8'
    );
    writeFileSync(
      join(mockRepo, 'addons/doc-parser/route.ts'),
      '// upstream route changed\n',
      'utf8'
    );

    // Remove __linggoKitStore only in host store (already db store) and run sync --force
    const syncRes = runNode(
      join(mockRepo, 'scripts/linggo.mjs'),
      ['sync', '--target', host, '--force'],
      mockRepo
    );
    assert.equal(syncRes.status, 0, syncRes.stderr);

    // managed parser.ts must be updated, while owned route.ts & tools.ts must remain untouched
    assert.equal(readFileSync(parserPath, 'utf8').includes('// upstream v2'), true);
    assert.equal(readFileSync(routePath, 'utf8'), customRouteContent);
    assert.equal(readFileSync(toolsPath, 'utf8'), customToolsContent);
    assert.equal(readFileSync(storePath, 'utf8'), customStoreContent);

    // verify must pass even though owned files differ from upstream
    const verifyRes = runNode(
      join(mockRepo, 'scripts/linggo.mjs'),
      ['verify', '--target', host],
      mockRepo
    );
    assert.equal(verifyRes.status, 0, verifyRes.stderr);
  } finally {
    rmSync(mockRepo, { recursive: true, force: true });
    rmSync(host, { recursive: true, force: true });
  }
});

test('4. 无锁老项目 --items core --force --no-lock 与 install.mjs --upgrade-core 接管升级', () => {
  const mockRepo = createIsolatedRepo();
  const host = makeTempDir('linggo-host-4-');
  try {
    // Simulate a legacy consumer installed via old install.mjs (no lockfiles at all)
    cpSync(join(mockRepo, 'src/lib/linggo-core'), join(host, 'src/lib/linggo-core'), {
      recursive: true,
    });
    cpSync(join(mockRepo, 'src/components/linggo'), join(host, 'src/components/linggo'), {
      recursive: true,
    });
    cpSync(join(mockRepo, 'templates/adapter'), join(host, 'src/lib/linggo-adapter'), {
      recursive: true,
    });
    cpSync(join(mockRepo, 'templates/api/linggo'), join(host, 'src/app/api/linggo'), {
      recursive: true,
    });
    cpSync(join(mockRepo, 'templates/app/LingGoMount.tsx'), join(host, 'src/components/LingGoMount.tsx'));

    // Mutate core file, add legacy dead file, and customize adapter
    writeFileSync(join(host, 'src/lib/linggo-core/index.ts'), '// old v1.1 core\n', 'utf8');
    writeFileSync(join(host, 'src/lib/linggo-core/obsolete-old.ts'), '// dead file\n', 'utf8');
    const customTools = '// consumer custom tool\n';
    writeFileSync(join(host, 'src/lib/linggo-adapter/tools.ts'), customTools, 'utf8');

    const existingTokens = join(host, 'src/app/tokens.css');
    mkdirSync(dirname(existingTokens), { recursive: true });
    writeFileSync(existingTokens, '/* old theme */');

    // install.mjs --core-only must refuse silent overwrite
    const refused = runNode(join(mockRepo, 'scripts/install.mjs'), [host, '--core-only'], mockRepo);
    assert.notEqual(refused.status, 0);

    // sync without --force on lockless host must fail
    const syncNoForce = runNode(
      join(mockRepo, 'scripts/linggo.mjs'),
      ['sync', '--target', host, '--items', 'core'],
      mockRepo
    );
    assert.notEqual(syncNoForce.status, 0);

    // install.mjs --upgrade-core delegates to sync --items core --force --no-lock
    const upgRes = runNode(join(mockRepo, 'scripts/install.mjs'), [host, '--upgrade-core'], mockRepo);
    assert.equal(upgRes.status, 0, upgRes.stderr);

    assert.equal(existsSync(join(host, LOCK_FILENAME)), false, '--no-lock 不得新增 linggo.lock.json');
    assert.equal(existsSync(join(host, UI_LOCK_FILENAME)), false);
    assert.equal(existsSync(join(host, 'src/lib/linggo-core/obsolete-old.ts')), false);
    assert.equal(
      existsSync(join(host, 'src/components/linggo/LingGoDotWipeOverlay.tsx')),
      true,
      '升级 core 必须自动补齐 dot-wipe'
    );
    assert.equal(readFileSync(join(host, 'src/lib/linggo-adapter/tools.ts'), 'utf8'), customTools);
    assert.equal(
      readFileSync(join(host, 'src/lib/linggo-core/index.ts'), 'utf8'),
      readFileSync(join(mockRepo, 'src/lib/linggo-core/index.ts'), 'utf8')
    );

    const bkpStamps = readdirSync(join(host, '.linggo-backup'));
    assert.equal(bkpStamps.length, 1);
    assert.equal(
      readFileSync(join(host, '.linggo-backup', bkpStamps[0], 'src/lib/linggo-core/index.ts'), 'utf8'),
      '// old v1.1 core\n'
    );

    const rollback = () => runNode(join(mockRepo, 'scripts/install.mjs'),
      [host, '--rollback-core', bkpStamps[0]], mockRepo);
    const loading = join(host, 'src/components/common/DotMatrixLoading.tsx');
    const upgraded = readFileSync(loading);
    const corePath = join(host, 'src/lib/linggo-core/index.ts');
    const upgradedCoreHash = sha256File(corePath);
    writeFileSync(loading, '// 升级后用户又修改了文件\n');
    const blocked = rollback();
    assert.equal(blocked.status, 2, blocked.stderr);
    assert.equal(sha256File(corePath), upgradedCoreHash, '回退冲突应在写入前拦停');
    assert.equal(readFileSync(loading, 'utf8'), '// 升级后用户又修改了文件\n');
    writeFileSync(loading, upgraded);
    const restored = rollback();
    assert.equal(restored.status, 0, restored.stderr);
    assert.equal(existsSync(loading), false);
    assert.equal(readFileSync(existingTokens, 'utf8'), '/* old theme */');
    const repeated = rollback();
    assert.equal(repeated.status, 0, repeated.stderr);
    assert.match(repeated.stdout, /恢复文件数： 0/);
    assert.equal(readFileSync(corePath, 'utf8'), '// old v1.1 core\n');
    assert.equal(readFileSync(join(host, 'src/lib/linggo-core/obsolete-old.ts'), 'utf8'), '// dead file\n');
    assert.equal(readFileSync(join(host, 'src/lib/linggo-adapter/tools.ts'), 'utf8'), customTools);
  } finally {
    rmSync(mockRepo, { recursive: true, force: true });
    rmSync(host, { recursive: true, force: true });
  }
});

test('5. 双锁共存联动刷新、pathMap 继承与 linggo-ui.lock.json（含 isCustomMode）向后兼容校验', () => {
  const mockRepo = createIsolatedRepo();
  const hostStandard = makeTempDir('linggo-host-5a-');
  const hostCustom = makeTempDir('linggo-host-5b-');
  try {
    makeMinimalNextHost(hostStandard, { withDrawer: true, withDbStore: true });

    // 1) Start with legacy sync-ui.mjs init (only linggo-ui.lock.json)
    const initRes = runNode(join(mockRepo, 'scripts/sync-ui.mjs'), ['init', hostStandard], mockRepo);
    assert.equal(initRes.status, 0, initRes.stderr);
    assert.equal(existsSync(join(hostStandard, UI_LOCK_FILENAME)), true);
    assert.equal(existsSync(join(hostStandard, LOCK_FILENAME)), false);

    assert.ok(existsSync(join(hostStandard, 'src/app/tokens.css')));
    assert.ok(existsSync(join(hostStandard, 'src/components/admin/AdminThemeProvider.tsx')));
    // Inject pathMap / verifyPaths into linggo-ui.lock.json to verify inheritance
    const uiLockBefore = JSON.parse(readFileSync(join(hostStandard, UI_LOCK_FILENAME), 'utf8'));
    uiLockBefore.verifyPaths = { globalsCss: 'src/app/globals.css', layout: 'src/app/layout.tsx' };
    writeFileSync(
      join(hostStandard, UI_LOCK_FILENAME),
      JSON.stringify(uiLockBefore, null, 2) + '\n',
      'utf8'
    );

    // 2) linggo.mjs add ui-controls must inherit ui-base + verifyPaths into linggo.lock.json
    const addControls = runNode(
      join(mockRepo, 'scripts/linggo.mjs'),
      ['add', 'ui-controls', '--target', hostStandard],
      mockRepo
    );
    assert.equal(addControls.status, 0, addControls.stderr);
    const linggoLock1 = JSON.parse(readFileSync(join(hostStandard, LOCK_FILENAME), 'utf8'));
    assert.deepEqual(linggoLock1.items, ['dot-wipe', 'ui-tokens', 'ui-mantine', 'ui-base', 'ui-controls']);
    assert.deepEqual(linggoLock1.verifyPaths, uiLockBefore.verifyPaths);

    // 3) Modify upstream dot-wipe in mockRepo and run sync-ui.mjs sync -> must auto-refresh linggo.lock.json too!
    const wipeSource = join(mockRepo, 'ui/effects/LingGoDotWipeOverlay.tsx');
    writeFileSync(wipeSource, readFileSync(wipeSource, 'utf8') + '\n// v1.5.1\n', 'utf8');
    const syncUiRes = runNode(join(mockRepo, 'scripts/sync-ui.mjs'), ['sync', hostStandard], mockRepo);
    assert.equal(syncUiRes.status, 0, syncUiRes.stderr);

    const expectedHash = sha256File(wipeSource);
    const uiLockAfter = JSON.parse(readFileSync(join(hostStandard, UI_LOCK_FILENAME), 'utf8'));
    const linggoLockAfter = JSON.parse(readFileSync(join(hostStandard, LOCK_FILENAME), 'utf8'));
    assert.equal(uiLockAfter.sha256['src/components/linggo/LingGoDotWipeOverlay.tsx'], expectedHash);
    assert.equal(linggoLockAfter.sha256['src/components/linggo/LingGoDotWipeOverlay.tsx'], expectedHash);

    // 4) Conversely, dirty local edit + sync-ui.mjs sync --force must backup to .linggo-ui-backup/
    const btnPath = join(hostStandard, 'src/components/admin/AdminDotButton.tsx');
    writeFileSync(btnPath, readFileSync(btnPath, 'utf8') + '\n// local tweak\n', 'utf8');
    const blockedSyncUi = runNode(join(mockRepo, 'scripts/sync-ui.mjs'), ['sync', hostStandard], mockRepo);
    assert.equal(blockedSyncUi.status, 2);

    const forceSyncUi = runNode(
      join(mockRepo, 'scripts/sync-ui.mjs'),
      ['sync', hostStandard, '--force'],
      mockRepo
    );
    assert.equal(forceSyncUi.status, 0, forceSyncUi.stderr);
    assert.equal(existsSync(join(hostStandard, '.linggo-ui-backup')), true);

    // 5) Custom mode (isCustomMode) verify must match ui/effects/LingGoDotWipeOverlay.tsx via registry.json
    mkdirSync(join(hostCustom, 'packages/gm-ui'), { recursive: true });
    const customWipePath = join(hostCustom, 'packages/gm-ui/LingGoDotWipeOverlay.tsx');
    cpSync(wipeSource, customWipePath);
    const customHash = sha256File(customWipePath);
    writeFileSync(
      join(hostCustom, UI_LOCK_FILENAME),
      JSON.stringify({
        name: 'linggo-ui',
        version: '1.4.5',
        mode: 'vite-custom-shell',
        sha256: {
          'packages/gm-ui/LingGoDotWipeOverlay.tsx': customHash,
        },
      }),
      'utf8'
    );

    // Exact match passes with 0 warnings
    const customOk = verifyTarget({ repoRoot: mockRepo, targetDir: hostCustom, preferUiLock: true });
    assert.equal(customOk.ok, true);
    assert.equal(customOk.isCustomMode, true);
    assert.equal(customOk.warnings.length, 0);

    // Outdated custom wipe vs upstream must emit upstream mismatch warning (proving registry lookup works!)
    writeFileSync(wipeSource, readFileSync(wipeSource, 'utf8') + '\n// newer upstream\n', 'utf8');
    const customWarn = runNode(join(mockRepo, 'scripts/sync-ui.mjs'), ['verify', hostCustom], mockRepo);
    assert.equal(customWarn.status, 0);
    assert.match(customWarn.stdout, /ui\/effects\/LingGoDotWipeOverlay\.tsx/);
  } finally {
    rmSync(mockRepo, { recursive: true, force: true });
    rmSync(hostStandard, { recursive: true, force: true });
    rmSync(hostCustom, { recursive: true, force: true });
  }
});

test('6. push-back 与 sync-from-host.mjs 唯一源回流防重复文件复活', () => {
  const mockRepo = createIsolatedRepo();
  const host = makeTempDir('linggo-host-6-');
  try {
    makeMinimalNextHost(host, { withDrawer: true, withDbStore: true });
    const addRes = runNode(
      join(mockRepo, 'scripts/linggo.mjs'),
      ['add', 'core', '--target', host],
      mockRepo
    );
    assert.equal(addRes.status, 0, addRes.stderr);

    // Modify both a core component AND dot-wipe's LingGoDotWipeOverlay.tsx on host
    const hostDrawer = join(host, 'src/components/linggo/LingGoDrawer.tsx');
    const hostWipe = join(host, 'src/components/linggo/LingGoDotWipeOverlay.tsx');
    const hostNewComp = join(host, 'src/components/linggo/HostNewHelper.tsx');
    writeFileSync(hostDrawer, readFileSync(hostDrawer, 'utf8') + '\n// improved drawer\n', 'utf8');
    writeFileSync(hostWipe, readFileSync(hostWipe, 'utf8') + '\n// improved wipe\n', 'utf8');
    writeFileSync(hostNewComp, 'export const helper = 1;\n', 'utf8');

    // sync-from-host.mjs --apply must sync core components, skip dot-wipe with hint, and NEVER resurrect src/components/linggo/LingGoDotWipeOverlay.tsx
    const sfhRes = runNode(join(mockRepo, 'scripts/sync-from-host.mjs'), [host, '--apply'], mockRepo);
    assert.equal(sfhRes.status, 0, sfhRes.stderr);
    assert.match(sfhRes.stdout, /dot-wipe/);
    assert.equal(
      existsSync(join(mockRepo, 'src/components/linggo/LingGoDotWipeOverlay.tsx')),
      false,
      '禁止在 src/components/linggo/ 下复活重复文件'
    );
    assert.equal(
      readFileSync(join(mockRepo, 'src/components/linggo/LingGoDrawer.tsx'), 'utf8').includes('// improved drawer'),
      true
    );
    assert.equal(existsSync(join(mockRepo, 'src/components/linggo/HostNewHelper.tsx')), true);
    // ui/effects/LingGoDotWipeOverlay.tsx shouldn't be changed by sync-from-host
    assert.equal(
      readFileSync(join(mockRepo, 'ui/effects/LingGoDotWipeOverlay.tsx'), 'utf8').includes('// improved wipe'),
      false
    );

    // push-back --items dot-wipe --apply must flow back to ui/effects/LingGoDotWipeOverlay.tsx!
    const pbWipe = runNode(
      join(mockRepo, 'scripts/linggo.mjs'),
      ['push-back', '--target', host, '--items', 'dot-wipe', '--apply'],
      mockRepo
    );
    assert.equal(pbWipe.status, 0, pbWipe.stderr);
    assert.equal(
      readFileSync(join(mockRepo, 'ui/effects/LingGoDotWipeOverlay.tsx'), 'utf8').includes('// improved wipe'),
      true
    );
    assert.equal(existsSync(join(mockRepo, 'src/components/linggo/LingGoDotWipeOverlay.tsx')), false);
  } finally {
    rmSync(mockRepo, { recursive: true, force: true });
    rmSync(host, { recursive: true, force: true });
  }
});

test('零框架解耦边界：ui-tokens、core-runtime、core、server 与全部 addon 均不依赖 @mantine/*', () => {
  const reg = JSON.parse(readFileSync(join(realRepoRoot, 'registry.json'), 'utf8'));
  const zeroMantineIds = [
    'dot-wipe',
    'ui-tokens',
    'core-runtime',
    'core',
    'server',
    ...Object.keys(reg.items).filter((id) => id.startsWith('addon-')),
  ];
  assert.ok(zeroMantineIds.length >= 15, '应至少覆盖 dot-wipe + ui-tokens + core-runtime + core + server + 10 个 addon');

  const scanFile = (absPath, relLabel) => {
    if (!/\.(ts|tsx|js|jsx|mjs)$/.test(absPath)) return;
    const text = readFileSync(absPath, 'utf8');
    assert.ok(!text.includes('@mantine/'), `${relLabel} 不应引用 @mantine/*`);
  };

  const walk = (dirPath, prefix) => {
    for (const ent of readdirSync(dirPath, { withFileTypes: true })) {
      const full = join(dirPath, ent.name);
      const rel = `${prefix}/${ent.name}`;
      if (ent.isDirectory()) walk(full, rel);
      else scanFile(full, rel);
    }
  };

  for (const id of zeroMantineIds) {
    const item = reg.items[id];
    assert.ok(item, `缺少 registry item: ${id}`);
    const deps = item.dependencies || [];
    for (const d of deps) {
      assert.ok(!d.startsWith('@mantine/'), `${id} 的 dependencies 不应包含 ${d}`);
    }
    for (const f of item.files || []) {
      const abs = join(realRepoRoot, f.source);
      if (f.kind === 'dir') walk(abs, f.source);
      else scanFile(abs, f.source);
    }
  }
});

test('10. v1.7 生产版 server + production-starter 安装、与 core-starter 互斥及 verify --profile production', () => {
  const host = makeTempDir('linggo-prod-starter-');
  try {
    // 1) 安装 production-starter（自动带入 core + server）
    const addRes = runNode(join(realRepoRoot, 'scripts/linggo.mjs'), ['add', 'production-starter', '--target', host]);
    assert.equal(addRes.status, 0, addRes.stderr);
    assert.ok(existsSync(join(host, 'src/lib/linggo-server/index.ts')));
    assert.ok(existsSync(join(host, 'src/app/api/linggo/confirm/route.ts')));
    assert.ok(existsSync(join(host, 'src/app/api/linggo/usage/route.ts')));
    assert.ok(existsSync(join(host, 'prisma/migrations/0001_linggo_v17_mysql.sql')));

    // 2) verify --profile production 必须通过（且无测试后门）
    const verifyOk = runNode(join(realRepoRoot, 'scripts/linggo.mjs'), ['verify', '--target', host, '--profile', 'production']);
    assert.equal(verifyOk.status, 0, verifyOk.stdout + verifyOk.stderr);

    // 3) 即使传 --force，也禁止在已安装 production-starter 的项目中安装互斥的 core-starter
    const conflictRes = runNode(join(realRepoRoot, 'scripts/linggo.mjs'), ['add', 'core-starter', '--target', host, '--force']);
    assert.notEqual(conflictRes.status, 0, 'production-starter 与 core-starter 必须互斥');
    assert.match(conflictRes.stderr + conflictRes.stdout, /互斥/);

    // 4) 注入 allowUnauthenticated 后，verify --profile production 必须拦截失败
    const ctxFile = join(host, 'src/lib/linggo-adapter/context.ts');
    writeFileSync(ctxFile, readFileSync(ctxFile, 'utf8') + '\n// allowUnauthenticated\n');
    const verifyBad = runNode(join(realRepoRoot, 'scripts/linggo.mjs'), ['verify', '--target', host, '--profile', 'production']);
    assert.notEqual(verifyBad.status, 0, '检测到 allowUnauthenticated 时 production 校验必须失败');
    assert.match(verifyBad.stderr + verifyBad.stdout, /allowUnauthenticated/);
  } finally {
    rmSync(host, { recursive: true, force: true });
  }
});

test('11. v1.8 UI/Server 解耦与纯无头 server + 官方插件安装验证', () => {
  const mockRepo = createIsolatedRepo();
  const hostDirtyUi = makeTempDir('linggo-v18-ui-dirty-');
  const hostHeadless = makeTempDir('linggo-v18-headless-');
  try {
    makeMinimalNextHost(hostDirtyUi, { withDrawer: true, withDbStore: true });
    const addBoth = runNode(
      join(mockRepo, 'scripts/linggo.mjs'),
      ['add', 'core', 'server', '--target', hostDirtyUi],
      mockRepo
    );
    assert.equal(addBoth.status, 0, addBoth.stderr);

    // Modify UI file to simulate host-side UI customization, then sync ONLY server
    const drawerPath = join(hostDirtyUi, 'src/components/linggo/LingGoDrawer.tsx');
    writeFileSync(drawerPath, readFileSync(drawerPath, 'utf8') + '\n// host custom drawer\n', 'utf8');

    const syncServerOnly = runNode(
      join(mockRepo, 'scripts/linggo.mjs'),
      ['sync', '--target', hostDirtyUi, '--items', 'server'],
      mockRepo
    );
    assert.equal(syncServerOnly.status, 0, `sync --items server 不应被脏 UI 阻断: ${syncServerOnly.stderr}`);
    assert.equal(readFileSync(drawerPath, 'utf8').includes('// host custom drawer'), true);

    // Fresh headless host: install server + addon-tool-loopback + addon-pi-runner without UI
    const addHeadless = runNode(
      join(mockRepo, 'scripts/linggo.mjs'),
      ['add', 'server', 'addon-tool-loopback', 'addon-pi-runner', '--target', hostHeadless],
      mockRepo
    );
    assert.equal(addHeadless.status, 0, addHeadless.stderr);
    assert.equal(existsSync(join(hostHeadless, 'src/lib/linggo-server/index.ts')), true);
    assert.equal(existsSync(join(hostHeadless, 'src/lib/linggo-server/addons/tool-loopback.ts')), true);
    assert.equal(existsSync(join(hostHeadless, 'src/lib/linggo-server/addons/pi-runner.ts')), true);
    assert.equal(existsSync(join(hostHeadless, 'src/components/linggo')), false, '纯无头安装不得落盘抽屉 UI');
  } finally {
    rmSync(mockRepo, { recursive: true, force: true });
    rmSync(hostDirtyUi, { recursive: true, force: true });
    rmSync(hostHeadless, { recursive: true, force: true });
  }
});

test('12. v1.8 自定义宿主路径 linggo.config.json + verify --profile production', () => {
  const host = makeTempDir('linggo-v18-custom-prod-');
  try {
    const addServer = runNode(
      join(realRepoRoot, 'scripts/linggo.mjs'),
      ['add', 'server', '--target', host]
    );
    assert.equal(addServer.status, 0, addServer.stderr);

    // Write custom linggo.config.json without creating default src/app/api/linggo/* routes
    writeFileSync(
      join(host, 'linggo.config.json'),
      JSON.stringify(
        {
          routeDirs: ['src/custom-api'],
          adapterDir: 'src/custom-adapter',
          prismaMigrationsDir: 'db/migrations',
        },
        null,
        2
      ),
      'utf8'
    );

    mkdirSync(join(host, 'src/custom-api'), { recursive: true });
    mkdirSync(join(host, 'src/custom-adapter'), { recursive: true });
    mkdirSync(join(host, 'db/migrations/20261224000000_v18'), { recursive: true });

    writeFileSync(
      join(host, 'src/custom-api/route.ts'),
      'export async function POST() { return Response.json({ ok: true }); }\n',
      'utf8'
    );
    writeFileSync(
      join(host, 'src/custom-adapter/store.ts'),
      'export const store = {};\n',
      'utf8'
    );
    writeFileSync(
      join(host, 'db/migrations/20261224000000_v18/migration.sql'),
      'CREATE TABLE x (k VARCHAR(191) COLLATE utf8mb4_bin, activeBizOpKey VARCHAR(255));\n',
      'utf8'
    );

    const verifyOk = runNode(
      join(realRepoRoot, 'scripts/linggo.mjs'),
      ['verify', '--target', host, '--profile', 'production']
    );
    assert.equal(verifyOk.status, 0, verifyOk.stdout + verifyOk.stderr);

    // Inject unguarded LINGGO_ENABLE_TEST_AUTH into custom route and verify it fails production check
    writeFileSync(
      join(host, 'src/custom-api/route.ts'),
      'export async function POST() { if (process.env.LINGGO_ENABLE_TEST_AUTH === "1") return Response.json({ bypass: true }); return Response.json({ ok: true }); }\n',
      'utf8'
    );
    const verifyBad = runNode(
      join(realRepoRoot, 'scripts/linggo.mjs'),
      ['verify', '--target', host, '--profile', 'production']
    );
    assert.notEqual(verifyBad.status, 0, '自定义路径注入 LINGGO_ENABLE_TEST_AUTH 后必须失败');
    assert.match(verifyBad.stderr + verifyBad.stdout, /测试鉴权开关/);
  } finally {
    rmSync(host, { recursive: true, force: true });
  }
});

test('13. linggo init 自动探测目录生成 linggo.config.json 与 add 安装后指引输出', () => {
  const host = makeTempDir('linggo-v18-init-');
  try {
    mkdirSync(join(host, 'lib/linggo-adapter'), { recursive: true });
    mkdirSync(join(host, 'src/server/routes'), { recursive: true });
    mkdirSync(join(host, 'db/migrations'), { recursive: true });
    writeFileSync(join(host, 'src/server/routes/linggo-chat.ts'), 'export {};\n', 'utf8');

    // dry-run 不写入磁盘
    const dryRes = runNode(join(realRepoRoot, 'scripts/linggo.mjs'), [
      'init',
      '--target',
      host,
      '--dry-run',
    ]);
    assert.equal(dryRes.status, 0, dryRes.stderr);
    assert.equal(existsSync(join(host, 'linggo.config.json')), false);
    assert.match(dryRes.stdout, /"src\/server\/routes"/);

    // 真实 init 并检测目录
    const initRes = runNode(join(realRepoRoot, 'scripts/linggo.mjs'), [
      'init',
      '--target',
      host,
      '--profile',
      'headless',
    ]);
    assert.equal(initRes.status, 0, initRes.stderr);
    const cfg = JSON.parse(readFileSync(join(host, 'linggo.config.json'), 'utf8'));
    assert.equal(cfg.mode, 'headless');
    assert.equal(cfg.adapterDir, 'lib/linggo-adapter');
    assert.deepEqual(cfg.routeDirs, ['src/server/routes']);
    assert.equal(cfg.prismaMigrationsDir, 'db/migrations');

    // 已存在时无 --force 必须拦停，加 --force 允许覆盖
    const dupRes = runNode(join(realRepoRoot, 'scripts/linggo.mjs'), ['init', '--target', host]);
    assert.notEqual(dupRes.status, 0);
    const forceRes = runNode(join(realRepoRoot, 'scripts/linggo.mjs'), [
      'init',
      '--target',
      host,
      '--force',
    ]);
    assert.equal(forceRes.status, 0, forceRes.stderr);

    // add server 必须在终端输出下一步指引（来自 registry.json 的 docs 字段）
    const addServer = runNode(join(realRepoRoot, 'scripts/linggo.mjs'), [
      'add',
      'server',
      '--target',
      host,
    ]);
    assert.equal(addServer.status, 0, addServer.stderr);
    assert.match(addServer.stdout, /下一步指引：/);
    assert.match(addServer.stdout, /\[server\]/);
    assert.match(addServer.stdout, /verify --target/);
  } finally {
    rmSync(host, { recursive: true, force: true });
  }
});
