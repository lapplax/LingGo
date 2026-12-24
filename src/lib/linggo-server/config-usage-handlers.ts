import {
  DEFAULT_USD_TO_CNY,
  estimateCostUsd,
  resolveModelPricing,
  type ModelPricingRate,
} from '../linggo-core/pricing';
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
  SelfUsageItem,
  WorkspaceUsageSummaryRow,
} from './types';

export const WORKSPACE_CONFIG_SETTING_KEY = 'workspace.agent_config';
export const WORKSPACE_RATES_SETTING_KEY = 'workspace.pricing_rates';

interface WorkspaceStoredConfig {
  connectionId: string;
  model: string;
  visionEnabled: boolean;
}

export interface ConfigHandlersOptions<TExtras = Record<string, unknown>> {
  resolveContext?: LingGoContextResolver<TExtras>;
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

function parseCustomPricingMap(raw: string | undefined | null): Record<string, ModelPricingRate> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, ModelPricingRate> = {};
    for (const [model, rate] of Object.entries(parsed as Record<string, unknown>)) {
      if (!rate || typeof rate !== 'object' || Array.isArray(rate)) continue;
      const r = rate as Record<string, unknown>;
      if (
        typeof r.inputPer1M === 'number' &&
        Number.isFinite(r.inputPer1M) &&
        r.inputPer1M >= 0 &&
        typeof r.outputPer1M === 'number' &&
        Number.isFinite(r.outputPer1M) &&
        r.outputPer1M >= 0
      ) {
        out[model] = { inputPer1M: r.inputPer1M, outputPer1M: r.outputPer1M };
      }
    }
    return out;
  } catch {
    return {};
  }
}

function resolveDateRangeFromQuery(url: URL): { fromDateUtc?: string; toDateUtc?: string } {
  const fromParam = url.searchParams.get('from')?.trim() || undefined;
  const toParam = url.searchParams.get('to')?.trim() || undefined;
  if (fromParam || toParam) {
    return { fromDateUtc: fromParam, toDateUtc: toParam };
  }
  const daysRaw = url.searchParams.get('days')?.trim();
  if (daysRaw === '7' || daysRaw === '30') {
    const days = Number(daysRaw);
    const start = new Date(Date.now() - (days - 1) * 24 * 60 * 60 * 1000);
    return {
      fromDateUtc: start.toISOString().slice(0, 10),
    };
  }
  return {};
}

function buildSelfUsageDashboard(
  items: SelfUsageItem[],
  customPricing: Record<string, ModelPricingRate>,
  pricingVersion: number,
  scopeId: string
) {
  let totalRuns = 0;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let totalTokens = 0;
  let totalDurationMs = 0;
  let totalToolCalls = 0;
  let estimatedCostUsd = 0;
  const convSet = new Set<number>();

  const modelAgg = new Map<
    string,
    {
      model: string;
      runs: number;
      inputTokens: number;
      outputTokens: number;
      totalTokens: number;
    }
  >();
  const dailyAgg = new Map<
    string,
    {
      date: string;
      runs: number;
      inputTokens: number;
      outputTokens: number;
      totalTokens: number;
      estimatedCostUsd: number;
    }
  >();

  const records = items.map((item) => {
    const modelName = item.model || 'unknown';
    const pricing = resolveModelPricing(modelName, customPricing);
    const itemCost =
      item.estimatedCostUsd !== null && item.estimatedCostUsd !== undefined
        ? Number(item.estimatedCostUsd)
        : estimateCostUsd(item.inputTokens, item.outputTokens, pricing);

    totalRuns += 1;
    totalInputTokens += item.inputTokens;
    totalOutputTokens += item.outputTokens;
    totalTokens += item.totalTokens;
    totalDurationMs += item.durationMs ?? 0;
    totalToolCalls += item.toolCount ?? 0;
    estimatedCostUsd += itemCost;
    convSet.add(item.conversationId);

    const m = modelAgg.get(modelName) ?? {
      model: modelName,
      runs: 0,
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
    };
    m.runs += 1;
    m.inputTokens += item.inputTokens;
    m.outputTokens += item.outputTokens;
    m.totalTokens += item.totalTokens;
    modelAgg.set(modelName, m);

    const dateKey = item.startedAt.slice(0, 10);
    const d = dailyAgg.get(dateKey) ?? {
      date: dateKey,
      runs: 0,
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      estimatedCostUsd: 0,
    };
    d.runs += 1;
    d.inputTokens += item.inputTokens;
    d.outputTokens += item.outputTokens;
    d.totalTokens += item.totalTokens;
    d.estimatedCostUsd += itemCost;
    dailyAgg.set(dateKey, d);

    return {
      id: item.runId,
      conversationId: item.conversationId,
      conversationTitle: item.conversationTitle || `会话 #${item.conversationId}`,
      userPrompt: item.userPrompt || null,
      siteId: scopeId,
      siteName: scopeId,
      model: modelName,
      inputTokens: item.inputTokens,
      outputTokens: item.outputTokens,
      totalTokens: item.totalTokens,
      durationMs: item.durationMs ?? 0,
      steps: item.steps ?? 1,
      toolCount: item.toolCount ?? 0,
      errorCount: item.hasError ? 1 : 0,
      hasError: Boolean(item.hasError),
      interrupted: item.status === 'interrupted' || item.status === 'aborted' || item.partial,
      preview: item.userPrompt || item.conversationTitle || `运行 ${item.runId}`,
      estimatedCostUsd: itemCost,
      createdAt: item.startedAt,
    };
  });

  const byModel = Array.from(modelAgg.values())
    .map((m) => {
      const rate = resolveModelPricing(m.model, customPricing);
      return {
        ...m,
        estimatedCostUsd: estimateCostUsd(m.inputTokens, m.outputTokens, rate),
        inputPer1M: rate.inputPer1M,
        outputPer1M: rate.outputPer1M,
        isCustomRate: rate.isCustom,
        isDefaultFallback: rate.isDefaultFallback,
      };
    })
    .sort((a, b) => b.totalTokens - a.totalTokens);

  const daily = Array.from(dailyAgg.values()).sort((a, b) => a.date.localeCompare(b.date));

  return {
    summary: {
      totalRuns,
      totalConversations: convSet.size,
      totalInputTokens,
      totalOutputTokens,
      totalTokens,
      totalDurationMs,
      avgDurationMs: totalRuns > 0 ? Math.round(totalDurationMs / totalRuns) : 0,
      totalToolCalls,
      estimatedCostUsd,
    },
    byModel,
    daily,
    records,
    usdToCny: DEFAULT_USD_TO_CNY,
    pricingVersion,
  };
}

