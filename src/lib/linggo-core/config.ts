import type {
  AgentConfigAdminView,
  AgentConfigStatus,
  AgentRuntimeConfig,
  LingGoConfigStoreAdapter,
} from './types';

export const AGENT_CONFIG_SETTING_KEY = '__private.admin_agent_config';
export const AGENT_CLIENT_NAME =
  process.env.AI_CLIENT_NAME?.trim() || 'pi-coding-agent';

export function buildAgentGatewayHeaders(
  apiKey: string,
  extra?: Record<string, string>
): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
    'User-Agent': `${AGENT_CLIENT_NAME}/1.0`,
    originator: AGENT_CLIENT_NAME,
    'X-Title': AGENT_CLIENT_NAME,
    ...(extra ?? {}),
  };
}

interface StoredAgentConfig {
  apiBaseUrl?: string;
  apiKey?: string;
  model?: string;
  visionEnabled?: boolean;
}

export function resolveResponsesEndpointUrl(rawBaseUrl: string): string {
  const trimmed = rawBaseUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  return trimmed.endsWith('/responses') ? trimmed : `${trimmed}/responses`;
}

export function maskApiKey(key: string): string | null {
  const trimmed = key.trim();
  if (!trimmed) return null;
  if (trimmed.length <= 8) return '****';
  return `${trimmed.slice(0, 4)}****${trimmed.slice(-4)}`;
}

interface ResolvedConfigBundle {
  apiBaseUrl: string;
  apiKey: string;
  model: string;
  visionEnabled: boolean;
  source: 'database' | 'env' | 'mixed' | 'none';
  missing: string[];
}

