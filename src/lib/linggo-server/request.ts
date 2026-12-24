import crypto from 'node:crypto';
import {
  normalizeScopeId,
  resolveRequestedScopeId,
  type ScopeIdInputSource,
} from '../linggo-core/scope';
import { LingGoHttpError } from './errors';
import type {
  LingGoCapabilities,
  LingGoContextResolver,
  LingGoPermission,
  LingGoPermissionResource,
  LingGoProductionStore,
  LingGoRequestContext,
} from './types';

export function createRequestId(request?: Request): string {
  const incoming = request?.headers.get('x-request-id')?.trim();
  if (incoming && incoming.length <= 128 && /^[a-zA-Z0-9._:-]+$/.test(incoming)) {
    return incoming;
  }
  return `req_${crypto.randomBytes(8).toString('hex')}`;
}

/**
 * 统一从 URL 查询参数与 JSON 请求体提取工作区标识。
 * 严格区分 0 / "0" 与缺省；多值或 siteId/scopeId 冲突时抛出 400。
 */
export function extractRequestedScopeId(
  request: Request,
  body?: Record<string, unknown> | null
): string | null {
  const url = new URL(request.url);
  const sources: ScopeIdInputSource[] = [
    { source: 'query.scopeId', values: url.searchParams.getAll('scopeId') },
    { source: 'query.siteId', values: url.searchParams.getAll('siteId') },
  ];

  if (body && typeof body === 'object') {
    if (Object.prototype.hasOwnProperty.call(body, 'scopeId')) {
      sources.push({ source: 'body.scopeId', values: [body.scopeId] });
    }
    if (Object.prototype.hasOwnProperty.call(body, 'siteId')) {
      sources.push({ source: 'body.siteId', values: [body.siteId] });
    }
  }

  const resolved = resolveRequestedScopeId(sources);
  if (!resolved.ok) {
    throw new LingGoHttpError(resolved.code, resolved.message, 400);
  }
  return resolved.scopeId;
}

export async function resolveRequestContext<TExtras = Record<string, unknown>>(
  request: Request,
  resolver: LingGoContextResolver<TExtras> | undefined,
  body?: Record<string, unknown> | null
): Promise<LingGoRequestContext<TExtras>> {
  const fallbackRequestId = createRequestId(request);
  if (typeof resolver !== 'function') {
    throw new LingGoHttpError(
      'SERVICE_UNAVAILABLE',
      '宿主身份解析器未配置，拒绝提供生产服务',
      503
    );
  }

  const requestedScopeId = extractRequestedScopeId(request, body);
  const ctx = await resolver(request, requestedScopeId);

  if (!ctx || !ctx.actor || typeof ctx.actor.sub !== 'string' || !ctx.actor.sub.trim()) {
    throw new LingGoHttpError('UNAUTHENTICATED', '未登录或会话已失效', 401);
  }

  const normalizedInternalScope = normalizeScopeId(ctx.scopeId);
  if (!normalizedInternalScope.ok) {
    throw new LingGoHttpError(
      'FORBIDDEN',
      '无法确定可信的当前工作区，拒绝请求',
      403
    );
  }

  return {
    ...ctx,
    requestId: ctx.requestId?.trim() || fallbackRequestId,
    scopeId: normalizedInternalScope.value,
    requestedScopeId,
  };
}

export async function assertPermission<TExtras = Record<string, unknown>>(
  ctx: LingGoRequestContext<TExtras>,
  permission: LingGoPermission,
  resource?: LingGoPermissionResource
): Promise<void> {
  const allowed = await ctx.can(permission, resource);
  if (!allowed) {
    throw new LingGoHttpError('FORBIDDEN', `缺少权限：${permission}`, 403);
  }
}

export async function assertStoreAvailable(
  store: LingGoProductionStore | undefined
): Promise<LingGoProductionStore> {
  if (!store) {
    throw new LingGoHttpError(
      'SERVICE_UNAVAILABLE',
      '持久化存储未配置，拒绝提供生产服务',
      503
    );
  }
  const ok = await store.isAvailable();
  if (!ok) {
    throw new LingGoHttpError(
      'SERVICE_UNAVAILABLE',
      '数据库当前不可用，请稍后重试',
      503
    );
  }
  return store;
}

export async function resolveCapabilities<TExtras = Record<string, unknown>>(
  ctx: LingGoRequestContext<TExtras>
): Promise<LingGoCapabilities> {
  const c = ctx.capabilities ?? {};
  return {
    canChat: c.canChat ?? (await ctx.can('agent:chat')),
    canDeleteConversation:
      c.canDeleteConversation ?? (await ctx.can('agent:conversation:delete')),
    canReadConfig: c.canReadConfig ?? (await ctx.can('agent:config:read')),
    canWriteConfig: c.canWriteConfig ?? (await ctx.can('agent:config:write')),
    canTestConfig: c.canTestConfig ?? (await ctx.can('agent:config:test')),
    canReadWorkspaceUsage:
      c.canReadWorkspaceUsage ?? (await ctx.can('agent:usage:read_workspace')),
    canWriteRates: c.canWriteRates ?? (await ctx.can('agent:usage:write_rates')),
  };
}

export async function readOptionalJsonBody(
  request: Request
): Promise<Record<string, unknown>> {
  const contentType = request.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    return {};
  }
  const text = await request.text();
  if (!text.trim()) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new LingGoHttpError('BAD_REQUEST', '请求体不是合法的 JSON', 400);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new LingGoHttpError('BAD_REQUEST', '请求体必须是 JSON 对象', 400);
  }
  return parsed as Record<string, unknown>;
}