function buildWorkspaceUsageDashboard(
  rows: WorkspaceUsageSummaryRow[],
  customPricing: Record<string, ModelPricingRate>,
  pricingVersion: number
) {
  let totalRuns = 0;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let totalTokens = 0;
  let totalDurationMs = 0;
  let estimatedCostUsd = 0;

  const modelAgg = new Map<
    string,
    {
      model: string;
      runs: number;
      inputTokens: number;
      outputTokens: number;
      totalTokens: number;
      estimatedCostUsd: number;
    }
  >();
  const dailyAgg = new Map<
    string,
    {
      date: string;
      runs: number;
      inputTokens: number;
      outputTokens: number;
      totalTokens: number;
      estimatedCostUsd: number;
    }
  >();

  for (const row of rows) {
    const modelName = row.model || 'unknown';
    const pricing = resolveModelPricing(modelName, customPricing);
    const rowCost =
      row.estimatedCostUsd !== null && row.estimatedCostUsd !== undefined
        ? Number(row.estimatedCostUsd)
        : estimateCostUsd(row.inputTokens, row.outputTokens, pricing);

    totalRuns += row.runCount;
    totalInputTokens += row.inputTokens;
    totalOutputTokens += row.outputTokens;
    totalTokens += row.totalTokens;
    totalDurationMs += row.durationMs ?? 0;
    estimatedCostUsd += rowCost;

    const m = modelAgg.get(modelName) ?? {
      model: modelName,
      runs: 0,
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      estimatedCostUsd: 0,
    };
    m.runs += row.runCount;
    m.inputTokens += row.inputTokens;
    m.outputTokens += row.outputTokens;
    m.totalTokens += row.totalTokens;
    m.estimatedCostUsd += rowCost;
    modelAgg.set(modelName, m);

    const d = dailyAgg.get(row.dateUtc) ?? {
      date: row.dateUtc,
      runs: 0,
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      estimatedCostUsd: 0,
    };
    d.runs += row.runCount;
    d.inputTokens += row.inputTokens;
    d.outputTokens += row.outputTokens;
    d.totalTokens += row.totalTokens;
    d.estimatedCostUsd += rowCost;
    dailyAgg.set(row.dateUtc, d);
  }

  const byModel = Array.from(modelAgg.values())
    .map((m) => {
      const rate = resolveModelPricing(m.model, customPricing);
      return {
        model: m.model,
        runs: m.runs,
        inputTokens: m.inputTokens,
        outputTokens: m.outputTokens,
        totalTokens: m.totalTokens,
        estimatedCostUsd: m.estimatedCostUsd,
        inputPer1M: rate.inputPer1M,
        outputPer1M: rate.outputPer1M,
        isCustomRate: rate.isCustom,
        isDefaultFallback: rate.isDefaultFallback,
      };
    })
    .sort((a, b) => b.totalTokens - a.totalTokens);

  const daily = Array.from(dailyAgg.values()).sort((a, b) => a.date.localeCompare(b.date));

  return {
    summary: {
      totalRuns,
      totalConversations: 0,
      totalInputTokens,
      totalOutputTokens,
      totalTokens,
      totalDurationMs,
      avgDurationMs: totalRuns > 0 ? Math.round(totalDurationMs / totalRuns) : 0,
      totalToolCalls: 0,
      estimatedCostUsd,
    },
    byModel,
    daily,
    // 工作区级汇总禁止返回跨用户的会话/对话明细记录
    records: [] as never[],
    usdToCny: DEFAULT_USD_TO_CNY,
    pricingVersion,
  };
}

/**
 * R08: /api/linggo/config (GET, PUT, POST)
 */
