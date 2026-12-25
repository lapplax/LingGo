import {
  normalizeDemoTheme,
  renderLiveViewportSvg,
} from '../../demo/src/lib/demo-shared-frames.mjs';

/**
 * LingGo Full Website + Public Static Registry Cloudflare Worker
 *
 * Serves on `https://linggo.lapplax.com`:
 * 1. Showcase Website Static Assets (`env.ASSETS`: `/` + `/_next/*` + `/uploads/demo-samples/*`)
 * 2. Public Static Registry API (`/index.json`, `/registry.json`, `/llms.txt`, `/items/*.json`, `/healthz`)
 * 3. Cloudflare Workers-compatible Interactive Demo APIs (`/api/demo/*`, `/api/linggo/*`)
 */

const DEFAULT_REPO = 'lapplax/LingGo';
const DEFAULT_REF = 'v1.8.0';
const DEFAULT_BASE_URL = 'https://linggo.lapplax.com';
const BINARY_EXT_RE = /\.(png|jpe?g|gif|webp|ico|woff2?|ttf|eot|pdf|zip)$/i;
const IGNORED_NAMES = new Set(['.DS_Store', '__pycache__']);
const EDGE_CACHE_TTL_SECONDS = 3600;
const STALE_WHILE_REVALIDATE_SECONDS = 86400;

const DEMO_TOOLS = [
  {
    name: 'demo_list_notes',
    title: '查看演示备忘录',
    risk: 'read',
    description: '读取当前在线展厅内存会话里的演示备忘条目。',
  },
  {
    name: 'demo_add_note',
    title: '新增演示备忘',
    risk: 'write',
    description: '向展厅演练区写入一条演示备忘记录并回传摘要。',
  },
  {
    name: 'demo_clear_notes',
    title: '清空所有演示备忘（高危 · 需确认）',
    risk: 'destructive',
    description: '触发 LingGo 高危确认卡机制，管理员确认后才会执行。',
  },
];

// Isolate-local showcase memory (demo notes & conversations for interactive preview)
const demoState = {
  nextNoteId: 3,
  nextConvId: 2,
  nextMsgId: 3,
  nextActionId: 1,
  notes: [
    {
      id: 1,
      title: '欢迎体验 LingGo v1.8 线上展厅',
      content: '当前站点同时托管完整交互展厅与公开静态 Registry（/index.json）。',
      createdAt: '2026-12-25T02:00:00.000Z',
    },
    {
      id: 2,
      title: 'CLI 零克隆接入指令',
      content: 'npx linggo init --registry https://linggo.lapplax.com',
      createdAt: '2026-12-25T02:05:00.000Z',
    },
  ],
  conversations: [
    {
      id: 1,
      scopeId: 1,
      title: 'LingGo v1.8 快速体验对话',
      lastPath: '/',
      createdAt: '2026-12-25T02:00:00.000Z',
      updatedAt: '2026-12-25T02:05:00.000Z',
      isRunning: false,
    },
  ],
  messagesByConv: new Map([
    [
      1,
      [
        {
          id: 1,
          conversationId: 1,
          role: 'user',
          content: '介绍一下 LingGo 的受控升级和核心能力',
          thinking: null,
          attachments: [],
          toolEvents: [],
          pendingActions: [],
          createdAt: '2026-12-25T02:00:00.000Z',
        },
        {
          id: 2,
          conversationId: 1,
          role: 'assistant',
          content:
            '这是 LingGo v1.8 线上公开交互展厅。\n\n- 跨框架视觉令牌与点阵动效：`ui-tokens`、`dot-wipe`\n- 零依赖 AI 助手抽屉与生产后端：`core`、`server`、`addon-tool-loopback`\n- 在线 AI 索引：`https://linggo.lapplax.com/llms.txt`\n\n> 在线上公开演示站中，为防止多访客互相覆盖或泄露密钥，模型对话接口默认运行在**演示沙箱模式**（不会持久化您的 API Key）。克隆项目到本地 `demo/` 后即可填写真实 `/v1/responses` Key 运行完整 Agent 工具流。',
          thinking: null,
          attachments: [],
          toolEvents: [],
          pendingActions: [],
          createdAt: '2026-12-25T02:00:05.000Z',
          runStats: {
            model: 'linggo-showcase-sandbox',
            durationMs: 420,
            inputTokens: 180,
            outputTokens: 120,
            totalTokens: 300,
            steps: 1,
          },
        },
      ],
    ],
  ]),
  pendingActions: new Map(),
};

