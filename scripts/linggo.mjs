import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildRegistryDist } from './build-registry-dist.mjs';
import {
  EngineError,
  addItems,
  diffItems,
  formatDependencyNotes,
  initHostConfig,
  loadRegistry,
  pushBackItems,
  syncItems,
  verifyTarget,
} from './lib/registry-engine.mjs';
import {
  readTargetInstalledItemIds,
  readTargetRegistryUrl,
  resolveRegistrySource,
} from './lib/remote-registry.mjs';

const localRepoRoot = fileURLToPath(new URL('../', import.meta.url));

function printUsage() {
  console.error(
    [
      '用法：node scripts/linggo.mjs <command> [options]',
      '  list [--json] [--registry <url>]',
      '  init --target <dir> [--profile standard|headless] [--registry <url>] [--force] [--dry-run]',
      '  add <item...> --target <dir> [--registry <url>] [--force] [--dry-run] [--no-lock]',
      '  sync --target <dir> [--items <item...>] [--registry <url>] [--force] [--dry-run] [--no-lock]',
      '  diff --target <dir> [--items <item...>] [--registry <url>]',
      '  push-back --target <dir> [--items <item...>] [--apply]',
      '  verify --target <dir> [--items <item...>] [--profile production] [--registry <url>]',
      '  build-registry [--out <dir>] [--base-url <url>]',
    ].join('\n')
  );
}

function parseCliArgs(argv) {
  const [command, ...rest] = argv;
  const flags = {
    json: false,
    force: false,
    dryRun: false,
    noLock: false,
    apply: false,
    target: null,
    profile: null,
    registry: null,
    out: null,
    baseUrl: null,
    items: [],
    positionals: [],
  };

  let mode = null;
  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i];
    if (arg === '--json') {
      flags.json = true;
      mode = null;
    } else if (arg === '--force') {
      flags.force = true;
      mode = null;
    } else if (arg === '--dry-run') {
      flags.dryRun = true;
      mode = null;
    } else if (arg === '--no-lock') {
      flags.noLock = true;
      mode = null;
    } else if (arg === '--apply') {
      flags.apply = true;
      mode = null;
    } else if (arg === '--target' || arg === '-t') {
      flags.target = rest[i + 1] || null;
      i += 1;
      mode = null;
    } else if (arg.startsWith('--target=')) {
      flags.target = arg.slice('--target='.length) || null;
      mode = null;
    } else if (arg === '--profile') {
      flags.profile = rest[i + 1] || null;
      i += 1;
      mode = null;
    } else if (arg.startsWith('--profile=')) {
      flags.profile = arg.slice('--profile='.length) || null;
      mode = null;
    } else if (arg === '--registry' || arg === '-r') {
      flags.registry = rest[i + 1] || null;
      i += 1;
      mode = null;
    } else if (arg.startsWith('--registry=')) {
      flags.registry = arg.slice('--registry='.length) || null;
      mode = null;
    } else if (arg === '--out' || arg === '-o') {
      flags.out = rest[i + 1] || null;
      i += 1;
      mode = null;
    } else if (arg.startsWith('--out=')) {
      flags.out = arg.slice('--out='.length) || null;
      mode = null;
    } else if (arg === '--base-url') {
      flags.baseUrl = rest[i + 1] || null;
      i += 1;
      mode = null;
    } else if (arg.startsWith('--base-url=')) {
      flags.baseUrl = arg.slice('--base-url='.length) || null;
      mode = null;
    } else if (arg === '--items') {
      mode = 'items';
    } else if (arg.startsWith('--items=')) {
      const raw = arg.slice('--items='.length);
      flags.items.push(
        ...raw
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      );
      mode = null;
    } else if (arg.startsWith('-')) {
      throw new EngineError(`未知参数：${arg}`, 1);
    } else if (mode === 'items') {
      flags.items.push(
        ...arg
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      );
    } else {
      flags.positionals.push(arg);
    }
  }

  return { command, flags };
}

function getEffectiveRegistryUrl(flags) {
  const fromFlag = typeof flags.registry === 'string' && flags.registry.trim() ? flags.registry.trim() : null;
  if (fromFlag) return fromFlag;
  const fromEnv =
    typeof process.env.LINGGO_REGISTRY === 'string' && process.env.LINGGO_REGISTRY.trim()
      ? process.env.LINGGO_REGISTRY.trim()
      : null;
  if (fromEnv) return fromEnv;
  if (flags.target) {
    return readTargetRegistryUrl(flags.target);
  }
  return null;
}

