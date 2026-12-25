/**
 * LingGo Public Static Registry Worker
 *
 * Deployed as Cloudflare Worker `linggo` on `https://linggo.lapplax.com`.
 * Serves the exact static registry JSON contract expected by `scripts/lib/remote-registry.mjs`
 * and `scripts/linggo-mcp.mjs`, backed by public GitHub tag `lapplax/LingGo@v1.8.0`
 * and cached in Cloudflare Edge Cache (`caches.default`).
 */

const DEFAULT_REPO = 'lapplax/LingGo';
const DEFAULT_REF = 'v1.8.0';
const DEFAULT_BASE_URL = 'https://linggo.lapplax.com';
const BINARY_EXT_RE = /\.(png|jpe?g|gif|webp|ico|woff2?|ttf|eot|pdf|zip)$/i;
const IGNORED_NAMES = new Set(['.DS_Store', '__pycache__']);
const EDGE_CACHE_TTL_SECONDS = 3600;
const STALE_WHILE_REVALIDATE_SECONDS = 86400;

function isIgnoredSegment(name) {
  return IGNORED_NAMES.has(name) || name.endsWith('.pyc');
}

function isIgnoredRelPath(path) {
  return path.split('/').some((seg) => isIgnoredSegment(seg));
}

function trimSlashes(str) {
  return String(str || '').replace(/^\/+|\/+$/g, '');
}

function bytesToHex(buf) {
  const arr = new Uint8Array(buf);
  let out = '';
  for (let i = 0; i < arr.length; i += 1) {
    out += arr[i].toString(16).padStart(2, '0');
  }
  return out;
}

function bytesToBase64(bytes) {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return bytesToHex(digest);
}

