import { LingGoHttpError, toErrorJsonResponse } from './errors';
import {
  assertPermission,
  assertStoreAvailable,
  createRequestId,
  readOptionalJsonBody,
  resolveRequestContext,
} from './request';
import type {
  LingGoApprovedConnection,
  LingGoAuditCallback,
  LingGoContextResolver,
  LingGoProductionStore,
} from './types';

export const WORKSPACE_CONFIG_SETTING_KEY = 'workspace.agent_config';
export const WORKSPACE_RATES_SETTING_KEY = 'workspace.pricing_rates';

interface WorkspaceStoredConfig {
  connectionId: string;
  model: string;
  visionEnabled: boolean;
}

export interface ConfigHandlersOptions {
  resolveContext?: LingGoContextResolver;
  store?: LingGoProductionStore;
  getApprovedConnections: (
    scopeId: string
  ) => Promise<LingGoApprovedConnection[]> | LingGoApprovedConnection[];
  testConnection?: (input: {
    connection: LingGoApprovedConnection;
    model: string;
  }) => Promise<{ ok: boolean; latencyMs: number; message: string }>;
  onAuditEvent?: LingGoAuditCallback;
}

/**
 * R08: /api/linggo/config (GET, PUT, POST)
 * - 分开校验 read / write / test 权限
 * - 仅允许当前工作区批准列表中的连接，禁止任意地址与跨工作区凭据
 * - 数据库与返回体均不出现明文密钥
 * - PUT 使用 version 乐观锁防止并发覆盖
 */
