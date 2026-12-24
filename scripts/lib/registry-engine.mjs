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
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, posix, relative } from 'node:path';

export const LOCK_FILENAME = 'linggo.lock.json';
export const UI_LOCK_FILENAME = 'linggo-ui.lock.json';
const IGNORED_NAMES = new Set(['.DS_Store', '__pycache__']);

export class EngineError extends Error {
  constructor(message, exitCode = 1) {
    super(message);
    this.name = 'EngineError';
    this.exitCode = exitCode;
  }
}

export function isIgnoredEntry(name) {
  return IGNORED_NAMES.has(name) || name.endsWith('.pyc');
}

export function toPosix(p) {
  return p.replaceAll('\\', '/');
}

export function validateSafeRelPath(relPath) {
  if (typeof relPath !== 'string' || !relPath.trim()) {
    throw new EngineError(`非法空路径：${String(relPath)}`);
  }
  const normalized = toPosix(relPath.trim());
  if (
    normalized.includes('\0') ||
    normalized.startsWith('/') ||
    /^[a-zA-Z]:/.test(normalized)
  ) {
    throw new EngineError(`拒绝越界绝对路径：${relPath}`);
  }
  const parts = normalized.split('/');
  if (parts.some((seg) => seg === '' || seg === '.' || seg === '..')) {
    throw new EngineError(`拒绝路径穿越或空段：${relPath}`);
  }
  return normalized;
}

export function assertNoSymlink(baseDir, relPath) {
  const safe = validateSafeRelPath(relPath);
  let cur = baseDir;
  for (const part of safe.split('/')) {
    cur = join(cur, part);
    const st = lstatSync(cur, { throwIfNoEntry: false });
    if (st?.isSymbolicLink()) {
      throw new EngineError(`拒绝操作符号链接：${cur}`);
    }
  }
  return safe;
}

export function sha256File(filePath) {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

export function loadRegistry(repoRoot) {
  const regPath = join(repoRoot, 'registry.json');
  if (!existsSync(regPath)) {
    throw new EngineError(`缺少 registry.json：${regPath}`);
  }
  const reg = JSON.parse(readFileSync(regPath, 'utf8'));
  if (!reg || typeof reg.items !== 'object') {
    throw new EngineError('registry.json 格式无效：缺少 items 对象');
  }
  return reg;
}

export function resolveItems(registry, requestedIds) {
  const visited = new Set();
  const visiting = new Set();
  const ordered = [];

  function visit(id) {
    if (visited.has(id)) return;
    if (visiting.has(id)) {
      throw new EngineError(`registryDependencies 存在循环依赖：${id}`);
    }
    const item = registry.items[id];
    if (!item) {
      throw new EngineError(`未知的 Registry Item：${id}`);
    }
    visiting.add(id);
    for (const dep of item.registryDependencies || []) {
      visit(dep);
    }
    visiting.delete(id);
    visited.add(id);
    ordered.push(id);
  }

  for (const id of requestedIds) {
    visit(id);
  }
  return ordered;
}

export function resolveTargetPath(defaultTarget, lockOrState) {
  const mapped = lockOrState?.pathMap?.[defaultTarget];
  return typeof mapped === 'string' && mapped.trim()
    ? validateSafeRelPath(mapped.trim())
    : validateSafeRelPath(defaultTarget);
}

export function collectSourceDirFiles(repoRoot, sourceDirRel) {
  const safeSourceDir = assertNoSymlink(repoRoot, sourceDirRel);
  const absDir = join(repoRoot, safeSourceDir);
  if (!existsSync(absDir)) {
    throw new EngineError(`缺少上游目录：${safeSourceDir}`);
  }
  const out = [];
  function walk(curDir) {
    const entries = readdirSync(curDir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name)
    );
    for (const entry of entries) {
      if (isIgnoredEntry(entry.name)) continue;
      const full = join(curDir, entry.name);
      const st = lstatSync(full);
      if (st.isSymbolicLink()) {
        throw new EngineError(`拒绝打包上游符号链接：${full}`);
      }
      if (st.isDirectory()) {
        walk(full);
      } else if (st.isFile()) {
        out.push(toPosix(relative(absDir, full)));
      }
    }
  }
  walk(absDir);
  return out;
}

export function collectTargetDirFiles(targetRoot, dirTargetRel) {
  const safeDir = assertNoSymlink(targetRoot, dirTargetRel);
  const absDir = join(targetRoot, safeDir);
  if (!existsSync(absDir)) return [];
  const out = [];
  function walk(curDir) {
    const entries = readdirSync(curDir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name)
    );
    for (const entry of entries) {
      if (isIgnoredEntry(entry.name)) continue;
      const full = join(curDir, entry.name);
      const st = lstatSync(full);
      if (st.isSymbolicLink()) {
        throw new EngineError(`拒绝操作符号链接：${full}`);
      }
      if (st.isDirectory()) {
        walk(full);
      } else if (st.isFile()) {
        out.push(toPosix(relative(targetRoot, full)));
      }
    }
  }
  walk(absDir);
  return out;
}

function pruneEmptyDirs(absDir, stopAt) {
  if (!existsSync(absDir) || absDir === stopAt) return;
  const entries = readdirSync(absDir);
  if (entries.length === 0) {
    rmSync(absDir, { recursive: true, force: true });
    pruneEmptyDirs(dirname(absDir), stopAt);
  }
}

export function expandItemFiles(repoRoot, registry, itemId, lockOrState = null) {
  const item = registry.items[itemId];
  if (!item) throw new EngineError(`未知的 Registry Item：${itemId}`);
  const itemOwnership = item.ownership || 'managed';
  const files = [];
  const dirEntries = [];

  for (const spec of item.files || []) {
    const kind = spec.kind || 'file';
    const ownership = spec.ownership || itemOwnership;
    const sourceRel = assertNoSymlink(repoRoot, spec.source);

    if (kind === 'file') {
      const defaultTarget = validateSafeRelPath(spec.target);
      const target = resolveTargetPath(defaultTarget, lockOrState);
      if (!existsSync(join(repoRoot, sourceRel))) {
        throw new EngineError(`缺少上游文件：${sourceRel}`);
      }
      files.push({
        itemId,
        source: sourceRel,
        defaultTarget,
        target,
        kind: 'file',
        ownership,
        dirTargetRoot: null,
        sourceDir: null,
      });
    } else if (kind === 'dir') {
      const defaultDirTarget = validateSafeRelPath(spec.target);
      const dirTargetRoot = resolveTargetPath(defaultDirTarget, lockOrState);
      const subFiles = collectSourceDirFiles(repoRoot, sourceRel);
      dirEntries.push({
        itemId,
        sourceDir: sourceRel,
        defaultDirTarget,
        dirTargetRoot,
        ownership,
      });
      for (const subRel of subFiles) {
        const defaultSubTarget = posix.join(defaultDirTarget, subRel);
        const mappedOverride = lockOrState?.pathMap?.[defaultSubTarget];
        const target =
          typeof mappedOverride === 'string' && mappedOverride.trim()
            ? validateSafeRelPath(mappedOverride.trim())
            : posix.join(dirTargetRoot, subRel);
        files.push({
          itemId,
          source: posix.join(sourceRel, subRel),
          defaultTarget: defaultSubTarget,
          target,
          kind: 'dir',
          ownership,
          dirTargetRoot,
          sourceDir: sourceRel,
        });
      }
    } else {
      throw new EngineError(`未知的文件类型 kind=${kind}（item=${itemId}）`);
    }
  }

  return { files, dirEntries };
}