async function resolveActiveRepoRoot({
  registryUrl,
  requestedItems = null,
  metadataOnly = false,
}) {
  if (!registryUrl) {
    return { repoRoot: localRepoRoot, cleanup: () => {}, remote: false };
  }
  const remote = await resolveRegistrySource({
    registryUrl,
    requestedItems,
    metadataOnly,
  });
  return { repoRoot: remote.repoRoot, cleanup: remote.cleanup, remote: true };
}

async function main() {
  let cleanup = () => {};
  try {
    const { command, flags } = parseCliArgs(process.argv.slice(2));
    if (!command || command === '--help' || command === '-h') {
      printUsage();
      process.exit(command ? 0 : 1);
    }

    if (command === 'build-registry') {
      const res = buildRegistryDist({
        repoRoot: localRepoRoot,
        outDir: flags.out || join(localRepoRoot, 'dist/registry'),
        baseUrl: flags.baseUrl,
      });
      console.log(
        `✓ 已构建静态 Registry v${res.version} 至 ${res.outDir}（共 ${res.itemCount} 个模块，${res.filesWritten} 个静态文件）`
      );
      process.exit(0);
    }

    const remoteRegistryUrl = getEffectiveRegistryUrl(flags);

    if (command === 'list') {
      const source = await resolveActiveRepoRoot({
        registryUrl: remoteRegistryUrl,
        metadataOnly: true,
      });
      cleanup = source.cleanup;
      const registry = loadRegistry(source.repoRoot);
      if (flags.json) {
        console.log(JSON.stringify(registry, null, 2));
        return;
      }
      console.log(`LingGo Registry v${registry.version}（共 ${Object.keys(registry.items).length} 项）：`);
      for (const [id, item] of Object.entries(registry.items)) {
        const deps = item.registryDependencies?.length
          ? ` [deps: ${item.registryDependencies.join(', ')}]`
          : '';
        console.log(
          `  - ${id} (${item.type}, ${item.ownership || 'managed'})${deps}: ${item.description || ''}`
        );
      }
      return;
    }

    if (!flags.target) {
      printUsage();
      throw new EngineError('缺少必填参数 --target <dir>', 1);
    }

    if (command === 'init') {
      const res = initHostConfig({
        targetDir: flags.target,
        force: flags.force,
        dryRun: flags.dryRun,
        profile: flags.profile,
        registry: flags.registry || process.env.LINGGO_REGISTRY || null,
      });
      if (res.dryRun) {
        console.log(`[dry-run] 将生成 ${res.targetRoot}/${res.configPath}：`);
        console.log(JSON.stringify(res.config, null, 2));
      } else {
        console.log(`✓ 已生成 ${res.targetRoot}/${res.configPath}（mode=${res.config.mode}）：`);
        console.log(JSON.stringify(res.config, null, 2));
        console.log('\n下一步指引：');
        if (res.config.mode === 'headless') {
          console.log(`  1) 安装纯无头底座：node scripts/linggo.mjs add server --target ${res.targetRoot}`);
        } else {
          console.log(`  1) 安装标准生产模板：node scripts/linggo.mjs add production-starter --target ${res.targetRoot}`);
        }
        console.log(`  2) 上线前校验：node scripts/linggo.mjs verify --target ${res.targetRoot} --profile production`);
      }
      return;
    }

    if (command === 'add') {
      const requested = flags.positionals.length > 0 ? flags.positionals : flags.items;
      if (requested.length === 0) {
        printUsage();
        throw new EngineError('add 命令至少需要指定一个 Item（如：add ui-controls --target <dir>）', 1);
      }
      const source = await resolveActiveRepoRoot({
        registryUrl: remoteRegistryUrl,
        requestedItems: requested,
      });
      cleanup = source.cleanup;
      const res = addItems({
        repoRoot: source.repoRoot,
        targetDir: flags.target,
        itemIds: requested,
        force: flags.force,
        dryRun: flags.dryRun,
        noLock: flags.noLock,
      });
      if (res.dryRun) {
        console.log(
          `[dry-run] 计划安装 [${res.resolvedIds.join(' -> ')}] 至 ${res.targetRoot}（共 ${res.plannedWrites.length} 个文件变更）`
        );
        for (const w of res.plannedWrites) {
          console.log(`  ${w.action === 'overwrite' ? '~' : '+'} ${w.target} (${w.ownership})`);
        }
      } else {
        console.log(
          `✓ 已安装 [${res.resolvedIds.join(' -> ')}] 至 ${res.targetRoot}（写入 ${res.plannedWrites.length} 个文件` +
            (res.backupDir ? `，旧版已备份至 ${res.backupDir}` : '') +
            (res.lockWritten ? '，已更新 linggo.lock.json' : '，--no-lock 未写入锁文件') +
            (res.uiLockRefreshed ? '，已联动刷新 linggo-ui.lock.json' : '') +
            '）'
        );
      }
      for (const line of formatDependencyNotes(res.depCheck)) {
        console.log(`ℹ ${line}`);
      }
      if (!res.dryRun && Array.isArray(res.docs) && res.docs.length > 0) {
        console.log('\n下一步指引：');
        for (const entry of res.docs) {
          console.log(`  [${entry.id}] ${entry.docs}`);
        }
      }
      return;
    }

    if (command === 'sync') {
      const requestedItems = flags.items.length > 0 ? flags.items : flags.positionals;
      const remoteFetchItems =
        requestedItems.length > 0 ? requestedItems : readTargetInstalledItemIds(flags.target);
      const source = await resolveActiveRepoRoot({
        registryUrl: remoteRegistryUrl,
        requestedItems: remoteFetchItems,
      });
      cleanup = source.cleanup;
      const res = syncItems({
        repoRoot: source.repoRoot,
        targetDir: flags.target,
        itemIds: requestedItems.length > 0 ? requestedItems : null,
        force: flags.force,
        dryRun: flags.dryRun,
        noLock: flags.noLock,
      });

      if (res.dryRun) {
        console.log(
          `[dry-run] 同步检查 [${res.targetItemIds.join(', ')}] @ ${res.targetRoot}` +
            (res.blockedByDirty ? '（发现本地修改，实际运行将拦停）' : '')
        );
        if (res.dirtyFiles.length > 0) {
          console.log('  ! 本地修改:', res.dirtyFiles.join(', '));
        }
        for (const u of res.toUpdate) {
          console.log(`  ~ ${u.target} (${u.reason})`);
        }
        for (const o of res.orphanFiles) {
          console.log(`  - ${o.target} (orphan)`);
        }
      } else if (res.toUpdate.length === 0 && res.orphanFiles.length === 0) {
        console.log(
          `✓ ${res.targetRoot} 的受控项 [${res.targetItemIds.join(', ')}] 已是最新` +
            (res.lockWritten ? '（已刷新 linggo.lock.json）' : '')
        );
      } else {
        console.log(
          `✓ 已同步 [${res.targetItemIds.join(', ')}] 至 ${res.targetRoot}（更新 ${res.toUpdate.length} 个文件，清理 ${res.orphanFiles.length} 个废弃文件` +
            (res.backupDir ? `，旧版已备份至 ${res.backupDir}` : '') +
            (res.uiLockRefreshed ? '，已联动刷新 linggo-ui.lock.json' : '') +
            '）'
        );
      }
      for (const line of formatDependencyNotes(res.depCheck)) {
        console.log(`ℹ ${line}`);
      }
      process.exitCode = res.exitCode || 0;
      return;
    }

    if (command === 'diff') {
      const requestedItems = flags.items.length > 0 ? flags.items : flags.positionals;
      const remoteFetchItems =
        requestedItems.length > 0 ? requestedItems : readTargetInstalledItemIds(flags.target);
      const source = await resolveActiveRepoRoot({
        registryUrl: remoteRegistryUrl,
        requestedItems: remoteFetchItems,
      });
      cleanup = source.cleanup;
      const res = diffItems({
        repoRoot: source.repoRoot,
        targetDir: flags.target,
        itemIds: requestedItems.length > 0 ? requestedItems : null,
      });
      const total = res.missing.length + res.modified.length + res.orphans.length;
      if (total === 0) {
        console.log(`✓ 无差异：${res.targetRoot} [${res.targetItemIds.join(', ')}] 与上游完全一致。`);
        return;
      }
      console.log(`差异对比 [${res.targetItemIds.join(', ')}] @ ${res.targetRoot}：`);
      if (res.missing.length) console.log('  - 宿主缺失:', res.missing.join(', '));
      if (res.dirty.length) console.log('  ! 本地修改:', res.dirty.join(', '));
      if (res.cleanUpgrade.length) console.log('  ~ 上游有更新:', res.cleanUpgrade.join(', '));
      if (res.orphans.length) console.log('  ? 目录多余/废弃文件:', res.orphans.join(', '));
      return;
    }

    if (command === 'push-back') {
      if (flags.registry || process.env.LINGGO_REGISTRY) {
        throw new EngineError('push-back 需要本地 LingGo Git 仓库，不支持远程 --registry URL', 1);
      }
      const requestedItems = flags.items.length > 0 ? flags.items : flags.positionals;
      const res = pushBackItems({
        repoRoot: localRepoRoot,
        targetDir: flags.target,
        itemIds: requestedItems.length > 0 ? requestedItems : null,
        apply: flags.apply,
      });

      for (const skipped of res.skippedForeign) {
        if (skipped.changed) {
          console.log(
            `ℹ 跳过归属 ${skipped.ownerItemId} 的受控文件：${skipped.target}（唯一源：${skipped.source}；如需回流请加 --items ${skipped.ownerItemId}）`
          );
        }
      }

      const totalChanges = res.added.length + res.modified.length;
      if (totalChanges === 0) {
        console.log(`✓ 无差异：${res.targetRoot} 的受控文件与仓库源码完全一致。`);
        return;
      }

      console.log(`检测到 ${totalChanges} 个可回流至 LingGo 仓库的变更：`);
      for (const f of res.added) {
        console.log(`  + ${f.target}  ->  ${f.source}`);
      }
      for (const f of res.modified) {
        console.log(`  ~ ${f.target}  ->  ${f.source}`);
      }
      if (!flags.apply) {
        console.log('\n（当前为预览模式，未写入任何文件；核对后加 --apply 执行回流）');
      } else {
        console.log(`\n✓ 已回流 ${totalChanges} 个文件至仓库唯一源。`);
      }
      return;
    }

    if (command === 'verify') {
      const requestedItems = flags.items.length > 0 ? flags.items : flags.positionals;
      const remoteFetchItems =
        requestedItems.length > 0 ? requestedItems : readTargetInstalledItemIds(flags.target);
      const source = await resolveActiveRepoRoot({
        registryUrl: remoteRegistryUrl,
        requestedItems: remoteFetchItems,
      });
      cleanup = source.cleanup;
      const res = verifyTarget({
        repoRoot: source.repoRoot,
        targetDir: flags.target,
        itemIds: requestedItems.length > 0 ? requestedItems : null,
        profile: flags.profile,
      });
      if (res.warnings.length > 0) {
        console.log('⚠ 提醒：');
        for (const w of res.warnings) console.log(`  - ${w}`);
      }
      if (!res.ok) {
        console.error('✗ LingGo 校验未通过：');
        for (const e of res.errors) console.error(`  - ${e}`);
        process.exitCode = 1;
        return;
      }
      if (res.isCustomMode) {
        console.log(
          `✓ LingGo 校验通过（${res.targetRoot}，mode=${res.mode}）：已核对 ${res.customCheckedCount} 个锁定文件。`
        );
      } else {
        console.log(
          `✓ LingGo 校验通过（${res.targetRoot}）：已核对 [${res.verifiedItems.join(', ')}]。`
        );
      }
      return;
    }

    printUsage();
    throw new EngineError(`未知子命令：${command}`, 1);
  } catch (err) {
    if (err instanceof EngineError) {
      console.error(`✗ ${err.message}`);
      if (err.exitCode === 2) {
        console.error('\n建议处理方式：');
        console.error('  1. 若这些改动值得回流给所有项目：先执行 node scripts/linggo.mjs push-back --target <dir>');
        console.error('  2. 若确认要用上游新版覆盖（会自动备份旧文件）：加 --force 重跑 sync');
      }
      process.exitCode = err.exitCode || 1;
      return;
    }
    throw err;
  } finally {
    cleanup();
  }
}

main();