function resolveItems(registry, requestedIds) {
  const visited = new Set();
  const visiting = new Set();
  const ordered = [];

  function visit(id) {
    if (visited.has(id)) return;
    if (visiting.has(id)) {
      throw new Error(`Circular registryDependencies detected: ${id}`);
    }
    const item = registry.items?.[id];
    if (!item) {
      throw new Error(`Unknown registry item: ${id}`);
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

function corsHeaders(extra = {}) {
  return {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, HEAD, OPTIONS',
    'access-control-allow-headers': 'Content-Type, Authorization',
    ...extra,
  };
}

function jsonResponse(data, status = 200, cacheControl = `public, max-age=300, s-maxage=${EDGE_CACHE_TTL_SECONDS}, stale-while-revalidate=${STALE_WHILE_REVALIDATE_SECONDS}`) {
  return new Response(`${JSON.stringify(data, null, 2)}\n`, {
    status,
    headers: corsHeaders({
      'content-type': 'application/json; charset=utf-8',
      'cache-control': cacheControl,
    }),
  });
}

function textResponse(text, status = 200, cacheControl = `public, max-age=300, s-maxage=${EDGE_CACHE_TTL_SECONDS}, stale-while-revalidate=${STALE_WHILE_REVALIDATE_SECONDS}`) {
  return new Response(text.endsWith('\n') ? text : `${text}\n`, {
    status,
    headers: corsHeaders({
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': cacheControl,
    }),
  });
}

async function fetchUpstreamJson(url, ctx, headers = {}) {
  const res = await fetch(url, {
    headers: {
      accept: 'application/json',
      'user-agent': 'linggo-registry-worker/1.8.0',
      ...headers,
    },
    cf: {
      cacheEverything: true,
      cacheTtl: EDGE_CACHE_TTL_SECONDS,
    },
  });
  if (!res.ok) {
    const err = new Error(`Upstream HTTP ${res.status} for ${url}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

async function fetchUpstreamBytes(url) {
  const res = await fetch(url, {
    headers: {
      'user-agent': 'linggo-registry-worker/1.8.0',
    },
    cf: {
      cacheEverything: true,
      cacheTtl: EDGE_CACHE_TTL_SECONDS,
    },
  });
  if (!res.ok) {
    const err = new Error(`Upstream HTTP ${res.status} for ${url}`);
    err.status = res.status;
    throw err;
  }
  return new Uint8Array(await res.arrayBuffer());
}

function listDirectFileSpecs(item, treePaths) {
  const itemOwnership = item.ownership || 'managed';
  const specs = [];
  const seenTargets = new Set();

  for (const spec of item.files || []) {
    const kind = spec.kind || 'file';
    const ownership = spec.ownership || itemOwnership;
    const sourceRel = trimSlashes(spec.source);
    const targetRel = trimSlashes(spec.target);

    if (kind === 'file') {
      if (!seenTargets.has(targetRel)) {
        seenTargets.add(targetRel);
        specs.push({
          source: sourceRel,
          target: targetRel,
          ownership,
          dirTargetRoot: null,
        });
      }
    } else if (kind === 'dir') {
      const prefix = `${sourceRel}/`;
      const matching = treePaths
        .filter((p) => p.startsWith(prefix) && !isIgnoredRelPath(p.slice(prefix.length)))
        .sort((a, b) => a.localeCompare(b));
      for (const fullSource of matching) {
        const subRel = fullSource.slice(prefix.length);
        const fullTarget = `${targetRel}/${subRel}`;
        if (!seenTargets.has(fullTarget)) {
          seenTargets.add(fullTarget);
          specs.push({
            source: fullSource,
            target: fullTarget,
            ownership,
            dirTargetRoot: targetRel,
          });
        }
      }
    } else {
      throw new Error(`Unsupported file spec kind: ${kind}`);
    }
  }
  return specs;
}

async function loadRegistryAndTree(env, ctx) {
  const repo = env.GITHUB_REPO || DEFAULT_REPO;
  const ref = env.GITHUB_REF || DEFAULT_REF;
  const registryUrl = `https://raw.githubusercontent.com/${repo}/${ref}/registry.json`;
  const treeUrl = `https://api.github.com/repos/${repo}/git/trees/${encodeURIComponent(ref)}?recursive=1`;

  const [registry, treeData] = await Promise.all([
    fetchUpstreamJson(registryUrl, ctx),
    fetchUpstreamJson(treeUrl, ctx),
  ]);

  if (!registry || typeof registry.items !== 'object') {
    throw new Error('Upstream registry.json is invalid: missing items');
  }
  const treePaths = Array.isArray(treeData?.tree)
    ? treeData.tree.filter((n) => n.type === 'blob' && typeof n.path === 'string').map((n) => n.path)
    : [];

  return { repo, ref, registry, treePaths };
}

function buildIndexPayload(registry, treePaths, baseUrl) {
  const items = {};
  for (const [id, item] of Object.entries(registry.items || {})) {
    const fileSpecs = listDirectFileSpecs(item, treePaths);
    const itemRel = `items/${id}.json`;
    items[id] = {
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
      fileCount: fileSpecs.length,
      itemUrl: `${baseUrl}/${itemRel}`,
    };
  }

  return {
    name: registry.name || 'linggo',
    version: registry.version || '1.8.0',
    generatedAt: new Date().toISOString(),
    baseUrl,
    items,
  };
}

function buildLlmsTxt(registry, baseUrl, repo = DEFAULT_REPO) {
  const lines = [
    `# LingGo Registry v${registry.version || '1.8.0'}`,
    '',
    'LingGo 官网与模块清单索引。AI Agent 请直接按下方流程替用户完成评估、安装、MCP 配置与校验，不要把底层命令或路径占位符抛给用户手动拼接。',
    `Website: ${baseUrl}`,
    `GitHub Repo: https://github.com/${repo}`,
    `Registry Index: ${baseUrl}/index.json`,
    '',
    '## 1. 远程 Registry 接入（无需要求用户手动配置路径）',
    `- 若本机已安装 linggo CLI：\`linggo init --target <dir> --registry ${baseUrl} && linggo add <item...> --target <dir>\``,
    `- 若本机未全局安装 linggo：可临时/本地克隆仓库 \`git clone https://github.com/${repo}.git\`，使用 \`node <repo>/scripts/linggo.mjs <cmd> --target <dir> --registry ${baseUrl}\``,
    '- 推荐预设：',
    `  - shadcn / 跨框架项目（仅视觉与 AI 助手）：\`linggo add ui-tokens core --target <dir>\``,
    `  - Mantine 后台生产全套：\`linggo add production-starter --target <dir>\``,
    `  - 无界面服务端（Headless）：\`linggo init --target <dir> --profile headless --registry ${baseUrl} && linggo add server --target <dir>\``,
    '- 升级同步：`linggo sync --target <dir>`（遇到宿主已修改文件会自动停止保护；如需覆盖请先评估 diff 并备份）',
    '- 差异与校验：`linggo diff --target <dir>`、`linggo verify --target <dir> --profile production`',
    '',
    '## 2. 为用户配置 MCP 服务（Cursor / Claude Code / Codex）',
    `1. 检查本机是否已有 LingGo 仓库；若无，可自动克隆 \`https://github.com/${repo}.git\` 到用户合适的工具目录（例如 ~/.local/share/linggo 或工程旁目录）。`,
    '2. 在客户端对应 MCP 配置中注册 stdio 服务（注意使用本机真实绝对路径，不要保留占位符）：',
    '   ```json',
    '   {',
    '     "mcpServers": {',
    '       "linggo": {',
    '         "command": "node",',
    '         "args": ["<LINGGO_REPO_ABS_PATH>/scripts/linggo-mcp.mjs"]',
    '       }',
    '     }',
    '   }',
    '   ```',
    `   - 可选环境变量 \`LINGGO_REGISTRY=${baseUrl}\` 以走远程静态 Registry 拉取最新版本。`,
    '3. 配置后调用 `linggo_list_items` 验证连通，内置 6 个工具：`linggo_list_items`、`linggo_get_item`、`linggo_plan_install`、`linggo_add_items`、`linggo_sync`、`linggo_verify_and_diff`。',
    '',
    '## 3. 品牌点阵 Logo 制作（当用户提供图片请求转换时）',
    '- 读取仓库内 `skills/dot-matrix-logo/SKILL.md`，使用 `python3 <LINGGO_REPO_ABS_PATH>/scripts/dot-logo-tool.py`（`sample` -> `eval` -> `emit`）完成 7×7 高斯采样、IoU/Dice 复评与 SVG/TSX 组件导出。',
    '',
    '## 4. Items（全部可安装模块，详情见 items/<id>.json）',
  ];
  for (const [id, item] of Object.entries(registry.items || {})) {
    lines.push(
      `- ${id} (${item.type}, ${item.ownership || 'managed'}): ${item.description || ''} -> ${baseUrl}/items/${id}.json`
    );
  }
  return `${lines.join('\n')}\n`;
}

async function buildItemPayload(id, repo, ref, registry, treePaths) {
  const item = registry.items?.[id];
  if (!item) return null;

  const resolvedClosure = resolveItems(registry, [id]);
  const directSpecs = listDirectFileSpecs(item, treePaths);
  const decoder = new TextDecoder('utf-8', { fatal: false });

  const files = await Promise.all(
    directSpecs.map(async (spec) => {
      const rawUrl = `https://raw.githubusercontent.com/${repo}/${ref}/${spec.source}`;
      const bytes = await fetchUpstreamBytes(rawUrl);
      const sha256 = await sha256Hex(bytes);
      const isBinary = BINARY_EXT_RE.test(spec.source);
      return {
        source: spec.source,
        target: spec.target,
        ownership: spec.ownership,
        ...(spec.dirTargetRoot ? { dirTargetRoot: spec.dirTargetRoot } : {}),
        sha256,
        encoding: isBinary ? 'base64' : 'utf8',
        content: isBinary ? bytesToBase64(bytes) : decoder.decode(bytes),
      };
    })
  );

  return {
    id,
    version: registry.version || '1.8.0',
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
    files,
  };
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return jsonResponse({ ok: false, error: 'Method Not Allowed' }, 405, 'no-store');
    }

    const url = new URL(request.url);
    const pathname = url.pathname;
    const baseUrl = (env.BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');
    const ref = env.GITHUB_REF || DEFAULT_REF;

    if (pathname === '/healthz') {
      return jsonResponse({ ok: true, service: 'linggo', ref }, 200, 'no-store');
    }

    // Check Cloudflare Edge Cache first (normalized by URL + ref)
    const cache = caches.default;
    const cacheKey = new Request(`${url.origin}${pathname === '/' ? '/index.json' : pathname}?v=${encodeURIComponent(ref)}`, {
      method: 'GET',
    });
    const cached = await cache.match(cacheKey);
    if (cached) {
      if (request.method === 'HEAD') {
        return new Response(null, { status: cached.status, headers: cached.headers });
      }
      return cached;
    }

    try {
      const { repo, ref: effectiveRef, registry, treePaths } = await loadRegistryAndTree(env, ctx);
      let response;

      if (pathname === '/' || pathname === '/index.json') {
        const payload = buildIndexPayload(registry, treePaths, baseUrl);
        response = jsonResponse(payload);
      } else if (pathname === '/registry.json') {
        response = jsonResponse(registry);
      } else if (pathname === '/llms.txt') {
        response = textResponse(buildLlmsTxt(registry, baseUrl, repo));
      } else if (pathname.startsWith('/items/') && pathname.endsWith('.json')) {
        const rawId = decodeURIComponent(pathname.slice('/items/'.length, -'.json'.length));
        if (!rawId || rawId.includes('/') || !registry.items?.[rawId]) {
          return jsonResponse({ ok: false, error: `Registry item not found: ${rawId}` }, 404, 'no-store');
        }
        const itemPayload = await buildItemPayload(rawId, repo, effectiveRef, registry, treePaths);
        response = jsonResponse(itemPayload);
      } else {
        return jsonResponse({ ok: false, error: 'Not Found' }, 404, 'no-store');
      }

      if (response.ok) {
        ctx.waitUntil(cache.put(cacheKey, response.clone()));
      }
      if (request.method === 'HEAD') {
        return new Response(null, { status: response.status, headers: response.headers });
      }
      return response;
    } catch (err) {
      console.error(
        JSON.stringify({
          level: 'error',
          event: 'linggo_registry_worker_error',
          pathname,
          message: err instanceof Error ? err.message : String(err),
        })
      );
      return jsonResponse(
        {
          ok: false,
          error: err instanceof Error ? err.message : 'Internal Registry Error',
        },
        502,
        'no-store'
      );
    }
  },
};