function isIgnoredSegment(name) {
  return IGNORED_NAMES.has(name) || name.endsWith('.pyc');
}

function isIgnoredRelPath(p) {
  return p.split('/').some((seg) => isIgnoredSegment(seg));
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
    'access-control-allow-methods': 'GET, HEAD, POST, PUT, DELETE, OPTIONS',
    'access-control-allow-headers': 'Content-Type, Authorization',
    ...extra,
  };
}

function jsonResponse(
  data,
  status = 200,
  cacheControl = `public, max-age=300, s-maxage=${EDGE_CACHE_TTL_SECONDS}, stale-while-revalidate=${STALE_WHILE_REVALIDATE_SECONDS}`
) {
  return new Response(`${JSON.stringify(data, null, 2)}\n`, {
    status,
    headers: corsHeaders({
      'content-type': 'application/json; charset=utf-8',
      'cache-control': cacheControl,
    }),
  });
}

function noStoreJson(data, status = 200) {
  return jsonResponse(data, status, 'no-store');
}

function textResponse(
  text,
  status = 200,
  cacheControl = `public, max-age=300, s-maxage=${EDGE_CACHE_TTL_SECONDS}, stale-while-revalidate=${STALE_WHILE_REVALIDATE_SECONDS}`
) {
  return new Response(text.endsWith('\n') ? text : `${text}\n`, {
    status,
    headers: corsHeaders({
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': cacheControl,
    }),
  });
}

async function fetchUpstreamJson(url) {
  const res = await fetch(url, {
    headers: {
      accept: 'application/json',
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
        specs.push({ source: sourceRel, target: targetRel, ownership, dirTargetRoot: null });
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
          specs.push({ source: fullSource, target: fullTarget, ownership, dirTargetRoot: targetRel });
        }
      }
    } else {
      throw new Error(`Unsupported file spec kind: ${kind}`);
    }
  }
  return specs;
}