export function expandItemsFiles(repoRoot, registry, itemIds, lockOrState = null, { allowTargetCollisions = false } = {}) {
  const byTarget = new Map();
  const dirRoots = new Map();

  for (const itemId of itemIds) {
    const { files, dirEntries } = expandItemFiles(repoRoot, registry, itemId, lockOrState);
    for (const d of dirEntries) {
      if (!dirRoots.has(d.dirTargetRoot)) {
        dirRoots.set(d.dirTargetRoot, d);
      }
    }
    for (const f of files) {
      const existing = byTarget.get(f.target);
      if (existing) {
        if (existing.source !== f.source && !allowTargetCollisions) {
          throw new EngineError(
            `目标路径冲突：${f.target} 同时被 ${existing.itemId}(${existing.source}) 与 ${f.itemId}(${f.source}) 声明`
          );
        }
        continue;
      }
      byTarget.set(f.target, f);
    }
  }

  return {
    files: Array.from(byTarget.values()),
    dirRoots,
  };
}

export function getRepoGitInfo(repoRoot, fallbackVersion) {
  try {
    const commit = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    let tag = fallbackVersion;
    try {
      const exactTag = execFileSync('git', ['tag', '--points-at', 'HEAD', '--list', 'v' + fallbackVersion], {
        cwd: repoRoot,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
      if (exactTag) tag = exactTag;
    } catch {
      // 源码归档可能没有标签，保留清单版本。
    }
    return { commit, tag };
  } catch {
    return { commit: 'unknown', tag: fallbackVersion };
  }
}

function readJsonIfExists(filePath) {
  if (!existsSync(filePath)) return null;
  return JSON.parse(readFileSync(filePath, 'utf8'));
}

export function readCombinedLockState(targetRoot, { preferUiLock = false } = {}) {
  const linggoLock = readJsonIfExists(join(targetRoot, LOCK_FILENAME));
  const uiLock = readJsonIfExists(join(targetRoot, UI_LOCK_FILENAME));
  const activeLock = preferUiLock ? uiLock || linggoLock : linggoLock || uiLock;
  if (!activeLock) return null;

  const sourceLockType = preferUiLock
    ? uiLock
      ? 'linggo-ui'
      : 'linggo'
    : linggoLock
      ? 'linggo'
      : 'linggo-ui';

  const items =
    sourceLockType === 'linggo' && Array.isArray(linggoLock?.items)
      ? linggoLock.items
      : ['dot-wipe', 'ui-base'];

  const pathMap = activeLock.pathMap || uiLock?.pathMap || linggoLock?.pathMap || undefined;
  const verifyPaths =
    activeLock.verifyPaths || uiLock?.verifyPaths || linggoLock?.verifyPaths || undefined;
  const mode = activeLock.mode || uiLock?.mode || linggoLock?.mode || undefined;
  const sha256 = {
    ...(uiLock?.sha256 || {}),
    ...(linggoLock?.sha256 || {}),
    ...(activeLock?.sha256 || {}),
  };

  return {
    raw: activeLock,
    linggoLock,
    uiLock,
    sourceLockType,
    items,
    pathMap,
    verifyPaths,
    mode,
    sha256,
  };
}

// 只记录本次已核对的上游内容。读取宿主其他文件会把未提交的改动误认成升级基线。
function updateHashes(repoRoot, previous, checkedFiles, removedTargets = []) {
  const hashes = { ...previous };
  for (const target of removedTargets) delete hashes[target];
  for (const file of checkedFiles) {
    if (file.ownership === 'managed') hashes[file.target] = sha256File(join(repoRoot, file.source));
  }
  return hashes;
}

export function writeUiLock(repoRoot, registry, targetRoot, prevUiLock, fallbackMeta, checkedFiles, removedTargets) {
  const { commit, tag } = getRepoGitInfo(repoRoot, registry.version);
  const pathMap = prevUiLock?.pathMap || fallbackMeta?.pathMap;
  const verifyPaths = prevUiLock?.verifyPaths || fallbackMeta?.verifyPaths;
  const mode = prevUiLock?.mode || fallbackMeta?.mode;
  const uiItems = new Set(resolveItems(registry, ['ui-base']));
  const sha256 = updateHashes(
    repoRoot, prevUiLock?.sha256, checkedFiles.filter(f => uiItems.has(f.itemId)), removedTargets
  );

  const lock = {
    name: 'linggo-ui',
    version: registry.version,
    tag,
    commit,
    syncedAt: new Date().toISOString(),
    ...(mode ? { mode } : {}),
    ...(pathMap ? { pathMap } : {}),
    ...(verifyPaths ? { verifyPaths } : {}),
    sha256,
  };
  writeFileSync(join(targetRoot, UI_LOCK_FILENAME), JSON.stringify(lock, null, 2) + '\n', 'utf8');
  return lock;
}

export function writeLinggoLock(
  repoRoot,
  registry,
  targetRoot,
  { itemIds, checkedFiles, prevState = null, removedTargets }
) {
  const { commit, tag } = getRepoGitInfo(repoRoot, registry.version);
  const pathMap = prevState?.pathMap;
  const verifyPaths = prevState?.verifyPaths;
  const mode = prevState?.mode;
  const mergedSet = new Set([...(prevState?.items || []), ...itemIds]);
  const mergedItems = resolveItems(registry, Array.from(mergedSet));
  const sha256 = updateHashes(repoRoot, prevState?.sha256, checkedFiles, removedTargets);

  const lock = {
    name: registry.name || 'linggo',
    version: registry.version,
    tag,
    commit,
    syncedAt: new Date().toISOString(),
    items: mergedItems,
    ...(mode ? { mode } : {}),
    ...(pathMap ? { pathMap } : {}),
    ...(verifyPaths ? { verifyPaths } : {}),
    sha256,
  };
  writeFileSync(join(targetRoot, LOCK_FILENAME), JSON.stringify(lock, null, 2) + '\n', 'utf8');
  return lock;
}

export function inspectHostDependencies(registry, targetRoot, itemIds) {
  const pkgPath = join(targetRoot, 'package.json');
  const requiredSet = new Set();
  const optionalSet = new Set();
  const systemSet = new Set();

  for (const id of itemIds) {
    const item = registry.items[id];
    if (!item) continue;
    for (const dep of item.dependencies || []) requiredSet.add(dep);
    for (const dep of item.optionalDependencies || []) optionalSet.add(dep);
    for (const dep of item.systemDependencies || []) systemSet.add(dep);
  }

  const systemDependencies = Array.from(systemSet);
  if (!existsSync(pkgPath)) {
    return {
      hasPackageJson: false,
      missingRequired: [],
      missingOptional: [],
      systemDependencies,
    };
  }

  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  const installed = {
    ...(pkg.dependencies || {}),
    ...(pkg.devDependencies || {}),
    ...(pkg.peerDependencies || {}),
  };

  const missingRequired = Array.from(requiredSet).filter((name) => !installed[name]);
  const missingOptional = Array.from(optionalSet).filter((name) => !installed[name]);

  return {
    hasPackageJson: true,
    missingRequired,
    missingOptional,
    systemDependencies,
  };
}

export function collectItemDocs(registry, requestedIds = [], resolvedIds = []) {
  const seen = new Set();
  const docs = [];
  const candidates = requestedIds.length > 0 ? requestedIds : resolvedIds;
  for (const id of candidates) {
    if (seen.has(id)) continue;
    const item = registry.items[id];
    if (typeof item?.docs === 'string' && item.docs.trim()) {
      seen.add(id);
      docs.push({ id, docs: item.docs.trim() });
    }
  }
  if (docs.length === 0 && resolvedIds.length > 0) {
    for (const id of resolvedIds) {
      if (seen.has(id)) continue;
      const item = registry.items[id];
      if (typeof item?.docs === 'string' && item.docs.trim()) {
        seen.add(id);
        docs.push({ id, docs: item.docs.trim() });
      }
    }
  }
  return docs;
}

export function initHostConfig({
  targetDir,
  force = false,
  dryRun = false,
  profile = null,
  registry = null,
}) {
  if (!existsSync(targetDir) || !statSync(targetDir).isDirectory()) {
    throw new EngineError(`目标目录不存在：${targetDir}`, 1);
  }
  const targetRoot = realpathSync(targetDir);
  assertNoSymlink(targetRoot, 'linggo.config.json');

  let normalizedRegistry = null;
  if (typeof registry === 'string' && registry.trim()) {
    let parsedUrl;
    try {
      parsedUrl = new URL(registry.trim());
    } catch {
      throw new EngineError(`无效的 --registry URL：${registry}`, 1);
    }
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      throw new EngineError(`--registry 仅支持 http/https 协议，收到：${parsedUrl.protocol}`, 1);
    }
    normalizedRegistry = parsedUrl.toString().replace(/\/+$/, '');
  }

  const configAbs = join(targetRoot, 'linggo.config.json');
  const existed = existsSync(configAbs);
  if (existed && !force && !dryRun) {
    throw new EngineError(
      '目标目录已存在 linggo.config.json（如需重新探测覆盖请加 --force）',
      1
    );
  }

  const adapterCandidates = [
    'src/lib/linggo-adapter',
    'lib/linggo-adapter',
    'server/linggo-adapter',
    'src/linggo-adapter',
  ];
  const adapterDir =
    adapterCandidates.find((rel) => existsSync(join(targetRoot, rel))) ||
    'src/lib/linggo-adapter';

  const routeCandidates = [
    'src/app/api/linggo',
    'app/api/linggo',
    'src/pages/api/linggo',
    'src/server/routes',
    'src/routes/linggo',
    'src/routes',
  ];
  const detectedRoutes = routeCandidates.filter((rel) => {
    const abs = join(targetRoot, rel);
    if (!existsSync(abs) || !statSync(abs).isDirectory()) return false;
    if (rel.includes('linggo')) return true;
    return readdirSync(abs).some((name) => /linggo|chat|confirm|conversation|stream|usage|config/i.test(name));
  });
  const routeDirs = detectedRoutes.length > 0 ? detectedRoutes : ['src/app/api/linggo'];

  const migrationCandidates = [
    'prisma/migrations',
    'db/migrations',
    'server/prisma/migrations',
  ];
  const prismaMigrationsDir =
    migrationCandidates.find((rel) => existsSync(join(targetRoot, rel))) ||
    'prisma/migrations';

  const hasDrawerUi = existsSync(join(targetRoot, 'src/components/linggo/LingGoDrawer.tsx'));
  const hasServerOnly =
    existsSync(join(targetRoot, 'src/lib/linggo-server/index.ts')) && !hasDrawerUi;
  const mode =
    profile === 'standard' || profile === 'headless'
      ? profile
      : hasServerOnly
        ? 'headless'
        : 'standard';

  const config = {
    mode,
    ...(normalizedRegistry ? { registry: normalizedRegistry } : {}),
    adapterDir,
    routeDirs,
    prismaMigrationsDir,
  };

  if (!dryRun) {
    writeFileSync(configAbs, JSON.stringify(config, null, 2) + '\n', 'utf8');
  }

  return {
    dryRun,
    targetRoot,
    configPath: 'linggo.config.json',
    existed,
    written: !dryRun,
    config,
  };
}

export function formatDependencyNotes(depCheck) {
  const lines = [];
  if (depCheck.missingRequired.length > 0) {
    lines.push(`缺少必填 npm 依赖，请手动执行：npm install ${depCheck.missingRequired.join(' ')}`);
  }
  if (depCheck.missingOptional.length > 0) {
    lines.push(
      `可选 npm 依赖（按需安装）：npm install ${depCheck.missingOptional.join(' ')}`
    );
  }
  if (depCheck.systemDependencies.length > 0) {
    lines.push(`系统/外部依赖要求：${depCheck.systemDependencies.join(', ')}`);
  }
  return lines;
}

export function addItems({
  repoRoot,
  targetDir,
  itemIds,
  force = false,
  dryRun = false,
  noLock = false,
}) {
  const targetRoot = realpathSync(targetDir);
  const registry = loadRegistry(repoRoot);
  const requestedSet = new Set(itemIds);
  const resolvedIds = resolveItems(registry, itemIds);
  const prevState = readCombinedLockState(targetRoot);
  const { files, dirRoots } = expandItemsFiles(repoRoot, registry, resolvedIds, prevState);

  const prevItemsSet = new Set(resolveItems(registry, prevState?.items || []));

  // 互斥模板保护（如 core-starter 与 production-starter），即使传 --force 也不允许混装或跨模板覆盖
  const conflictPairs = [];
  for (const id of resolvedIds) {
    const item = registry.items[id];
    const conflictsWith = Array.isArray(item?.conflictsWith) ? item.conflictsWith : [];
    for (const conflictId of conflictsWith) {
      if (resolvedIds.includes(conflictId)) {
        conflictPairs.push(`${id} 与 ${conflictId} 不可同时安装`);
      } else if (prevItemsSet.has(conflictId)) {
        conflictPairs.push(`目标项目已安装 ${conflictId}，禁止直接安装互斥条目 ${id}（即使使用 --force 也不允许覆盖）`);
      }
    }
  }
  if (conflictPairs.length > 0) {
    throw new EngineError(
      `检测到互斥条目冲突：\n  - ${Array.from(new Set(conflictPairs)).join('\n  - ')}`,
      1
    );
  }
  const conflicts = [];
  const plannedWrites = [];

  for (const f of files) {
    assertNoSymlink(targetRoot, f.target);
    const dst = join(targetRoot, f.target);
    if (existsSync(dst)) {
      const isCleanInstalledTransitiveDep =
        !noLock &&
        !requestedSet.has(f.itemId) &&
        prevItemsSet.has(f.itemId) &&
        f.ownership === 'managed' &&
        sha256File(dst) === sha256File(join(repoRoot, f.source));
      if (isCleanInstalledTransitiveDep) {
        continue;
      }
      if (!force) {
        conflicts.push(f.target);
      } else {
        plannedWrites.push({ ...f, action: 'overwrite' });
      }
    } else {
      plannedWrites.push({ ...f, action: 'create' });
    }
  }

  if (conflicts.length > 0 && !force) {
    throw new EngineError(
      `目标文件已存在，禁止静默覆盖（加 --force 可先备份再覆盖）：\n  - ${conflicts.join('\n  - ')}`,
      1
    );
  }

  const depCheck = inspectHostDependencies(registry, targetRoot, resolvedIds);
  const docs = collectItemDocs(registry, itemIds, resolvedIds);
  if (dryRun) {
    return {
      dryRun: true,
      targetRoot,
      resolvedIds,
      plannedWrites,
      backupDir: null,
      lockWritten: false,
      depCheck,
      docs,
    };
  }

  let backupDir = null;
  const overwrites = plannedWrites.filter((w) => w.action === 'overwrite');
  if (overwrites.length > 0 && force) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    backupDir = join(targetRoot, '.linggo-backup', stamp);
    const backedUpDirs = new Set();
    for (const w of overwrites) {
      if (w.dirTargetRoot && dirRoots.has(w.dirTargetRoot)) {
        if (!backedUpDirs.has(w.dirTargetRoot)) {
          const existingDir = join(targetRoot, w.dirTargetRoot);
          if (existsSync(existingDir)) {
            const bkp = join(backupDir, w.dirTargetRoot);
            mkdirSync(dirname(bkp), { recursive: true });
            cpSync(existingDir, bkp, { recursive: true });
          }
          backedUpDirs.add(w.dirTargetRoot);
        }
      }
    }
    for (const w of overwrites) {
      if (w.dirTargetRoot && backedUpDirs.has(w.dirTargetRoot)) continue;
      const dst = join(targetRoot, w.target);
      if (existsSync(dst)) {
        const bkp = join(backupDir, w.target);
        mkdirSync(dirname(bkp), { recursive: true });
        cpSync(dst, bkp);
      }
    }
  }

  for (const w of plannedWrites) {
    const src = join(repoRoot, w.source);
    const dst = join(targetRoot, w.target);
    mkdirSync(dirname(dst), { recursive: true });
    cpSync(src, dst);
  }

  let lockWritten = false;
  let uiLockRefreshed = false;
  if (!noLock) {
    writeLinggoLock(repoRoot, registry, targetRoot, {
      itemIds: resolvedIds,
      checkedFiles: files,
      prevState,
    });
    lockWritten = true;
    if (
      existsSync(join(targetRoot, UI_LOCK_FILENAME)) &&
      (resolvedIds.includes('ui-base') || resolvedIds.includes('dot-wipe'))
    ) {
      writeUiLock(repoRoot, registry, targetRoot, prevState?.uiLock, prevState, files);
      uiLockRefreshed = true;
    }
  }

  return {
    dryRun: false,
    targetRoot,
    resolvedIds,
    plannedWrites,
    backupDir,
    lockWritten,
    uiLockRefreshed,
    depCheck,
    docs,
  };
}