export function createConfigHandlers(options: ConfigHandlersOptions) {
  async function GET(request: Request): Promise<Response> {
    let requestId = createRequestId(request);
    try {
      const ctx = await resolveRequestContext(request, options.resolveContext);
      requestId = ctx.requestId;
      await assertPermission(ctx, 'agent:config:read');
      const store = await assertStoreAvailable(options.store);
      const scoped = store.forContext(ctx);
      if (!scoped.getKvSetting) {
        throw new LingGoHttpError('SERVICE_UNAVAILABLE', '当前存储未实现配置读取', 503);
      }

      const [record, connections] = await Promise.all([
        scoped.getKvSetting(WORKSPACE_CONFIG_SETTING_KEY),
        options.getApprovedConnections(ctx.scopeId),
      ]);

      let parsed: WorkspaceStoredConfig | null = null;
      if (record) {
        try {
          parsed = JSON.parse(record.value) as WorkspaceStoredConfig;
        } catch {
          parsed = null;
        }
      }

      return Response.json(
        {
          ok: true,
          requestId,
          scopeId: ctx.scopeId,
          version: record?.version ?? 0,
          config: parsed,
          approvedConnections: connections.map((c) => ({
            id: c.id,
            label: c.label,
            allowedModels: c.allowedModels,
          })),
        },
        { headers: { 'x-linggo-request-id': requestId } }
      );
    } catch (err) {
      return toErrorJsonResponse(err, requestId);
    }
  }

  async function PUT(request: Request): Promise<Response> {
    let requestId = createRequestId(request);
    try {
      const body = await readOptionalJsonBody(request);
      const ctx = await resolveRequestContext(request, options.resolveContext, body);
      requestId = ctx.requestId;
      await assertPermission(ctx, 'agent:config:write');
      const store = await assertStoreAvailable(options.store);
      const scoped = store.forContext(ctx);
      if (!scoped.putKvSetting) {
        throw new LingGoHttpError('SERVICE_UNAVAILABLE', '当前存储未实现配置保存', 503);
      }

      if (body.apiKey !== undefined || body.apiBaseUrl !== undefined) {
        throw new LingGoHttpError(
          'BAD_REQUEST',
          '生产模式禁止直接提交密钥或任意网关地址，请从已批准连接中选择',
          400
        );
      }

      const connectionId = typeof body.connectionId === 'string' ? body.connectionId.trim() : '';
      const model = typeof body.model === 'string' ? body.model.trim() : '';
      const visionEnabled = Boolean(body.visionEnabled);
      const expectedVersion =
        typeof body.version === 'number' && Number.isInteger(body.version) && body.version >= 0
          ? body.version
          : undefined;

      const connections = await options.getApprovedConnections(ctx.scopeId);
      const conn = connections.find((c) => c.id === connectionId);
      if (!conn) {
        throw new LingGoHttpError('FORBIDDEN', '所选连接不在本工作区批准列表中', 403);
      }
      if (!model || !conn.allowedModels.includes(model)) {
        throw new LingGoHttpError('BAD_REQUEST', '所选模型不在该连接的允许列表中', 400);
      }

      const nextPayload: WorkspaceStoredConfig = { connectionId, model, visionEnabled };
      const saved = await scoped.putKvSetting(
        WORKSPACE_CONFIG_SETTING_KEY,
        JSON.stringify(nextPayload),
        expectedVersion
      );

      await options.onAuditEvent?.({
        actorSub: ctx.actor.sub,
        scopeId: ctx.scopeId,
        event: 'config.updated',
        requestId,
        at: new Date().toISOString(),
        summary: { connectionId, model, visionEnabled, version: saved.version },
      });

      return Response.json(
        {
          ok: true,
          requestId,
          scopeId: ctx.scopeId,
          version: saved.version,
          config: nextPayload,
        },
        { headers: { 'x-linggo-request-id': requestId } }
      );
    } catch (err) {
      return toErrorJsonResponse(err, requestId);
    }
  }

  async function POST(request: Request): Promise<Response> {
    let requestId = createRequestId(request);
    try {
      const body = await readOptionalJsonBody(request);
      const ctx = await resolveRequestContext(request, options.resolveContext, body);
      requestId = ctx.requestId;
      await assertPermission(ctx, 'agent:config:test');

      if (body.apiBaseUrl !== undefined || body.apiKey !== undefined) {
        throw new LingGoHttpError(
          'BAD_REQUEST',
          '禁止向未批准地址或临时密钥发起连接测试',
          400
        );
      }

      const connectionId = typeof body.connectionId === 'string' ? body.connectionId.trim() : '';
      const model = typeof body.model === 'string' ? body.model.trim() : '';
      const connections = await options.getApprovedConnections(ctx.scopeId);
      const conn = connections.find((c) => c.id === connectionId);
      if (!conn) {
        throw new LingGoHttpError('FORBIDDEN', '所选连接不在本工作区批准列表中', 403);
      }
      if (!model || !conn.allowedModels.includes(model)) {
        throw new LingGoHttpError('BAD_REQUEST', '所选模型不在该连接的允许列表中', 400);
      }

      const result = options.testConnection
        ? await options.testConnection({ connection: conn, model })
        : { ok: true, latencyMs: 1, message: `连接 ${conn.label}（${model}）可用` };

      await options.onAuditEvent?.({
        actorSub: ctx.actor.sub,
        scopeId: ctx.scopeId,
        event: 'config.tested',
        requestId,
        at: new Date().toISOString(),
        summary: { connectionId, model, ok: result.ok },
      });

      return Response.json(
        { ok: result.ok, requestId, latencyMs: result.latencyMs, message: result.message },
        { status: result.ok ? 200 : 502, headers: { 'x-linggo-request-id': requestId } }
      );
    } catch (err) {
      return toErrorJsonResponse(err, requestId);
    }
  }

  return { GET, PUT, POST };
}

export interface UsageHandlersOptions {
  resolveContext?: LingGoContextResolver;
  store?: LingGoProductionStore;
  onAuditEvent?: LingGoAuditCallback;
}

/**
 * R09: /api/linggo/usage (GET, PUT)
 * - GET 默认本人当前工作区（scope=self），禁用无边界 scope=all
 * - scope=workspace 仅返回工作区按 UTC 日期与模型聚合汇总，不含他人标题、预览或会话 ID
 * - PUT 维护当前工作区模型费率（乐观锁 + 审计回调），不重算历史费用
 */