export function createAgentConfigService(store: LingGoConfigStoreAdapter) {
  async function readStoredAgentConfig(): Promise<StoredAgentConfig | null> {
    if (!store.isAvailable()) return null;

    try {
      const rawValue = await store.readRawConfig();
      if (!rawValue) return null;
      const parsed: unknown = JSON.parse(rawValue);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return null;
      }
      const rec = parsed as Record<string, unknown>;
      return {
        apiBaseUrl: typeof rec.apiBaseUrl === 'string' ? rec.apiBaseUrl.trim() : undefined,
        apiKey: typeof rec.apiKey === 'string' ? rec.apiKey.trim() : undefined,
        model: typeof rec.model === 'string' ? rec.model.trim() : undefined,
        visionEnabled:
          typeof rec.visionEnabled === 'boolean' ? rec.visionEnabled : undefined,
      };
    } catch {
      return null;
    }
  }

  async function resolveEffectiveConfig(): Promise<ResolvedConfigBundle> {
    const stored = await readStoredAgentConfig();

    const envBaseUrl = process.env.AI_API_BASE_URL?.trim() || '';
    const envApiKey = process.env.AI_API_KEY?.trim() || '';
    const envModel = process.env.AI_MODEL?.trim() || '';
    const envVision =
      process.env.AI_VISION_ENABLED?.trim().toLowerCase() !== 'false';

    const dbBaseUrl = stored?.apiBaseUrl || '';
    const dbApiKey = stored?.apiKey || '';
    const dbModel = stored?.model || '';

    const apiBaseUrl = dbBaseUrl || envBaseUrl;
    const apiKey = dbApiKey || envApiKey;
    const model = dbModel || envModel;
    const visionEnabled =
      typeof stored?.visionEnabled === 'boolean' ? stored.visionEnabled : envVision;

    const usedDb = Boolean(dbBaseUrl || dbApiKey || dbModel);
    const usedEnv = Boolean(
      (!dbBaseUrl && envBaseUrl) || (!dbApiKey && envApiKey) || (!dbModel && envModel)
    );
    const source: ResolvedConfigBundle['source'] =
      usedDb && usedEnv
        ? 'mixed'
        : usedDb
          ? 'database'
          : usedEnv
            ? 'env'
            : 'none';

    const missing: string[] = [];
    if (!apiBaseUrl) missing.push('AI_API_BASE_URL');
    if (!apiKey) missing.push('AI_API_KEY');
    if (!model) missing.push('AI_MODEL');

    return {
      apiBaseUrl,
      apiKey,
      model,
      visionEnabled,
      source,
      missing,
    };
  }

  async function getAgentConfigStatus(): Promise<AgentConfigStatus> {
    const resolved = await resolveEffectiveConfig();
    return {
      configured: resolved.missing.length === 0,
      missing: resolved.missing,
      model: resolved.model || null,
      visionEnabled: resolved.visionEnabled,
      source: resolved.source,
    };
  }

  async function getAgentConfigForAdmin(): Promise<AgentConfigAdminView> {
    const resolved = await resolveEffectiveConfig();
    return {
      apiBaseUrl: resolved.apiBaseUrl,
      model: resolved.model,
      visionEnabled: resolved.visionEnabled,
      hasApiKey: Boolean(resolved.apiKey),
      apiKeyMasked: maskApiKey(resolved.apiKey),
      source: resolved.source,
      configured: resolved.missing.length === 0,
      missing: resolved.missing,
    };
  }

  async function getAgentRuntimeConfig(): Promise<AgentRuntimeConfig> {
    const resolved = await resolveEffectiveConfig();
    if (resolved.missing.length > 0) {
      throw new Error(
        `尚未完成 AI 平台配置，请点击右上角「模型配置」填写（缺失：${resolved.missing.join('、')}）`
      );
    }

    return {
      responsesUrl: resolveResponsesEndpointUrl(resolved.apiBaseUrl),
      apiKey: resolved.apiKey,
      model: resolved.model,
      visionEnabled: resolved.visionEnabled,
    };
  }

  async function saveAgentConfigToDb(input: {
    apiBaseUrl: string;
    apiKey?: string;
    model: string;
    visionEnabled: boolean;
    clearApiKey?: boolean;
  }): Promise<AgentConfigAdminView> {
    if (!store.isAvailable()) {
      throw new Error('数据库客户端不可用，无法保存配置。');
    }

    const existing = await readStoredAgentConfig();
    const trimmedKey = input.apiKey?.trim() || '';
    const nextApiKey = input.clearApiKey
      ? undefined
      : trimmedKey || existing?.apiKey || undefined;

    const payload: StoredAgentConfig = {
      apiBaseUrl: input.apiBaseUrl.trim().replace(/\/+$/, ''),
      ...(nextApiKey ? { apiKey: nextApiKey } : {}),
      model: input.model.trim(),
      visionEnabled: input.visionEnabled,
    };

    await store.writeRawConfig(JSON.stringify(payload));
    return getAgentConfigForAdmin();
  }

  async function testAgentConnection(input?: {
    apiBaseUrl?: string;
    apiKey?: string;
    model?: string;
  }): Promise<{ ok: boolean; latencyMs: number; message: string }> {
    const resolved = await resolveEffectiveConfig();
    const baseUrl = input?.apiBaseUrl?.trim() || resolved.apiBaseUrl;
    const apiKey = input?.apiKey?.trim() || resolved.apiKey;
    const model = input?.model?.trim() || resolved.model;

    if (!baseUrl || !apiKey || !model) {
      return {
        ok: false,
        latencyMs: 0,
        message: '请先填写完整的 API Base URL、API Key 和模型名称后再测试。',
      };
    }

    const responsesUrl = resolveResponsesEndpointUrl(baseUrl);
    const startedAt = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort(new Error('连接测试超时（15 秒）'));
    }, 15_000);

    try {
      const res = await fetch(responsesUrl, {
        method: 'POST',
        headers: buildAgentGatewayHeaders(apiKey),
        body: JSON.stringify({
          model,
          input: 'ping',
          max_output_tokens: 16,
          stream: false,
          store: false,
        }),
        signal: controller.signal,
      });

      const latencyMs = Date.now() - startedAt;
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        let detail = errText.slice(0, 300);
        try {
          const parsed = JSON.parse(errText) as {
            error?: { message?: string };
            message?: string;
          };
          detail = parsed.error?.message || parsed.message || detail;
        } catch {
          // keep raw snippet
        }
        return {
          ok: false,
          latencyMs,
          message: `网关返回 HTTP ${res.status}：${detail || res.statusText}`,
        };
      }

      return {
        ok: true,
        latencyMs,
        message: `连接成功（模型 ${model} 响应正常，耗时 ${latencyMs} ms）`,
      };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - startedAt,
        message:
          err instanceof Error ? err.message : '连接测试失败，请检查地址与网络。',
      };
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    getAgentConfigStatus,
    getAgentConfigForAdmin,
    getAgentRuntimeConfig,
    saveAgentConfigToDb,
    testAgentConnection,
  };
}