export function syncItems({
  repoRoot,
  targetDir,
  itemIds = null,
  force = false,
  dryRun = false,
  noLock = false,
  backupRootName = '.linggo-backup',
  lockMode = 'auto',
}) {
  const targetRoot = realpathSync(targetDir);
  const registry = loadRegistry(repoRoot);
  const preferUiLock = lockMode === 'linggo-ui';
  const prevState = readCombinedLockState(targetRoot, { preferUiLock });

  let targetItemIds;
  if (itemIds && itemIds.length > 0) {
    if (!prevState && !force && lockMode !== 'linggo-ui') {
      throw new EngineError(
        '目标项目尚无锁文件（linggo.lock.json / linggo-ui.lock.json）。若要接管升级老项目，请同时传入 --items 与 --force。',
        1
      );
    }
    targetItemIds = resolveItems(registry, itemIds);
  } else {
    if (!prevState) {
      throw new EngineError(
        '缺少 linggo.lock.json（或 linggo-ui.lock.json），请先运行 add 或显式指定 --items <item...> --force',
        1
      );
    }
    targetItemIds = resolveItems(registry, prevState.items);
  }

  const { files: expandedFiles, dirRoots } = expandItemsFiles(
    repoRoot,
    registry,
    targetItemIds,
    prevState
  );

  // Build merged expected set for dirRoots across targetItemIds + any already-installed items
  const allExpectedItems = resolveItems(
    registry,
    Array.from(new Set([...(prevState?.items || []), ...targetItemIds]))
  );
  const { files: allExpectedFiles } = expandItemsFiles(
    repoRoot,
    registry,
    allExpectedItems,
    prevState
  );
  const expectedTargetSet = new Set(allExpectedFiles.map((f) => f.target));

  const managedFiles = expandedFiles.filter((f) => f.ownership === 'managed');
  const skippedOwned = expandedFiles.filter((f) => f.ownership === 'owned').map((f) => f.target);

  const dirtyFiles = [];
  const toUpdate = [];
  const orphanFiles = [];
  const touchedDirRoots = new Set();

  for (const f of managedFiles) {
    assertNoSymlink(targetRoot, f.target);
    const src = join(repoRoot, f.source);
    const dst = join(targetRoot, f.target);
    const srcHash = sha256File(src);

    if (!existsSync(dst)) {
      toUpdate.push({ ...f, reason: 'missing' });
      if (f.dirTargetRoot) touchedDirRoots.add(f.dirTargetRoot);
      continue;
    }

    const dstHash = sha256File(dst);
    if (dstHash === srcHash) continue;

    const lockedHash = prevState?.sha256?.[f.target] ?? prevState?.sha256?.[f.defaultTarget];
    if (!lockedHash || dstHash !== lockedHash) {
      dirtyFiles.push(f.target);
      toUpdate.push({ ...f, reason: 'dirty' });
    } else {
      toUpdate.push({ ...f, reason: 'clean-upgrade' });
    }
    if (f.dirTargetRoot) touchedDirRoots.add(f.dirTargetRoot);
  }

  for (const [dirTargetRoot, dirInfo] of dirRoots.entries()) {
    if (dirInfo.ownership !== 'managed') continue;
    const diskFiles = collectTargetDirFiles(targetRoot, dirTargetRoot);
    for (const rel of diskFiles) {
      if (!expectedTargetSet.has(rel)) {
        const trackedHash = prevState?.sha256?.[rel];
        const diskHash = sha256File(join(targetRoot, rel));
        if (trackedHash && diskHash !== trackedHash) {
          dirtyFiles.push(rel);
        }
        orphanFiles.push({ target: rel, dirTargetRoot, trackedHash, diskHash });
        touchedDirRoots.add(dirTargetRoot);
      }
    }
  }

  const depCheck = inspectHostDependencies(registry, targetRoot, targetItemIds);

  if (dirtyFiles.length > 0 && !force) {
    if (dryRun) {
      return {
        dryRun: true,
        blockedByDirty: true,
        exitCode: 2,
        targetRoot,
        targetItemIds,
        dirtyFiles,
        toUpdate,
        orphanFiles,
        skippedOwned,
        backupDir: null,
        depCheck,
      };
    }
    const err = new EngineError(
      `检测到目标项目对受控文件有本地修改，已拦停同步（防覆盖）：\n  - ${dirtyFiles.join('\n  - ')}`,
      2
    );
    err.dirtyFiles = dirtyFiles;
    throw err;
  }

  if (dryRun) {
    return {
      dryRun: true,
      blockedByDirty: false,
      exitCode: 0,
      targetRoot,
      targetItemIds,
      dirtyFiles,
      toUpdate,
      orphanFiles,
      skippedOwned,
      backupDir: null,
      depCheck,
    };
  }

  let backupDir = null;
  const needBackup = force && (toUpdate.length > 0 || orphanFiles.length > 0);
  if (needBackup) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    assertNoSymlink(targetRoot, backupRootName);
    mkdirSync(join(targetRoot, backupRootName), { recursive: true });
    backupDir = join(targetRoot, backupRootName, stamp);
    mkdirSync(backupDir);
    const backedUpDirs = new Set();

    for (const dirTargetRoot of touchedDirRoots) {
      const existingDir = join(targetRoot, dirTargetRoot);
      if (existsSync(existingDir)) {
        const bkp = join(backupDir, dirTargetRoot);
        mkdirSync(dirname(bkp), { recursive: true });
        cpSync(existingDir, bkp, { recursive: true });
        backedUpDirs.add(dirTargetRoot);
      }
    }

    for (const { target: rel } of toUpdate) {
      const parentDir = Array.from(backedUpDirs).find(
        (d) => rel === d || rel.startsWith(d + '/')
      );
      if (parentDir) continue;
      const dst = join(targetRoot, rel);
      if (existsSync(dst)) {
        const bkp = join(backupDir, rel);
        mkdirSync(dirname(bkp), { recursive: true });
        cpSync(dst, bkp);
      }
    }

    // 旧项目升级还会跨目录新增 ui-tokens 等文件，只有目录快照无法还原这些变化。
    if (noLock && itemIds?.length === 1 && itemIds[0] === 'core') {
      const changes = [
        ...toUpdate.map(({ target, source, reason }) => ({
          target,
          before: reason === 'missing' ? null : sha256File(join(backupDir, target)),
          after: sha256File(join(repoRoot, source)),
        })),
        ...orphanFiles.map(({ target, diskHash }) => ({ target, before: diskHash, after: null })),
      ];
      writeFileSync(join(backupDir, 'core-upgrade.json'), JSON.stringify({ changes }, null, 2) + '\n');
    }
  }

  const removedSet = new Set();
  for (const orph of orphanFiles) {
    const absOrph = join(targetRoot, orph.target);
    const dirAbs = join(targetRoot, orph.dirTargetRoot);
    const isCleanTracked = Boolean(orph.trackedHash && orph.diskHash === orph.trackedHash);
    if (force || isCleanTracked) {
      rmSync(absOrph, { force: true });
      pruneEmptyDirs(dirname(absOrph), dirAbs);
      removedSet.add(orph.target);
    }
  }

  for (const item of toUpdate) {
    const src = join(repoRoot, item.source);
    const dst = join(targetRoot, item.target);
    mkdirSync(dirname(dst), { recursive: true });
    cpSync(src, dst);
  }

  let lockWritten = false;
  let uiLockRefreshed = false;
  if (!noLock) {
    if (lockMode === 'linggo-ui') {
      writeUiLock(repoRoot, registry, targetRoot, prevState?.uiLock, prevState, managedFiles, removedSet);
      uiLockRefreshed = true;
      if (existsSync(join(targetRoot, LOCK_FILENAME))) {
        writeLinggoLock(repoRoot, registry, targetRoot, {
          itemIds: targetItemIds,
          checkedFiles: managedFiles,
          prevState: readCombinedLockState(targetRoot, { preferUiLock: false }),
          removedTargets: removedSet,
        });
        lockWritten = true;
      }
    } else {
      writeLinggoLock(repoRoot, registry, targetRoot, {
        itemIds: targetItemIds,
        checkedFiles: managedFiles,
        prevState,
        removedTargets: removedSet,
      });
      lockWritten = true;
      if (
        existsSync(join(targetRoot, UI_LOCK_FILENAME)) &&
        (targetItemIds.includes('dot-wipe') ||
          [...removedSet].some(target => prevState?.uiLock?.sha256?.[target]))
      ) {
        writeUiLock(repoRoot, registry, targetRoot, prevState?.uiLock, prevState, managedFiles, removedSet);
        uiLockRefreshed = true;
      }
    }
  }

  return {
    dryRun: false,
    blockedByDirty: false,
    exitCode: 0,
    targetRoot,
    targetItemIds,
    dirtyFiles,
    toUpdate,
    orphanFiles: orphanFiles.filter((o) => removedSet.has(o.target)),
    skippedOwned,
    backupDir,
    lockWritten,
    uiLockRefreshed,
    depCheck,
  };
}

