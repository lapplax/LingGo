#!/usr/bin/env node
/**
 * LingGo MCP Server (Model Context Protocol over stdio, zero external dependencies)
 *
 * 让 Cursor / Claude Code / Codex / Windsurf 等 Agent 无痛按需查询、预演、安装、升级与校验 LingGo 模块。
 *
 * 启动方式：
 *   node /path/to/linggo/scripts/linggo-mcp.mjs
 */

import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import readline from 'node:readline';
import {
  EngineError,
  addItems,
  diffItems,
  expandItemsFiles,
  loadRegistry,
  resolveItems,
  syncItems,
  verifyTarget,
} from './lib/registry-engine.mjs';
import {
  readTargetInstalledItemIds,
  readTargetRegistryUrl,
  resolveRegistrySource,
} from './lib/remote-registry.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const DEFAULT_REPO_ROOT = resolve(__dirname, '..');

const SUPPORTED_PROTOCOL_VERSION = '2024-11-05';
const MAX_SOURCE_CHARS = 24000;

function classifyItem(id, item) {
  const deps = item.dependencies || [];
  const regDeps = item.registryDependencies || [];
  const usesMantine =
    id === 'ui-mantine' ||
    id === 'ui-base' ||
    id === 'ui-controls' ||
    deps.some((d) => d.startsWith('@mantine/')) ||
    regDeps.includes('ui-mantine') ||
    regDeps.includes('ui-base');

  const layer = id.startsWith('addon-')
    ? 'addon'
    : id === 'core' ||
        id === 'core-runtime' ||
        id === 'core-starter' ||
        id === 'server' ||
        id === 'production-starter'
      ? 'core'
      : 'ui';

  return {
    layer,
    framework: usesMantine ? 'mantine' : 'agnostic',
  };
}