export function createConfigHandlers<TExtras = Record<string, unknown>>(
  options: ConfigHandlersOptions<TExtras>
) {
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

export interface UsageHandlersOptions<TExtras = Record<string, unknown>> {
  resolveContext?: LingGoContextResolver<TExtras>;
  store?: LingGoProductionStore;
  onAuditEvent?: LingGoAuditCallback;
}

/**
 * R09: /api/linggo/usage (GET, PUT)
 * - GET 默认本人当前工作区（view=self），禁用无边界 view=all
 * - view=workspace 仅返回工作区按 UTC 日期与模型聚合汇总，dashboard.records 严格为空数组 []
 * - GET 同时返回 legacy 字段（items / summary）与统一 dashboard 结构，对齐 LingGoSettingsModal
 * - PUT 同时兼容 { rates, version } 与单模型 { model, inputPer1M, outputPer1M, version? }
 */
export function createUsageHandlers<TExtras = Record<string, unknown>>(
  options: UsageHandlersOptions<TExtras>
) {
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

      const dateRange = resolveDateRangeFromQuery(url);
      const ratesRecord = scoped.getKvSetting
        ? await scoped.getKvSetting(WORKSPACE_RATES_SETTING_KEY)
        : null;
      const customPricing = parseCustomPricingMap(ratesRecord?.value);
      const pricingVersion = ratesRecord?.version ?? 0;

      if (view === 'workspace') {
        await assertPermission(ctx, 'agent:usage:read_workspace');
        if (!scoped.getWorkspaceUsageSummary) {
          throw new LingGoHttpError('SERVICE_UNAVAILABLE', '当前存储未实现工作区用量汇总', 503);
        }
        const rows = await scoped.getWorkspaceUsageSummary(dateRange);
        const dashboard = buildWorkspaceUsageDashboard(rows, customPricing, pricingVersion);
        return Response.json(
          {
            ok: true,
            requestId,
            scopeId: ctx.scopeId,
            view: 'workspace',
            timezone: 'UTC',
            summary: rows,
            dashboard,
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
      const items = await scoped.getSelfUsage({ limit: 50, ...dateRange });
      const dashboard = buildSelfUsageDashboard(items, customPricing, pricingVersion, ctx.scopeId);
      return Response.json(
        {
          ok: true,
          requestId,
          scopeId: ctx.scopeId,
          view: 'self',
          timezone: 'UTC',
          items,
          dashboard,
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

      let nextRates: Record<string, ModelPricingRate>;
      let expectedVersion =
        typeof body.version === 'number' && Number.isInteger(body.version) && body.version >= 0
          ? body.version
          : undefined;

      if (body.rates !== undefined) {
        if (!body.rates || typeof body.rates !== 'object' || Array.isArray(body.rates)) {
          throw new LingGoHttpError('BAD_REQUEST', 'rates 必须是模型费率映射对象', 400);
        }
        nextRates = body.rates as Record<string, ModelPricingRate>;
      } else if (typeof body.model === 'string' && body.model.trim()) {
        const modelName = body.model.trim();
        const existingRecord = scoped.getKvSetting
          ? await scoped.getKvSetting(WORKSPACE_RATES_SETTING_KEY)
          : null;
        if (expectedVersion === undefined && existingRecord) {
          expectedVersion = existingRecord.version;
        }
        const merged = parseCustomPricingMap(existingRecord?.value);
        if (body.inputPer1M === null || body.outputPer1M === null) {
          delete merged[modelName];
        } else {
          if (
            typeof body.inputPer1M !== 'number' ||
            !Number.isFinite(body.inputPer1M) ||
            body.inputPer1M < 0 ||
            typeof body.outputPer1M !== 'number' ||
            !Number.isFinite(body.outputPer1M) ||
            body.outputPer1M < 0
          ) {
            throw new LingGoHttpError(
              'BAD_REQUEST',
              'inputPer1M 与 outputPer1M 必须是非负有限数字或 null',
              400
            );
          }
          merged[modelName] = {
            inputPer1M: body.inputPer1M,
            outputPer1M: body.outputPer1M,
          };
        }
        nextRates = merged;
      } else {
        throw new LingGoHttpError(
          'BAD_REQUEST',
          '请提供 rates 对象或单模型 { model, inputPer1M, outputPer1M }',
          400
        );
      }

      const saved = await scoped.putKvSetting(
        WORKSPACE_RATES_SETTING_KEY,
        JSON.stringify(nextRates),
        expectedVersion
      );

      await options.onAuditEvent?.({
        actorSub: ctx.actor.sub,
        scopeId: ctx.scopeId,
        event: 'usage.rates_updated',
        requestId,
        at: new Date().toISOString(),
        summary: { version: saved.version, modelCount: Object.keys(nextRates).length },
      });

      return Response.json(
        {
          ok: true,
          requestId,
          scopeId: ctx.scopeId,
          version: saved.version,
          rates: nextRates,
        },
        { headers: { 'x-linggo-request-id': requestId } }
      );
    } catch (err) {
      return toErrorJsonResponse(err, requestId);
    }
  }

  return { GET, PUT };
}