export function rollbackCore({ repoRoot, targetDir, stamp }) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/.test(stamp)) {
    throw new EngineError('请指定 .linggo-backup 下的备份时间戳目录名');
  }
  const root = realpathSync(targetDir);
  const manifest = assertNoSymlink(root, '.linggo-backup/' + stamp + '/core-upgrade.json');
  const backup = dirname(join(root, manifest));
  const record = readJsonIfExists(join(root, manifest));
  if (!Array.isArray(record?.changes) || !record.changes.length) {
    throw new EngineError('未找到有效的核心升级清单，无法自动回退旧格式备份');
  }
  const registry = loadRegistry(repoRoot);
  const { files, dirRoots } = expandItemsFiles(
    repoRoot, registry, resolveItems(registry, ['core']), readCombinedLockState(root)
  );
  const managed = new Set(files.filter(f => f.ownership === 'managed').map(f => f.target));
  const seen = new Set();
  const plan = [];
  // 先校验整份清单和备份。已还原的文件跳过，允许中断后重试。
  for (const { target, before, after } of record.changes) {
    const rel = assertNoSymlink(root, target);
    const canRestoreOrphan = after === null && before !== null &&
      [...dirRoots.keys()].some(dir => rel.startsWith(dir + '/'));
    if (seen.has(rel) || (!managed.has(rel) && !canRestoreOrphan)) {
      throw new EngineError('回退清单包含重复或非核心路径：' + rel);
    }
    seen.add(rel);
    const dst = join(root, rel);
    const src = join(backup, assertNoSymlink(backup, rel));
    if (before !== null && (!existsSync(src) || sha256File(src) !== before)) {
      throw new EngineError('备份缺失或内容已变化：' + rel);
    }
    const current = existsSync(dst) ? sha256File(dst) : null;
    if (current === before) continue;
    if (current !== after) throw new EngineError('升级后文件已变化，已停止回退：' + rel, 2);
    plan.push({ src, dst, created: before === null });
  }
  for (const { src, dst, created } of plan) {
    if (created) {
      rmSync(dst);
    } else {
      mkdirSync(dirname(dst), { recursive: true });
      cpSync(src, dst);
    }
  }
  return plan.length;
}