export const MCP_TOOLS = [
  {
    name: 'linggo_list_items',
    description:
      '列出 LingGo 仓库中所有可按需安装的模块清单（支持按分层 ui/core/addon 与框架边界 agnostic/mantine 过滤），帮助 Agent 选择正确模块。',
    inputSchema: {
      type: 'object',
      properties: {
        layer: {
          type: 'string',
          enum: ['all', 'ui', 'core', 'addon'],
          description: '按架构分层过滤（默认 all）',
        },
        framework: {
          type: 'string',
          enum: ['all', 'agnostic', 'mantine'],
          description: '按框架依赖过滤：agnostic 表示零 Mantine 依赖（shadcn 等任意 React 项目可用）；mantine 表示 Mantine 适配层',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'linggo_get_item',
    description:
      '查看指定 LingGo 模块的详细信息、展开后的依赖树、文件映射，以及可选读取模块真实源码（便于 Agent 了解准确 Props 与用法）。',
    inputSchema: {
      type: 'object',
      properties: {
        itemId: {
          type: 'string',
          description: '模块 ID，例如 ui-tokens、core、dot-wipe、addon-vision-locate',
        },
        includeSource: {
          type: 'boolean',
          description: '是否附带返回模块源码文本（单次上限约 24KB，默认 false）',
        },
        filePath: {
          type: 'string',
          description: '仅读取该模块中匹配此相对路径（source 或 target）的单个文件源码',
        },
      },
      required: ['itemId'],
      additionalProperties: false,
    },
  },
  {
    name: 'linggo_plan_install',
    description:
      '只读预演：给定目标项目目录和待安装模块，自动拓扑展开依赖、检测目标项目缺少哪些 npm 依赖，并列出将要写入的文件，不修改磁盘。',
    inputSchema: {
      type: 'object',
      properties: {
        targetDir: {
          type: 'string',
          description: '目标宿主项目的绝对路径',
        },
        items: {
          type: 'array',
          items: { type: 'string' },
          minItems: 1,
          description: '要安装的模块 ID 列表，例如 ["ui-tokens", "core"]',
        },
      },
      required: ['targetDir', 'items'],
      additionalProperties: false,
    },
  },
  {
    name: 'linggo_add_items',
    description:
      '按需将指定 LingGo 模块安装到目标宿主项目，自动展开依赖、复制受控文件并更新 linggo.lock.json（支持 dryRun）。',
    inputSchema: {
      type: 'object',
      properties: {
        targetDir: {
          type: 'string',
          description: '目标宿主项目的绝对路径',
        },
        items: {
          type: 'array',
          items: { type: 'string' },
          minItems: 1,
          description: '要安装的模块 ID 列表',
        },
        force: {
          type: 'boolean',
          description: '是否强制覆盖已存在文件（默认 false）',
        },
        dryRun: {
          type: 'boolean',
          description: '演练模式，不写入磁盘（默认 false）',
        },
        noLock: {
          type: 'boolean',
          description: '跳过写入锁文件（默认 false）',
        },
      },
      required: ['targetDir', 'items'],
      additionalProperties: false,
    },
  },
  {
    name: 'linggo_sync',
    description:
      '将目标宿主项目中的 LingGo 受控文件安全升级至当前版本；默认跳过宿主已修改的文件并整目录备份。',
    inputSchema: {
      type: 'object',
      properties: {
        targetDir: {
          type: 'string',
          description: '目标宿主项目的绝对路径',
        },
        items: {
          type: 'array',
          items: { type: 'string' },
          description: '可选：仅同步指定模块 ID 列表；不传则按宿主锁文件同步',
        },
        force: {
          type: 'boolean',
          description: '是否强制覆盖宿主自改文件（仍会先备份，默认 false）',
        },
        dryRun: {
          type: 'boolean',
          description: '演练模式，不写入磁盘（默认 false）',
        },
      },
      required: ['targetDir'],
      additionalProperties: false,
    },
  },
  {
    name: 'linggo_verify_and_diff',
    description:
      '对目标宿主项目执行 1:1 规范校验（锁文件哈希、受控文件完整性）以及与 LingGo 唯一源的文件差异比对。',
    inputSchema: {
      type: 'object',
      properties: {
        targetDir: {
          type: 'string',
          description: '目标宿主项目的绝对路径',
        },
        items: {
          type: 'array',
          items: { type: 'string' },
          description: '可选：指定要校验和比对的模块 ID 列表',
        },
      },
      required: ['targetDir'],
      additionalProperties: false,
    },
  },
];

function assertTargetDir(targetDir) {
  if (typeof targetDir !== 'string' || !targetDir.trim() || !isAbsolute(targetDir)) {
    throw new EngineError('缺少有效的 targetDir 绝对路径', 1);
  }
  const abs = resolve(targetDir);
  if (!existsSync(abs) || !statSync(abs).isDirectory()) {
    throw new EngineError(`目标目录不存在: ${abs}`, 1);
  }
  return realpathSync(abs);
}

function validateToolArguments(name, args) {
  const tool = MCP_TOOLS.find((entry) => entry.name === name);
  if (!tool) throw new EngineError(`未知工具: ${name}`, -32601);
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    throw new EngineError('工具参数必须是对象', 1);
  }
  const schema = tool.inputSchema;
  for (const key of schema.required || []) {
    if (!(key in args)) throw new EngineError(`缺少必填参数: ${key}`, 1);
  }
  for (const [key, value] of Object.entries(args)) {
    const spec = schema.properties[key];
    if (!spec) throw new EngineError(`未知参数: ${key}`, 1);
    const valid = spec.type === 'array'
      ? Array.isArray(value) && value.every((entry) => typeof entry === 'string' && entry.trim()) && value.length >= (spec.minItems || 0)
      : typeof value === spec.type;
    if (!valid || (spec.enum && !spec.enum.includes(value))) {
      throw new EngineError(`参数格式无效: ${key}`, 1);
    }
  }
}

function executeTool(repoRoot, name, args = {}) {
  validateToolArguments(name, args);
  const registry = loadRegistry(repoRoot);

  if (name === 'linggo_list_items') {
    const layerFilter = args.layer || 'all';
    const fwFilter = args.framework || 'all';
    const items = Object.entries(registry.items)
      .map(([id, item]) => {
        const meta = classifyItem(id, item);
        return {
          id,
          title: item.title || id,
          description: item.description || '',
          ...(item.docs ? { docs: item.docs } : {}),
          layer: meta.layer,
          framework: meta.framework,
          dependencies: item.dependencies || [],
          optionalDependencies: item.optionalDependencies || [],
          systemDependencies: item.systemDependencies || [],
          registryDependencies: item.registryDependencies || [],
          fileEntries: (item.files || []).length,
        };
      })
      .filter((it) => (layerFilter === 'all' ? true : it.layer === layerFilter))
      .filter((it) => (fwFilter === 'all' ? true : it.framework === fwFilter));

    return {
      version: registry.version,
      repoRoot,
      total: items.length,
      recommendedPresets: {
        crossFrameworkShadcn: ['ui-tokens', 'core'],
        mantineAdminFull: ['ui-base', 'ui-controls', 'core'],
        standardProduction: ['production-starter'],
        headlessProduction: ['server'],
      },
      items,
    };
  }

  if (name === 'linggo_get_item') {
    const itemId = args.itemId;
    if (!itemId || !registry.items[itemId]) {
      throw new EngineError(
        `未知模块 ID: ${itemId || '(empty)'}。请先调用 linggo_list_items 查看可用清单。`,
        1
      );
    }
    const item = registry.items[itemId];
    const meta = classifyItem(itemId, item);
    const resolvedIds = resolveItems(registry, [itemId]);
    const { files: expanded } = expandItemsFiles(repoRoot, registry, resolvedIds);

    const result = {
      id: itemId,
      version: registry.version,
      title: item.title || itemId,
      description: item.description || '',
      ...(item.docs ? { docs: item.docs } : {}),
      layer: meta.layer,
      framework: meta.framework,
      dependencies: item.dependencies || [],
      optionalDependencies: item.optionalDependencies || [],
      systemDependencies: item.systemDependencies || [],
      registryDependencies: item.registryDependencies || [],
      resolvedClosure: resolvedIds,
      files: expanded.map((f) => ({
        source: f.source,
        target: f.target,
        ownership: f.ownership,
      })),
    };

    if (args.includeSource || args.filePath) {
      let usedChars = 0;
      const sources = [];
      let truncated = false;
      for (const f of expanded) {
        if (
          args.filePath &&
          f.source !== args.filePath &&
          f.target !== args.filePath
        ) {
          continue;
        }
        const abs = join(repoRoot, f.source);
        if (!existsSync(abs)) continue;
        // Skip binary assets like png/jpg/woff
        if (/\.(png|jpe?g|gif|webp|ico|woff2?|ttf|pdf)$/i.test(abs)) {
          sources.push({
            source: f.source,
            target: f.target,
            binary: true,
          });
          continue;
        }
        const content = readFileSync(abs, 'utf8');
        const remaining = MAX_SOURCE_CHARS - usedChars;
        if (remaining <= 0) {
          truncated = true;
          break;
        }
        const slice = content.slice(0, remaining);
        usedChars += slice.length;
        if (slice.length < content.length) truncated = true;
        sources.push({
          source: f.source,
          target: f.target,
          content: slice,
        });
      }
      result.sources = sources;
      if (truncated) {
        result.truncated = true;
        result.truncationNote =
          '部分源码因长度上限未展开，可传入 filePath 读取指定单文件。';
      }
    }

    return result;
  }

  if (name === 'linggo_plan_install') {
    const targetRoot = assertTargetDir(args.targetDir);
    const requested = Array.isArray(args.items) ? args.items : [];
    if (requested.length === 0) {
      throw new EngineError('items 不能为空', 1);
    }
    // Use the installation engine's dry run so conflicts, lock path maps and
    // already-installed transitive dependencies follow the same rules as add.
    const plan = addItems({ repoRoot, targetDir: targetRoot, itemIds: requested, dryRun: true });
    const filePlan = plan.plannedWrites.map((f) => ({
      itemId: f.itemId,
      source: f.source,
      target: f.target,
      ownership: f.ownership,
      action: f.action,
    }));
    const required = [...new Set(plan.resolvedIds.flatMap((id) => registry.items[id].dependencies || []))];

    return {
      dryRun: true,
      targetDir: targetRoot,
      requestedItems: requested,
      resolvedItems: plan.resolvedIds,
      depCheck: plan.depCheck,
      missingDependencies: plan.depCheck.missingRequired,
      installedDependencies: plan.depCheck.hasPackageJson
        ? required.filter((dep) => !plan.depCheck.missingRequired.includes(dep))
        : [],
      fileCount: filePlan.length,
      files: filePlan,
    };
  }

  if (name === 'linggo_add_items') {
    const targetRoot = assertTargetDir(args.targetDir);
    const requested = Array.isArray(args.items) ? args.items : [];
    if (requested.length === 0) {
      throw new EngineError('items 不能为空', 1);
    }
    const result = addItems({
      repoRoot,
      targetDir: targetRoot,
      itemIds: requested,
      force: Boolean(args.force),
      dryRun: Boolean(args.dryRun),
      noLock: Boolean(args.noLock),
    });
    return {
      ...result,
      written: result.dryRun ? [] : result.plannedWrites.map(file => file.target),
    };
  }

  if (name === 'linggo_sync') {
    const targetRoot = assertTargetDir(args.targetDir);
    const itemIds =
      Array.isArray(args.items) && args.items.length > 0 ? args.items : null;
    return syncItems({
      repoRoot,
      targetDir: targetRoot,
      itemIds,
      force: Boolean(args.force),
      dryRun: Boolean(args.dryRun),
    });
  }

  if (name === 'linggo_verify_and_diff') {
    const targetRoot = assertTargetDir(args.targetDir);
    const itemIds =
      Array.isArray(args.items) && args.items.length > 0 ? args.items : null;
    const profile = args.profile === 'production' ? 'production' : null;
    const verify = verifyTarget({ repoRoot, targetDir: targetRoot, itemIds, profile });
    let diff = null;
    let diffError = null;
    try {
      diff = diffItems({ repoRoot, targetDir: targetRoot, itemIds });
    } catch (err) {
      diffError = err instanceof Error ? err.message : String(err);
    }
    return {
      ok: verify.ok,
      verify,
      diff,
      ...(diffError ? { diffError } : {}),
    };
  }

  throw new EngineError(`未知工具: ${name}`, -32601);
}

function resolveRemotePlanForMcp(name, args) {
  if (name === 'linggo_list_items') {
    return { metadataOnly: true, requestedItems: null };
  }
  if (name === 'linggo_get_item') {
    return {
      metadataOnly: false,
      requestedItems: typeof args?.itemId === 'string' ? [args.itemId] : null,
    };
  }
  if (name === 'linggo_plan_install' || name === 'linggo_add_items') {
    return {
      metadataOnly: false,
      requestedItems: Array.isArray(args?.items) ? args.items : null,
    };
  }
  if (name === 'linggo_sync' || name === 'linggo_verify_and_diff') {
    const targetDir = typeof args?.targetDir === 'string' ? args.targetDir : null;
    const requested = Array.isArray(args?.items) && args.items.length > 0 ? args.items : null;
    return {
      metadataOnly: false,
      requestedItems: requested ?? readTargetInstalledItemIds(targetDir),
    };
  }
  return { metadataOnly: true, requestedItems: null };
}

function getEffectiveMcpRegistryUrl(args, explicitRegistryUrl) {
  if (typeof explicitRegistryUrl === 'string' && explicitRegistryUrl.trim()) {
    return explicitRegistryUrl.trim();
  }
  if (typeof process.env.LINGGO_REGISTRY === 'string' && process.env.LINGGO_REGISTRY.trim()) {
    return process.env.LINGGO_REGISTRY.trim();
  }
  if (typeof args?.targetDir === 'string' && args.targetDir.trim()) {
    return readTargetRegistryUrl(args.targetDir.trim());
  }
  return null;
}

function formatMcpToolSuccess(id, data) {
  return {
    jsonrpc: '2.0',
    id,
    result: {
      content: [
        {
          type: 'text',
          text: JSON.stringify(data, null, 2),
        },
      ],
      isError: false,
    },
  };
}

function formatMcpToolError(id, err) {
  const message = err instanceof Error ? err.message : String(err);
  return {
    jsonrpc: '2.0',
    id,
    result: {
      content: [
        {
          type: 'text',
          text: JSON.stringify({ ok: false, error: message }, null, 2),
        },
      ],
      isError: true,
    },
  };
}

export function createMcpHandler(repoRoot = DEFAULT_REPO_ROOT, options = {}) {
  const explicitRegistryUrl =
    typeof options?.registryUrl === 'string' && options.registryUrl.trim()
      ? options.registryUrl.trim()
      : null;

  function loadInitialVersion() {
    if (explicitRegistryUrl) return null;
    try {
      return loadRegistry(repoRoot).version;
    } catch {
      return '1.8.0';
    }
  }
  const localVersion = loadInitialVersion();

  return function handleMessage(msg) {
    if (!msg || typeof msg !== 'object') {
      return {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: 'Invalid JSON-RPC request' },
      };
    }

    const { id, method, params } = msg;
    const isNotification = id === undefined || id === null;

    if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
      return null;
    }

    if (method === 'initialize') {
      const clientVersion =
        typeof params?.protocolVersion === 'string'
          ? params.protocolVersion
          : SUPPORTED_PROTOCOL_VERSION;
      const effectiveInitRegistry = getEffectiveMcpRegistryUrl({}, explicitRegistryUrl);
      if (!effectiveInitRegistry) {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: clientVersion,
            capabilities: {
              tools: { listChanged: false },
            },
            serverInfo: {
              name: 'linggo-mcp',
              version: localVersion || '1.8.0',
            },
          },
        };
      }
      return (async () => {
        let cleanup = () => {};
        try {
          const remote = await resolveRegistrySource({
            registryUrl: effectiveInitRegistry,
            metadataOnly: true,
          });
          cleanup = remote.cleanup;
          return {
            jsonrpc: '2.0',
            id,
            result: {
              protocolVersion: clientVersion,
              capabilities: {
                tools: { listChanged: false },
              },
              serverInfo: {
                name: 'linggo-mcp',
                version: remote.registry.version || '1.8.0',
              },
            },
          };
        } catch {
          return {
            jsonrpc: '2.0',
            id,
            result: {
              protocolVersion: clientVersion,
              capabilities: {
                tools: { listChanged: false },
              },
              serverInfo: {
                name: 'linggo-mcp',
                version: '1.8.0',
              },
            },
          };
        } finally {
          cleanup();
        }
      })();
    }

    if (method === 'ping') {
      return { jsonrpc: '2.0', id, result: {} };
    }

    if (method === 'tools/list') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          tools: MCP_TOOLS,
        },
      };
    }

    if (method === 'tools/call') {
      const toolName = params?.name;
      const toolArgs = params?.arguments === undefined ? {} : params.arguments;
      const effectiveRegistry = getEffectiveMcpRegistryUrl(toolArgs, explicitRegistryUrl);

      if (!effectiveRegistry) {
        try {
          const data = executeTool(repoRoot, toolName, toolArgs);
          return formatMcpToolSuccess(id, data);
        } catch (err) {
          return formatMcpToolError(id, err);
        }
      }

      return (async () => {
        let cleanup = () => {};
        try {
          validateToolArguments(toolName, toolArgs);
          const plan = resolveRemotePlanForMcp(toolName, toolArgs);
          const remote = await resolveRegistrySource({
            registryUrl: effectiveRegistry,
            requestedItems: plan.requestedItems,
            metadataOnly: plan.metadataOnly,
          });
          cleanup = remote.cleanup;
          const data = executeTool(remote.repoRoot, toolName, toolArgs);
          return formatMcpToolSuccess(id, data);
        } catch (err) {
          return formatMcpToolError(id, err);
        } finally {
          cleanup();
        }
      })();
    }

    if (isNotification) return null;

    return {
      jsonrpc: '2.0',
      id,
      error: {
        code: -32601,
        message: `Method not found: ${method}`,
      },
    };
  };
}

function parseMcpCliOptions(argv) {
  let registryUrl = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--registry' && argv[i + 1]) {
      registryUrl = argv[i + 1];
      i += 1;
    } else if (arg.startsWith('--registry=')) {
      registryUrl = arg.slice('--registry='.length);
    }
  }
  return { registryUrl };
}

function startStdioServer(repoRoot = DEFAULT_REPO_ROOT, options = {}) {
  const handleMessage = createMcpHandler(repoRoot, options);
  const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
  });

  async function processLine(line) {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      process.stdout.write(
        `${JSON.stringify({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32700, message: 'Parse error' },
        })}\n`
      );
      return;
    }

    const reply = await handleMessage(parsed);
    if (reply) {
      process.stdout.write(`${JSON.stringify(reply)}\n`);
    }
  }

  let queue = Promise.resolve();
  rl.on('line', (line) => {
    queue = queue.then(() => processLine(line));
  });
}

if (process.argv[1] && resolve(process.argv[1]) === __filename) {
  const { registryUrl } = parseMcpCliOptions(process.argv.slice(2));
  startStdioServer(DEFAULT_REPO_ROOT, { registryUrl });
}