async function loadRegistryAndTree(env) {
  const repo = env.GITHUB_REPO || DEFAULT_REPO;
  const ref = env.GITHUB_REF || DEFAULT_REF;
  const registryUrl = `https://raw.githubusercontent.com/${repo}/${ref}/registry.json`;
  const treeUrl = `https://api.github.com/repos/${repo}/git/trees/${encodeURIComponent(ref)}?recursive=1`;

  const [registry, treeData] = await Promise.all([
    fetchUpstreamJson(registryUrl),
    fetchUpstreamJson(treeUrl),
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
      itemUrl: `${baseUrl}/items/${id}.json`,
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

async function handleApiRequest(request, env) {
  const url = new URL(request.url);
  const pathname = url.pathname;

  // 1. /api/demo/status
  if (pathname === '/api/demo/status') {
    if (request.method === 'GET') {
      return noStoreJson({
        ok: true,
        storage: 'Cloudflare Workers Edge Sandbox (Public Showcase)',
        conversationCount: demoState.conversations.length,
        notes: demoState.notes,
        tools: DEMO_TOOLS,
      });
    }
    if (request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const title = String(body.title || '').trim() || '展厅测试备忘';
      const content =
        String(body.content || '').trim() || `写入于 ${new Date().toISOString()}`;
      const note = {
        id: demoState.nextNoteId++,
        title,
        content,
        createdAt: new Date().toISOString(),
      };
      demoState.notes.unshift(note);
      if (demoState.notes.length > 20) demoState.notes.length = 20;
      return noStoreJson({ ok: true, note });
    }
    return noStoreJson({ ok: false, message: 'Method Not Allowed' }, 405);
  }

  // 2. /api/demo/addon-run (serves real build-time sharp/pixelmatch results)
  if (pathname === '/api/demo/addon-run') {
    const assetRes = await env.ASSETS.fetch(
      new Request(new URL('/uploads/demo-samples/addon-results.json', request.url))
    );
    if (!assetRes.ok) {
      return noStoreJson({ ok: false, message: '演示样本资源未就绪' }, 500);
    }
    const addonData = await assetRes.json();
    if (request.method === 'GET') {
      return noStoreJson({ ok: true, samples: addonData.samples });
    }
    if (request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const action = String(body.action || '');
      const result = addonData.actions?.[action];
      if (!result) {
        return noStoreJson({ ok: false, message: `不支持的演练动作：${action}` }, 400);
      }
      return noStoreJson(result);
    }
    return noStoreJson({ ok: false, message: 'Method Not Allowed' }, 405);
  }

  // 3. /api/demo/live-snapshot & /api/demo/live-stream
  if (pathname === '/api/demo/live-snapshot' || pathname === '/api/demo/live-stream') {
    const frameIndex = Math.floor(Date.now() / 1000) % 10000;
    const theme = normalizeDemoTheme(url.searchParams.get('theme'));
    const svg = renderLiveViewportSvg({
      frameIndex,
      theme,
      runtimeLabel: 'Cloudflare Edge',
    });
    return new Response(svg, {
      status: 200,
      headers: corsHeaders({
        'content-type': 'image/svg+xml; charset=utf-8',
        'cache-control': 'no-store, no-cache, must-revalidate',
      }),
    });
  }

  // 4. /api/linggo/parse-file
  if (pathname === '/api/linggo/parse-file' && request.method === 'POST') {
    try {
      const formData = await request.formData();
      const file = formData.get('file');
      if (!file || typeof file === 'string' || typeof file.arrayBuffer !== 'function') {
        return noStoreJson({ ok: false, message: '请选择要上传解析的文档文件。' }, 400);
      }
      if (file.size > 10 * 1024 * 1024) {
        return noStoreJson({ ok: false, message: '单个文档上限为 10 MB。' }, 400);
      }
      const filename = file.name || 'document.txt';
      const ext = filename.includes('.') ? filename.split('.').pop().toLowerCase() : '';
      if (!['txt', 'md', 'csv', 'json'].includes(ext)) {
        return noStoreJson(
          {
            ok: false,
            message: `在线演示沙箱目前支持 .txt / .md / .csv / .json 文本解析（收到 .${ext || 'unknown'}）；完整项目按需安装 exceljs / mammoth / unpdf 后可解析表格、Word 与 PDF。`,
          },
          400
        );
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      const rawText = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
      const maxChars = 16000;
      const truncated = rawText.length > maxChars;
      const extractedText = truncated ? rawText.slice(0, maxChars) : rawText;
      const lines = rawText ? rawText.split('\n').length : 0;
      return noStoreJson({
        ok: true,
        attachment: {
          kind: 'document',
          filename,
          contentType: file.type || 'text/plain',
          size: file.size,
          extractedText,
          truncated,
          summary: `${ext.toUpperCase()} 文本 · ${lines} 行 · ${rawText.length} 字符${truncated ? '（已按 16KB 上限截断）' : ''}`,
        },
      });
    } catch (err) {
      return noStoreJson(
        { ok: false, message: err instanceof Error ? err.message : '文档解析失败' },
        400
      );
    }
  }

  // 5. /api/linggo/conversations
  if (pathname === '/api/linggo/conversations') {
    if (request.method === 'GET') {
      return noStoreJson({
        ok: true,
        dbConfigured: true,
        config: {
          configured: true,
          model: 'linggo-showcase-sandbox',
          visionEnabled: true,
          source: 'showcase',
        },
        conversations: demoState.conversations,
      });
    }
    if (request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const id = demoState.nextConvId++;
      const now = new Date().toISOString();
      const conv = {
        id,
        scopeId: Number(body.siteId) || 1,
        title: typeof body.title === 'string' && body.title.trim() ? body.title.trim() : '新对话',
        lastPath: typeof body.lastPath === 'string' ? body.lastPath : '/',
        createdAt: now,
        updatedAt: now,
        isRunning: false,
      };
      demoState.conversations.unshift(conv);
      demoState.messagesByConv.set(id, []);
      return noStoreJson({ ok: true, conversation: conv }, 201);
    }
  }

  // 6. /api/linggo/conversations/:id (+ /stream, /stop, /rewind)
  const convMatch = pathname.match(/^\/api\/linggo\/conversations\/(\d+)(?:\/(stream|stop|rewind))?$/);
  if (convMatch) {
    const convId = Number(convMatch[1]);
    const subAction = convMatch[2] || null;
    const conv = demoState.conversations.find((c) => c.id === convId);
    if (!conv) {
      return noStoreJson({ ok: false, message: '对话不存在' }, 404);
    }

    if (!subAction && request.method === 'GET') {
      return noStoreJson({
        ok: true,
        conversation: conv,
        messages: demoState.messagesByConv.get(convId) || [],
        activeRun: null,
      });
    }
    if (!subAction && request.method === 'DELETE') {
      const idx = demoState.conversations.findIndex((c) => c.id === convId);
      if (idx >= 0) demoState.conversations.splice(idx, 1);
      demoState.messagesByConv.delete(convId);
      return noStoreJson({ ok: true });
    }
    if (subAction === 'stream' && request.method === 'GET') {
      return new Response(null, { status: 204, headers: corsHeaders({ 'cache-control': 'no-store' }) });
    }
    if (subAction === 'stop' && request.method === 'POST') {
      return noStoreJson({ ok: true, stopped: false });
    }
    if (subAction === 'rewind' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const messageId = Number(body.messageId);
      const msgs = demoState.messagesByConv.get(convId) || [];
      const targetIdx = msgs.findIndex((m) => m.id === messageId && m.role === 'user');
      if (targetIdx < 0) {
        return noStoreJson({ ok: false, message: '目标用户消息不存在' }, 404);
      }
      const target = msgs[targetIdx];
      const nextMsgs = msgs.slice(0, targetIdx);
      demoState.messagesByConv.set(convId, nextMsgs);
      return noStoreJson({
        ok: true,
        messages: nextMsgs,
        restored: { content: target.content, attachments: target.attachments || [] },
      });
    }
  }

  // 7. /api/linggo/config
  if (pathname === '/api/linggo/config') {
    if (request.method === 'GET') {
      return noStoreJson({
        ok: true,
        config: {
          configured: true,
          apiBaseUrl: 'https://linggo.lapplax.com/api/linggo (在线演示沙箱)',
          apiKeyMasked: 'sandbox-demo-mode',
          model: 'linggo-showcase-sandbox',
          visionEnabled: true,
        },
      });
    }
    if (request.method === 'PUT') {
      return noStoreJson(
        {
          ok: false,
          message: '公开演示站不开放持久化修改全局 API Key；克隆本地仓库后可在 demo/ 中配置您自己的网关密钥。',
        },
        403
      );
    }
    if (request.method === 'POST') {
      return noStoreJson({
        ok: true,
        message: '在线展厅沙箱连通正常（未暴露真实模型网关密钥）。',
      });
    }
  }

  // 8. /api/linggo/usage
  if (pathname === '/api/linggo/usage') {
    return noStoreJson({
      ok: true,
      summary: {
        totalRuns: 1,
        totalConversations: demoState.conversations.length,
        totalInputTokens: 180,
        totalOutputTokens: 120,
        totalTokens: 300,
        totalDurationMs: 420,
        avgDurationMs: 420,
        totalSteps: 1,
        totalToolCalls: 0,
        estimatedCostUsd: 0.0012,
        usdToCny: 7.25,
      },
      byModel: [
        {
          model: 'linggo-showcase-sandbox',
          runs: 1,
          inputTokens: 180,
          outputTokens: 120,
          totalTokens: 300,
          avgDurationMs: 420,
          estimatedCostUsd: 0.0012,
          inputPer1M: 2.5,
          outputPer1M: 10,
          isCustomRate: false,
          isDefaultFallback: true,
        },
      ],
      daily: [
        {
          date: new Date().toISOString().slice(0, 10),
          runs: 1,
          inputTokens: 180,
          outputTokens: 120,
          totalTokens: 300,
          estimatedCostUsd: 0.0012,
        },
      ],
      records: [],
    });
  }

  // 9. /api/linggo/chat (interactive NDJSON showcase stream)
  if (pathname === '/api/linggo/chat' && request.method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const message = String(body.message || '').trim();
    if (!message) {
      return noStoreJson({ ok: false, message: '消息内容不能为空' }, 400);
    }
    let convId = body.conversationId ? Number(body.conversationId) : null;
    let conv = convId ? demoState.conversations.find((c) => c.id === convId) : null;
    if (convId && !conv) {
      return noStoreJson({ ok: false, message: '对话不存在' }, 404);
    }
    const now = new Date().toISOString();
    if (!conv) {
      convId = demoState.nextConvId++;
      conv = {
        id: convId,
        scopeId: Number(body.siteId) || 1,
        title: message.slice(0, 28) || '新对话',
        lastPath: '/',
        createdAt: now,
        updatedAt: now,
        isRunning: false,
      };
      demoState.conversations.unshift(conv);
      demoState.messagesByConv.set(convId, []);
    }

    const convMsgs = demoState.messagesByConv.get(convId) || [];
    const userMsg = {
      id: demoState.nextMsgId++,
      conversationId: convId,
      role: 'user',
      content: message,
      thinking: null,
      attachments: Array.isArray(body.attachments) ? body.attachments : [],
      toolEvents: [],
      pendingActions: [],
      createdAt: now,
    };
    convMsgs.push(userMsg);

    const wantsClearDemo = /清空|删除备忘|高危|确认/i.test(message);
    const assistantId = demoState.nextMsgId++;
    const callId = `call_demo_${assistantId}`;

    let pendingAction = null;
    const toolEvents = [];
    let replyText = '';

    if (wantsClearDemo) {
      const actionId = demoState.nextActionId++;
      pendingAction = {
        id: actionId,
        conversationId: convId,
        messageId: assistantId,
        callId,
        operationId: `op_demo_${actionId}`,
        toolName: 'demo_clear_notes',
        toolTitle: '清空所有演示备忘（高危 · 需确认）',
        args: { confirm: true },
        preview: { summary: `将清空当前 ${demoState.notes.length} 条演示备忘录` },
        status: 'pending',
        expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
        createdAt: now,
        updatedAt: now,
      };
      demoState.pendingActions.set(actionId, pendingAction);
      toolEvents.push({
        callId,
        toolName: 'demo_clear_notes',
        title: '清空所有演示备忘（高危 · 需确认）',
        status: 'pending_confirmation',
        pendingActionId: actionId,
        summary: '等待管理员点击确认后执行',
      });
      replyText = '已为你生成高危操作待确认卡片（仅演示流程）。点击下方 **确认执行** 或 **取消** 可实时体验 LingGo 高危确认守卫与结果回环。';
    } else {
      toolEvents.push({
        callId,
        toolName: 'demo_list_notes',
        title: '查看演示备忘录',
        status: 'completed',
        ok: true,
        summary: `已读取 ${demoState.notes.length} 条展厅备忘`,
      });
      replyText = `收到你的消息：「${message.slice(0, 60)}」。\n\n当前运行在 **Cloudflare 线上演示沙箱**（已实时执行 \`demo_list_notes\`，当前共 ${demoState.notes.length} 条演示备忘）。\n\n- 发送包含「清空」或「高危」的消息，可立即触发高危操作待确认卡片。\n- 若需接入你自己的大模型（\`/v1/responses\`），在本地运行仓库中的 \`demo/\` 即可填入真实 Key 体验多步推理。`;
    }

    const assistantMsg = {
      id: assistantId,
      conversationId: convId,
      role: 'assistant',
      content: replyText,
      thinking: null,
      attachments: [],
      toolEvents,
      pendingActions: pendingAction ? [pendingAction] : [],
      createdAt: new Date().toISOString(),
      runStats: {
        model: 'linggo-showcase-sandbox',
        durationMs: 180,
        inputTokens: 96,
        outputTokens: 110,
        totalTokens: 206,
        steps: 1,
      },
    };
    convMsgs.push(assistantMsg);
    demoState.messagesByConv.set(convId, convMsgs);

    const events = [
      { type: 'meta', conversationId: convId, title: conv.title, userMessageId: userMsg.id },
      { type: 'tool_start', callId, toolName: toolEvents[0].toolName, title: toolEvents[0].title },
      { type: 'tool_result', event: toolEvents[0] },
      ...(pendingAction ? [{ type: 'pending_action', action: pendingAction }] : []),
      { type: 'text_delta', delta: replyText },
      {
        type: 'done',
        assistantMessage: assistantMsg,
        messages: convMsgs,
        draftWritten: false,
        runStats: assistantMsg.runStats,
      },
    ];
    const ndjson = events.map((e, i) => JSON.stringify({ seq: i + 1, ...e })).join('\n') + '\n';
    return new Response(ndjson, {
      status: 200,
      headers: corsHeaders({
        'content-type': 'application/x-ndjson; charset=utf-8',
        'cache-control': 'no-store',
      }),
    });
  }

  // 10. /api/linggo/confirm
  if (pathname === '/api/linggo/confirm' && request.method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const actionId = Number(body.actionId);
    const decision = body.decision ?? body.action;
    const pa = demoState.pendingActions.get(actionId);
    if (!pa) {
      return noStoreJson({ ok: false, message: '待确认操作不存在' }, 404);
    }
    if (pa.status !== 'pending') {
      return noStoreJson({ ok: false, message: '该操作已处理，不能重复提交' }, 409);
    }
    if (decision !== 'confirm' && decision !== 'cancel') {
      return noStoreJson({ ok: false, message: 'decision 必须是 confirm 或 cancel' }, 400);
    }
    if (decision === 'cancel') {
      pa.status = 'cancelled';
      pa.resultSummary = '已取消执行';
      pa.updatedAt = new Date().toISOString();
      return noStoreJson({ ok: true, action: pa, writtenToDraft: false });
    }
    const clearedCount = demoState.notes.length;
    demoState.notes = [];
    pa.status = 'confirmed';
    pa.resultSummary = `已在演示沙箱中清空 ${clearedCount} 条备忘记录`;
    pa.updatedAt = new Date().toISOString();
    return noStoreJson({ ok: true, action: pa, writtenToDraft: true });
  }

  return noStoreJson({ ok: false, error: 'API Not Found' }, 404);
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    const url = new URL(request.url);
    const pathname = url.pathname;
    const baseUrl = (env.BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');
    const ref = env.GITHUB_REF || DEFAULT_REF;

    if (pathname === '/healthz') {
      return jsonResponse({ ok: true, service: 'linggo', ref, website: true }, 200, 'no-store');
    }

    // Demo & LingGo interactive showcase API routes
    if (pathname.startsWith('/api/')) {
      return handleApiRequest(request, env);
    }

    // Static Registry routes
    const isRegistryRoute =
      pathname === '/index.json' ||
      pathname === '/registry.json' ||
      pathname === '/llms.txt' ||
      (pathname.startsWith('/items/') && pathname.endsWith('.json'));

    if (isRegistryRoute) {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return jsonResponse({ ok: false, error: 'Method Not Allowed' }, 405, 'no-store');
      }

      const cache = caches.default;
      const cacheKey = new Request(
        `${url.origin}${pathname}?v=${encodeURIComponent(ref)}`,
        { method: 'GET' }
      );
      const cached = await cache.match(cacheKey);
      if (cached) {
        return request.method === 'HEAD'
          ? new Response(null, { status: cached.status, headers: cached.headers })
          : cached;
      }

      try {
        const { repo, ref: effectiveRef, registry, treePaths } = await loadRegistryAndTree(env);
        let response;

        if (pathname === '/index.json') {
          response = jsonResponse(buildIndexPayload(registry, treePaths, baseUrl));
        } else if (pathname === '/registry.json') {
          response = jsonResponse(registry);
        } else if (pathname === '/llms.txt') {
          response = textResponse(buildLlmsTxt(registry, baseUrl, repo));
        } else {
          const rawId = decodeURIComponent(pathname.slice('/items/'.length, -'.json'.length));
          if (!rawId || rawId.includes('/') || !registry.items?.[rawId]) {
            return jsonResponse({ ok: false, error: `Registry item not found: ${rawId}` }, 404, 'no-store');
          }
          const itemPayload = await buildItemPayload(rawId, repo, effectiveRef, registry, treePaths);
          response = jsonResponse(itemPayload);
        }

        if (response.ok) {
          ctx.waitUntil(cache.put(cacheKey, response.clone()));
        }
        return request.method === 'HEAD'
          ? new Response(null, { status: response.status, headers: response.headers })
          : response;
      } catch (err) {
        console.error(
          JSON.stringify({
            level: 'error',
            event: 'linggo_site_registry_error',
            pathname,
            message: err instanceof Error ? err.message : String(err),
          })
        );
        return jsonResponse(
          { ok: false, error: err instanceof Error ? err.message : 'Internal Registry Error' },
          502,
          'no-store'
        );
      }
    }

    // Serve the full Showcase Next.js static site (`/` + `/_next/*` + `/uploads/demo-samples/*`)
    const assetRes = await env.ASSETS.fetch(request);
    const contentType = assetRes.headers.get('content-type') || '';
    if (contentType.includes('text/html')) {
      const headers = new Headers(assetRes.headers);
      headers.set('cache-control', 'no-cache, no-store, must-revalidate');
      headers.set('cdn-cache-control', 'no-store');
      headers.set('pragma', 'no-cache');
      headers.set('expires', '0');
      return new Response(assetRes.body, {
        status: assetRes.status,
        statusText: assetRes.statusText,
        headers,
      });
    }
    return assetRes;
  },
};