export function diffItems({ repoRoot, targetDir, itemIds = null }) {
  const targetRoot = realpathSync(targetDir);
  const registry = loadRegistry(repoRoot);
  const prevState = readCombinedLockState(targetRoot);

  let targetItemIds;
  if (itemIds && itemIds.length > 0) {
    targetItemIds = resolveItems(registry, itemIds);
  } else if (prevState) {
    targetItemIds = resolveItems(registry, prevState.items);
  } else {
    throw new EngineError('缺少锁文件，请先运行 add 或传入 --items <item...>', 1);
  }

  const { files, dirRoots } = expandItemsFiles(repoRoot, registry, targetItemIds, prevState);
  const managedFiles = files.filter((f) => f.ownership === 'managed');
  const skippedOwned = files.filter((f) => f.ownership === 'owned').map((f) => f.target);
  const expectedTargetSet = new Set(files.map((f) => f.target));

  const missing = [];
  const modified = [];
  const dirty = [];
  const cleanUpgrade = [];
  const orphans = [];

  for (const f of managedFiles) {
    const srcHash = sha256File(join(repoRoot, f.source));
    const dst = join(targetRoot, f.target);
    if (!existsSync(dst)) {
      missing.push(f.target);
      continue;
    }
    const dstHash = sha256File(dst);
    if (dstHash !== srcHash) {
      modified.push(f.target);
      const lockedHash = prevState?.sha256?.[f.target] ?? prevState?.sha256?.[f.defaultTarget];
      if (!lockedHash || dstHash !== lockedHash) {
        dirty.push(f.target);
      } else {
        cleanUpgrade.push(f.target);
      }
    }
  }

  for (const [dirTargetRoot, dirInfo] of dirRoots.entries()) {
    if (dirInfo.ownership !== 'managed') continue;
    for (const rel of collectTargetDirFiles(targetRoot, dirTargetRoot)) {
      if (!expectedTargetSet.has(rel)) {
        orphans.push(rel);
      }
    }
  }

  return {
    targetRoot,
    targetItemIds,
    missing,
    modified,
    dirty,
    cleanUpgrade,
    orphans,
    skippedOwned,
  };
}

