#!/usr/bin/env node
/**
 * 构建可静态托管的 LingGo Registry 产物（shadcn 风格静态 JSON + llms.txt）
 *
 * 默认输出到 dist/registry/：
 *   - index.json        轻量目录索引
 *   - registry.json     完整注册表元数据（与根目录一致）
 *   - items/<id>.json   单个 Item 的元数据与完整文件 payload（含 SHA-256）
 *   - llms.txt          面向 AI 助手的精简索引
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expandItemsFiles, loadRegistry, resolveItems } from './lib/registry-engine.mjs';

const DEFAULT_REPO_ROOT = fileURLToPath(new URL('../', import.meta.url));
const BINARY_EXT_RE = /\.(png|jpe?g|gif|webp|ico|woff2?|ttf|eot|pdf|zip)$/i;

function sha256Buffer(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

export function buildRegistryDist({
  repoRoot = DEFAULT_REPO_ROOT,
  outDir = join(DEFAULT_REPO_ROOT, 'dist/registry'),
  baseUrl = null,
} = {}) {
  const registry = loadRegistry(repoRoot);
  const absOut = resolve(outDir);
  const itemsOutDir = join(absOut, 'items');

  rmSync(absOut, { recursive: true, force: true });
  mkdirSync(itemsOutDir, { recursive: true });

  const normalizedBase =
    typeof baseUrl === 'string' && baseUrl.trim()
      ? baseUrl.trim().replace(/\/+$/, '')
      : null;

  const indexItems = {};
  const llmsLines = [
    `# LingGo Registry v${registry.version}`,
    '',
    '可静态托管的 LingGo 模块清单，供无本地 clone 宿主通过 `--registry <url>` 或 MCP `LINGGO_REGISTRY` 拉取。',
    normalizedBase ? `Base URL: ${normalizedBase}` : '',
    '',
    '## Quick Start',
    '- Standard Production: `linggo init --target <dir> --registry <url> && linggo add production-starter --target <dir>`',
    '- Headless Server: `linggo init --target <dir> --profile headless --registry <url> && linggo add server --target <dir>`',
    '- Production Verify: `linggo verify --target <dir> --profile production`',
    '',
    '## Items',
  ].filter(Boolean);

  for (const [id, item] of Object.entries(registry.items)) {
    const resolvedClosure = resolveItems(registry, [id]);
    const { files: expanded } = expandItemsFiles(repoRoot, registry, [id]);
    const directFiles = expanded.filter((f) => f.itemId === id);

    const payloadFiles = directFiles.map((f) => {
      const absSrc = join(repoRoot, f.source);
      if (!existsSync(absSrc)) {
        throw new Error(`缺失上游源文件：${f.source}`);
      }
      const buf = readFileSync(absSrc);
      const isBinary = BINARY_EXT_RE.test(f.source);
      return {
        source: f.source,
        target: f.target,
        ownership: f.ownership,
        ...(f.dirTargetRoot ? { dirTargetRoot: f.dirTargetRoot } : {}),
        sha256: sha256Buffer(buf),
        encoding: isBinary ? 'base64' : 'utf8',
        content: isBinary ? buf.toString('base64') : buf.toString('utf8'),
      };
    });

    const itemPayload = {
      id,
      version: registry.version,
      type: item.type,
      ownership: item.ownership || 'managed',
      description: item.description || '',
      ...(item.docs ? { docs: item.docs } : {}),
      registryDependencies: item.registryDependencies || [],
      dependencies: item.dependencies || [],
      ...(item.optionalDependencies ? { optionalDependencies: item.optionalDependencies } : {}),
      ...(item.systemDependencies ? { systemDependencies: item.systemDependencies } : {}),
      ...(item.conflictsWith ? { conflictsWith: item.conflictsWith } : {}),
      ...(item.verifyRules ? { verifyRules: item.verifyRules } : {}),
      resolvedClosure,
      files: payloadFiles,
    };

    writeFileSync(
      join(itemsOutDir, `${id}.json`),
      JSON.stringify(itemPayload, null, 2) + '\n',
      'utf8'
    );

    const itemRel = `items/${id}.json`;
    indexItems[id] = {
      type: item.type,
      ownership: item.ownership || 'managed',
      description: item.description || '',
      ...(item.docs ? { docs: item.docs } : {}),
      registryDependencies: item.registryDependencies || [],
      dependencies: item.dependencies || [],
      ...(item.optionalDependencies ? { optionalDependencies: item.optionalDependencies } : {}),
      ...(item.systemDependencies ? { systemDependencies: item.systemDependencies } : {}),
      ...(item.conflictsWith ? { conflictsWith: item.conflictsWith } : {}),
      ...(item.verifyRules ? { verifyRules: item.verifyRules } : {}),
      fileCount: payloadFiles.length,
      itemUrl: normalizedBase ? `${normalizedBase}/${itemRel}` : itemRel,
    };

    llmsLines.push(
      `- ${id} (${item.type}, ${item.ownership || 'managed'}): ${item.description || ''} -> ${itemRel}`
    );
  }

  const indexPayload = {
    name: registry.name || 'linggo',
    version: registry.version,
    generatedAt: new Date().toISOString(),
    ...(normalizedBase ? { baseUrl: normalizedBase } : {}),
    items: indexItems,
  };

  writeFileSync(
    join(absOut, 'index.json'),
    JSON.stringify(indexPayload, null, 2) + '\n',
    'utf8'
  );
  writeFileSync(
    join(absOut, 'registry.json'),
    JSON.stringify(registry, null, 2) + '\n',
    'utf8'
  );
  writeFileSync(join(absOut, 'llms.txt'), llmsLines.join('\n') + '\n', 'utf8');

  return {
    outDir: absOut,
    version: registry.version,
    itemCount: Object.keys(indexItems).length,
    filesWritten: Object.keys(indexItems).length + 3,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  let outDir = join(DEFAULT_REPO_ROOT, 'dist/registry');
  let baseUrl = null;
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--out' && args[i + 1]) {
      outDir = args[i + 1];
      i += 1;
    } else if (args[i].startsWith('--out=')) {
      outDir = args[i].slice('--out='.length);
    } else if (args[i] === '--base-url' && args[i + 1]) {
      baseUrl = args[i + 1];
      i += 1;
    } else if (args[i].startsWith('--base-url=')) {
      baseUrl = args[i].slice('--base-url='.length);
    }
  }
  const res = buildRegistryDist({ outDir, baseUrl });
  console.log(
    `✓ 已构建静态 Registry v${res.version} 至 ${res.outDir}（共 ${res.itemCount} 个模块，${res.filesWritten} 个静态文件）`
  );
}