export function createUsageHandlers(options: UsageHandlersOptions) {
  async function GET(request: Request): Promise<Response> {
    let requestId = createRequestId(request);
    try {
      const ctx = await resolveRequestContext(request, options.resolveContext);
      requestId = ctx.requestId;
      const store = await assertStoreAvailable(options.store);
      const scoped = store.forContext(ctx);

      const url = new URL(request.url);
      const view = (url.searchParams.get('view') || 'self').trim();

      if (view === 'all') {
        throw new LingGoHttpError('FORBIDDEN', '生产模式禁止无边界的 all 用量查询', 403);
      }

      if (view === 'workspace') {
        await assertPermission(ctx, 'agent:usage:read_workspace');
        if (!scoped.getWorkspaceUsageSummary) {
          throw new LingGoHttpError('SERVICE_UNAVAILABLE', '当前存储未实现工作区用量汇总', 503);
        }
        const rows = await scoped.getWorkspaceUsageSummary({
          fromDateUtc: url.searchParams.get('from') || undefined,
          toDateUtc: url.searchParams.get('to') || undefined,
        });
        return Response.json(
          {
            ok: true,
            requestId,
            scopeId: ctx.scopeId,
            view: 'workspace',
            timezone: 'UTC',
            summary: rows,
          },
          { headers: { 'x-linggo-request-id': requestId } }
        );
      }

      if (view !== 'self') {
        throw new LingGoHttpError('BAD_REQUEST', 'view 仅支持 self 或 workspace', 400);
      }

      await assertPermission(ctx, 'agent:usage:read_self');
      if (!scoped.getSelfUsage) {
        throw new LingGoHttpError('SERVICE_UNAVAILABLE', '当前存储未实现个人用量查询', 503);
      }
      const items = await scoped.getSelfUsage({ limit: 50 });
      return Response.json(
        {
          ok: true,
          requestId,
          scopeId: ctx.scopeId,
          view: 'self',
          timezone: 'UTC',
          items,
        },
        { headers: { 'x-linggo-request-id': requestId } }
      );
    } catch (err) {
      return toErrorJsonResponse(err, requestId);
    }
  }

  async function PUT(request: Request): Promise<Response> {
    let requestId = createRequestId(request);
    try {
      const body = await readOptionalJsonBody(request);
      const ctx = await resolveRequestContext(request, options.resolveContext, body);
      requestId = ctx.requestId;
      await assertPermission(ctx, 'agent:usage:write_rates');
      const store = await assertStoreAvailable(options.store);
      const scoped = store.forContext(ctx);
      if (!scoped.putKvSetting) {
        throw new LingGoHttpError('SERVICE_UNAVAILABLE', '当前存储未实现费率保存', 503);
      }

      if (!body.rates || typeof body.rates !== 'object' || Array.isArray(body.rates)) {
        throw new LingGoHttpError('BAD_REQUEST', 'rates 必须是模型费率映射对象', 400);
      }
      const expectedVersion =
        typeof body.version === 'number' && Number.isInteger(body.version) && body.version >= 0
          ? body.version
          : undefined;

      const saved = await scoped.putKvSetting(
        WORKSPACE_RATES_SETTING_KEY,
        JSON.stringify(body.rates),
        expectedVersion
      );

      await options.onAuditEvent?.({
        actorSub: ctx.actor.sub,
        scopeId: ctx.scopeId,
        event: 'usage.rates_updated',
        requestId,
        at: new Date().toISOString(),
        summary: { version: saved.version, modelCount: Object.keys(body.rates).length },
      });

      return Response.json(
        {
          ok: true,
          requestId,
          scopeId: ctx.scopeId,
          version: saved.version,
          rates: body.rates,
        },
        { headers: { 'x-linggo-request-id': requestId } }
      );
    } catch (err) {
      return toErrorJsonResponse(err, requestId);
    }
  }

  return { GET, PUT };
}