export function pushBackItems({
  repoRoot,
  targetDir,
  itemIds = null,
  apply = false,
  preferUiLock = false,
  scopeDirRel = null,
  deleteRemovedInKit = false,
}) {
  const targetRoot = realpathSync(targetDir);
  const registry = loadRegistry(repoRoot);
  const prevState = readCombinedLockState(targetRoot, { preferUiLock });

  let targetItemIds;
  if (itemIds && itemIds.length > 0) {
    for (const id of itemIds) {
      if (!registry.items[id]) throw new EngineError(`未知的 Registry Item：${id}`);
    }
    targetItemIds = itemIds;
  } else if (prevState) {
    targetItemIds = prevState.items;
  } else {
    throw new EngineError('缺少锁文件，请传入 --items <item...>', 1);
  }

  const selectedSet = new Set(targetItemIds);
  const otherIds = Object.keys(registry.items).filter((id) => !selectedSet.has(id));
  const otherExpanded = expandItemsFiles(repoRoot, registry, otherIds, prevState, { allowTargetCollisions: true });
  const claimedByOthers = new Map();
  for (const f of otherExpanded.files) {
    claimedByOthers.set(f.target, f);
  }

  const { files: selectedFiles, dirRoots } = expandItemsFiles(
    repoRoot,
    registry,
    targetItemIds,
    prevState
  );
  const managedFiles = selectedFiles.filter((f) => {
    if (f.ownership !== 'managed') return false;
    if (scopeDirRel) {
      return f.target === scopeDirRel || f.target.startsWith(scopeDirRel + '/');
    }
    return true;
  });

  const modified = [];
  const added = [];
  const removed = [];
  const missingInHost = [];
  const skippedForeign = [];
  const expectedInDir = new Set(managedFiles.map((f) => f.target));

  for (const f of managedFiles) {
    const hostFile = join(targetRoot, f.target);
    const kitFile = join(repoRoot, f.source);
    if (!existsSync(hostFile)) {
      missingInHost.push(f);
      if (deleteRemovedInKit && f.kind === 'dir') {
        removed.push(f);
      }
      continue;
    }
    const hostHash = sha256File(hostFile);
    const kitHash = existsSync(kitFile) ? sha256File(kitFile) : null;
    if (hostHash !== kitHash) {
      modified.push(f);
    }
  }

  for (const [dirTargetRoot, dirInfo] of dirRoots.entries()) {
    if (dirInfo.ownership !== 'managed') continue;
    if (scopeDirRel && dirTargetRoot !== scopeDirRel) continue;
    const hostDirFiles = collectTargetDirFiles(targetRoot, dirTargetRoot);
    for (const rel of hostDirFiles) {
      if (expectedInDir.has(rel)) continue;
      const foreign = claimedByOthers.get(rel);
      if (foreign) {
        const hostHash = sha256File(join(targetRoot, rel));
        const foreignKitFile = join(repoRoot, foreign.source);
        const foreignKitHash = existsSync(foreignKitFile) ? sha256File(foreignKitFile) : null;
        skippedForeign.push({
          target: rel,
          ownerItemId: foreign.itemId,
          source: foreign.source,
          changed: hostHash !== foreignKitHash,
        });
        continue;
      }
      const subRel = rel.slice(dirTargetRoot.length + 1);
      added.push({
        itemId: dirInfo.itemId,
        target: rel,
        source: posix.join(dirInfo.sourceDir, subRel),
        kind: 'dir',
        ownership: 'managed',
      });
    }
  }

  if (apply) {
    for (const item of [...added, ...modified]) {
      const hostFile = join(targetRoot, item.target);
      const kitFile = join(repoRoot, item.source);
      mkdirSync(dirname(kitFile), { recursive: true });
      cpSync(hostFile, kitFile);
    }
    if (deleteRemovedInKit) {
      for (const item of removed) {
        rmSync(join(repoRoot, item.source), { force: true });
      }
    }
  }

  return {
    targetRoot,
    targetItemIds,
    modified,
    added,
    removed,
    missingInHost,
    skippedForeign,
    applied: apply,
  };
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
        found.push(toPosix(full.slice(baseDir.length + 1)));
      }
    }
  }
  walk(appDir);
  return found.sort();
}

