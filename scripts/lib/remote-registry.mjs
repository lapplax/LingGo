import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { EngineError, resolveItems, validateSafeRelPath } from './registry-engine.mjs';

export function isRemoteRegistryUrl(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return /^https?:\/\//i.test(trimmed);
}

export function normalizeRemoteBaseUrl(registryUrl) {
  if (typeof registryUrl !== 'string' || !registryUrl.trim()) {
    throw new EngineError('缺少有效的远程 Registry URL', 1);
  }
  const raw = registryUrl.trim();
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new EngineError(`无效的远程 Registry URL：${raw}`, 1);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new EngineError(`远程 Registry 仅支持 http/https 协议，收到：${parsed.protocol}`, 1);
  }
  let clean = parsed.toString().replace(/\/+$/, '');
  if (clean.endsWith('/index.json')) {
    clean = clean.slice(0, -'/index.json'.length);
  } else if (clean.endsWith('/registry.json')) {
    clean = clean.slice(0, -'/registry.json'.length);
  }
  return clean;
}

export function readTargetRegistryUrl(targetDir) {
  if (!targetDir) return null;
  const cfgPath = join(targetDir, 'linggo.config.json');
  if (!existsSync(cfgPath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(cfgPath, 'utf8'));
    if (typeof parsed?.registry === 'string' && parsed.registry.trim()) {
      return parsed.registry.trim();
    }
  } catch {
    return null;
  }
  return null;
}

export function readTargetInstalledItemIds(targetDir) {
  if (!targetDir) return null;
  const linggoLockPath = join(targetDir, 'linggo.lock.json');
  if (existsSync(linggoLockPath)) {
    try {
      const lock = JSON.parse(readFileSync(linggoLockPath, 'utf8'));
      if (Array.isArray(lock?.items) && lock.items.length > 0) {
        return lock.items;
      }
    } catch {
      // ignore invalid lockfile and let registry-engine surface it later
    }
  }
  const uiLockPath = join(targetDir, 'linggo-ui.lock.json');
  if (existsSync(uiLockPath)) {
    try {
      const uiLock = JSON.parse(readFileSync(uiLockPath, 'utf8'));
      if (Array.isArray(uiLock?.items) && uiLock.items.length > 0) {
        return uiLock.items;
      }
    } catch {
      // ignore
    }
  }
  return null;
}

async function fetchJson(url, token) {
  const headers = {
    accept: 'application/json',
  };
  if (typeof token === 'string' && token.trim()) {
    headers.authorization = `Bearer ${token.trim()}`;
  }
  let res;
  try {
    res = await fetch(url, { headers });
  } catch (err) {
    throw new EngineError(
      `拉取远程 Registry 失败（${url}）：${err instanceof Error ? err.message : String(err)}`,
      1
    );
  }
  if (!res.ok) {
    throw new EngineError(`远程 Registry 返回 HTTP ${res.status}（${url}）`, 1);
  }
  try {
    return await res.json();
  } catch {
    throw new EngineError(`远程 Registry 返回的 JSON 无法解析：${url}`, 1);
  }
}

function sha256Buffer(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function buildRegistryFromIndex(index) {
  const items = {};
  for (const [id, entry] of Object.entries(index.items || {})) {
    items[id] = {
      type: entry.type,
      ownership: entry.ownership || 'managed',
      description: entry.description || '',
      ...(entry.docs ? { docs: entry.docs } : {}),
      registryDependencies: entry.registryDependencies || [],
      dependencies: entry.dependencies || [],
      ...(entry.optionalDependencies ? { optionalDependencies: entry.optionalDependencies } : {}),
      ...(entry.systemDependencies ? { systemDependencies: entry.systemDependencies } : {}),
      ...(entry.conflictsWith ? { conflictsWith: entry.conflictsWith } : {}),
      ...(entry.verifyRules ? { verifyRules: entry.verifyRules } : {}),
      files: [],
    };
  }
  return {
    name: index.name || 'linggo',
    version: index.version || '1.8.0',
    items,
  };
}

/**
 * 从远程静态 Registry 拉取元数据与所需模块文件，并按 SHA-256 校验后物化到临时目录。
 * 返回标准 repoRoot 供现有 registry-engine 复用。
 */
export async function resolveRegistrySource({
  registryUrl,
  requestedItems = null,
  metadataOnly = false,
  token = process.env.LINGGO_REGISTRY_TOKEN,
}) {
  const baseUrl = normalizeRemoteBaseUrl(registryUrl);
  const index = await fetchJson(`${baseUrl}/index.json`, token);
  if (!index || typeof index.items !== 'object') {
    throw new EngineError(`远程 ${baseUrl}/index.json 格式无效：缺少 items`, 1);
  }

  let registry;
  try {
    registry = await fetchJson(`${baseUrl}/registry.json`, token);
  } catch {
    registry = buildRegistryFromIndex(index);
  }

  const tempRoot = mkdtempSync(join(tmpdir(), 'linggo-remote-'));
  const cleanup = () => rmSync(tempRoot, { recursive: true, force: true });

  try {
    writeFileSync(join(tempRoot, 'registry.json'), JSON.stringify(registry, null, 2) + '\n', 'utf8');

    if (metadataOnly) {
      return { repoRoot: tempRoot, registry, index, baseUrl, cleanup };
    }

    const itemIdsToFetch =
      Array.isArray(requestedItems) && requestedItems.length > 0
        ? resolveItems(registry, requestedItems)
        : Object.keys(registry.items || {});

    await Promise.all(
      itemIdsToFetch.map(async (id) => {
        const indexItem = index.items?.[id];
        const rawItemUrl =
          typeof indexItem?.itemUrl === 'string' && indexItem.itemUrl.trim()
            ? indexItem.itemUrl.trim()
            : `items/${id}.json`;
        const resolvedUrl = /^https?:\/\//i.test(rawItemUrl)
          ? rawItemUrl
          : `${baseUrl}/${rawItemUrl.replace(/^\/+/, '')}`;
        const payload = await fetchJson(resolvedUrl, token);
        const files = Array.isArray(payload?.files) ? payload.files : [];

        for (const f of files) {
          const safeSource = validateSafeRelPath(f.source);
          if (f.target) validateSafeRelPath(f.target);

          const buf =
            f.encoding === 'base64'
              ? Buffer.from(String(f.content || ''), 'base64')
              : Buffer.from(String(f.content ?? ''), 'utf8');

          if (typeof f.sha256 === 'string' && f.sha256.trim()) {
            const actualHash = sha256Buffer(buf);
            if (actualHash !== f.sha256.trim()) {
              throw new EngineError(
                `远程文件 SHA-256 校验失败（${id} -> ${safeSource}）：期望 ${f.sha256}，实际 ${actualHash}`,
                1
              );
            }
          }

          const absOut = join(tempRoot, safeSource);
          mkdirSync(dirname(absOut), { recursive: true });
          writeFileSync(absOut, buf);
        }
      })
    );

    return { repoRoot: tempRoot, registry, index, baseUrl, cleanup };
  } catch (err) {
    cleanup();
    throw err;
  }
}