function buildRegistryUpstreamResolver(repoRoot, registry, state) {
  const allIds = Object.keys(registry.items);
  const { files } = expandItemsFiles(repoRoot, registry, allIds, state, { allowTargetCollisions: true });
  const managedFiles = files.filter((f) => f.ownership === 'managed');

  const byTarget = new Map();
  const byDefaultTarget = new Map();
  const byBasename = new Map();

  for (const f of managedFiles) {
    byTarget.set(f.target, f);
    byDefaultTarget.set(f.defaultTarget, f);
    const base = posix.basename(f.source);
    if (!byBasename.has(base)) byBasename.set(base, []);
    byBasename.get(base).push(f);
  }

  return function findUpstreamForCustomTarget(relTarget) {
    const norm = toPosix(relTarget);
    if (byTarget.has(norm)) return byTarget.get(norm).source;
    if (byDefaultTarget.has(norm)) return byDefaultTarget.get(norm).source;

    const baseName = posix.basename(norm);
    const legacyComponentCandidate = join(repoRoot, 'src/components/linggo', baseName);
    if (existsSync(legacyComponentCandidate)) {
      return posix.join('src/components/linggo', baseName);
    }

    const candidates = byBasename.get(baseName) || [];
    if (candidates.length === 1) {
      return candidates[0].source;
    }
    if (candidates.length > 1) {
      let best = null;
      let bestScore = 0;
      const normParts = norm.split('/').reverse();
      for (const cand of candidates) {
        const candParts = cand.target.split('/').reverse();
        let score = 0;
        while (
          score < normParts.length &&
          score < candParts.length &&
          normParts[score] === candParts[score]
        ) {
          score += 1;
        }
        if (score > bestScore) {
          bestScore = score;
          best = cand;
        }
      }
      if (best && bestScore >= 2) return best.source;
    }
    return null;
  };
}

export function verifyTarget({ repoRoot, targetDir, itemIds = null, preferUiLock = false, profile = null }) {
  const targetRoot = realpathSync(targetDir);
  const registry = loadRegistry(repoRoot);
  const state = readCombinedLockState(targetRoot, { preferUiLock });
  const errors = [];
  const warnings = [];

  if (!state) {
    errors.push('缺少 linggo.lock.json / linggo-ui.lock.json（请先运行 add / init / sync）');
  }

  const lock = state?.raw || null;
  const isCustomMode = Boolean(
    lock?.mode && lock.mode !== 'nextjs-ui-shell' && lock?.sha256 && typeof lock.sha256 === 'object'
  );

  let customCheckedCount = 0;
  let verifiedItems = [];

  if (isCustomMode) {
    const resolveUpstream = buildRegistryUpstreamResolver(repoRoot, registry, state);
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
      const upstreamRel = resolveUpstream(relTarget);
      if (upstreamRel && existsSync(join(repoRoot, upstreamRel))) {
        const kitHash = sha256File(join(repoRoot, upstreamRel));
        if (actualHash !== kitHash) {
          warnings.push(`与当前 linggo 上游版本不一致：${relTarget}（上游：${upstreamRel}）`);
        }
      }
    }
  } else if (state) {
    verifiedItems = itemIds && itemIds.length > 0
      ? resolveItems(registry, itemIds)
      : resolveItems(registry, state.items);

    const { files } = expandItemsFiles(repoRoot, registry, verifiedItems, state);
    const managedFiles = files.filter((f) => f.ownership === 'managed');

    for (const f of managedFiles) {
      const dst = join(targetRoot, f.target);
      if (!existsSync(dst)) {
        errors.push(`缺少受控文件：${f.target}`);
        continue;
      }
      const actualHash = sha256File(dst);
      const kitHash = sha256File(join(repoRoot, f.source));
      const lockedHash = state?.sha256?.[f.target] ?? state?.sha256?.[f.defaultTarget];
      if (lockedHash && actualHash !== lockedHash) {
        warnings.push(`本地已偏离 lockfile 哈希：${f.target}（若为通用优化请 push-back）`);
      }
      if (actualHash !== kitHash) {
        warnings.push(`与当前 linggo 上游版本不一致：${f.target}`);
      }
    }

    if (verifiedItems.includes('ui-base')) {
      const verifyRules = registry.items['ui-base']?.verifyRules || {};
      const globalsCssList = toStringArray(state?.verifyPaths?.globalsCss, ['src/app/globals.css']);
      const existingGlobals = globalsCssList.filter((rel) => existsSync(join(targetRoot, rel)));
      if (existingGlobals.length === 0) {
        errors.push(`缺少全局样式入口（已检查：${globalsCssList.join(', ')}）`);
      } else {
        for (const rel of existingGlobals) {
          const css = readFileSync(join(targetRoot, rel), 'utf8');
          for (const imp of verifyRules.globalsCssImports || []) {
            if (!css.includes(imp)) errors.push(`${rel} 未引入 ${imp}`);
          }
        }
      }

      let layoutCandidates = toStringArray(state?.verifyPaths?.layout, ['src/app/layout.tsx']);
      let existingLayouts = layoutCandidates.filter((rel) => existsSync(join(targetRoot, rel)));
      if (existingLayouts.length === 0 && !state?.verifyPaths?.layout) {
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
        for (const token of verifyRules.layoutContains || []) {
          if (!combinedLayout.includes(token)) {
            errors.push(`布局入口（${existingLayouts.join(', ')}）缺少 ${token}`);
          }
        }
      }
    }
  }

  const verifyRulesDrawer =
    verifiedItems.includes('ui-base') &&
    Boolean(registry.items['ui-base']?.verifyRules?.requireRealLingGoDrawer);

  const requireDrawer =
    typeof state?.verifyPaths?.requireRealLingGoDrawer === 'boolean'
      ? state.verifyPaths.requireRealLingGoDrawer
      : isCustomMode
        ? false
        : verifyRulesDrawer;

  if (requireDrawer) {
    const scanDirs = toStringArray(state?.verifyPaths?.drawerScanDirs, ['src']);
    let foundDrawerMount = false;
    function walk(dir) {
      if (!existsSync(dir) || foundDrawerMount) return;
      for (const name of readdirSync(dir)) {
        if (name === 'linggo' || name === 'node_modules' || name === '.next' || name === 'dist') {
          continue;
        }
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

  const adapterStores = toStringArray(state?.verifyPaths?.adapterStore, [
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

  if (profile === 'production') {
    const linggoConfig = readJsonIfExists(join(targetRoot, 'linggo.config.json'));

    if (
      !verifiedItems.includes('server') &&
      !existsSync(join(targetRoot, 'src/lib/linggo-server/index.ts'))
    ) {
      errors.push('生产态校验失败：缺少受控服务端核心 server（src/lib/linggo-server）');
    }
    if (verifiedItems.includes('core-starter') || (state?.items || []).includes('core-starter')) {
      errors.push('生产态校验失败：检测到开发/单用户模板 core-starter，生产环境必须使用 production-starter');
    }

    // 允许重宿主自定义路由与适配器目录（通过 linggo.config.json 或默认值），不再硬编码检查 9 个固定 route.ts 文件名
    const adapterDirs = toStringArray(linggoConfig?.adapterDir, ['src/lib/linggo-adapter']);
    const routeDirs = toStringArray(linggoConfig?.routeDirs, ['src/app/api/linggo']);
    const scanDirsProd = Array.from(new Set([...adapterDirs, ...routeDirs]));

    // 静态安全扫描：检查 adapter 与 api 路由中是否存在未受保护的测试后门
    function scanProdSecurity(dir) {
      if (!existsSync(dir)) return;
      for (const name of readdirSync(dir)) {
        if (name === 'node_modules' || name === '.next') continue;
        const full = join(dir, name);
        const st = statSync(full);
        if (st.isDirectory()) {
          scanProdSecurity(full);
        } else if (st.isFile() && /\.(ts|tsx|js|mjs)$/.test(name)) {
          const text = readFileSync(full, 'utf8');
          const rel = toPosix(full.slice(targetRoot.length + 1));
          if (text.includes('allowUnauthenticated')) {
            errors.push(`生产态安全校验失败：${rel} 禁止出现 allowUnauthenticated`);
          }
          if (text.includes('LINGGO_ENABLE_TEST_AUTH') && !text.includes("NODE_ENV === 'production'")) {
            errors.push(`生产态安全校验失败：${rel} 中的测试鉴权开关未对 NODE_ENV === 'production' 硬熔断`);
          }
        }
      }
    }
    for (const relDir of scanDirsProd) {
      scanProdSecurity(join(targetRoot, relDir));
    }

    const migrationDirs = toStringArray(linggoConfig?.prismaMigrationsDir, ['prisma/migrations']);
    const discoveredSqls = [];
    function collectSqlFiles(dir) {
      if (!existsSync(dir)) return;
      for (const name of readdirSync(dir)) {
        if (name === 'node_modules') continue;
        const full = join(dir, name);
        const st = statSync(full);
        if (st.isDirectory()) {
          collectSqlFiles(full);
        } else if (st.isFile() && name.endsWith('.sql')) {
          discoveredSqls.push(full);
        }
      }
    }
    for (const relMigDir of migrationDirs) {
      collectSqlFiles(join(targetRoot, relMigDir));
    }
    if (discoveredSqls.length > 0) {
      const combinedSql = discoveredSqls.map((f) => readFileSync(f, 'utf8')).join('\n');
      if (!combinedSql.includes('utf8mb4_bin') || !combinedSql.includes('activeBizOpKey')) {
        errors.push(
          `生产态校验失败：MySQL 迁移脚本（${migrationDirs.join(', ')}）缺少 utf8mb4_bin 或 activeBizOpKey 业务防重定义`
        );
      }
    }
  }

  return {
    ok: errors.length === 0,
    targetRoot,
    profile: profile || 'default',
    errors,
    warnings,
    isCustomMode,
    mode: lock?.mode,
    customCheckedCount,
    verifiedItems,
  };
}
