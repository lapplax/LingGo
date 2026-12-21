/**
 * 工作区标识（scopeId / 兼容旧 siteId）规范化纯函数。
 * 零服务端依赖，由前端挂载组件（core）与服务端（linggo-server）共用。
 */

export const MAX_SCOPE_ID_LENGTH = 64;

export type ScopeIdErrorCode = 'INVALID_SCOPE_ID' | 'SCOPE_ID_CONFLICT';

export type NormalizeScopeIdResult =
  | { ok: true; value: string }
  | { ok: false; code: 'INVALID_SCOPE_ID'; message: string };

export type ResolveRequestedScopeIdResult =
  | { ok: true; provided: boolean; scopeId: string | null }
  | { ok: false; code: ScopeIdErrorCode; message: string };

// 禁止 ASCII 控制字符（含 NUL）
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;

/**
 * 将工作区标识规范化为非空字符串：
 * - 数字：仅接受非负安全整数（0, 1, ...），转为十进制字符串（0 -> "0", 1 -> "1"）
 * - 字符串：拒绝空串、首尾空白、控制字符及超长值；保留前导零（"01"）与大小写（"TG" !== "tg"）
 */
export function normalizeScopeId(
  raw: unknown,
  maxLength = MAX_SCOPE_ID_LENGTH
): NormalizeScopeIdResult {
  if (typeof raw === 'number') {
    if (!Number.isSafeInteger(raw) || raw < 0) {
      return {
        ok: false,
        code: 'INVALID_SCOPE_ID',
        message: '工作区数字标识必须是非负安全整数',
      };
    }
    const str = String(raw);
    if (str.length > maxLength) {
      return {
        ok: false,
        code: 'INVALID_SCOPE_ID',
        message: `工作区标识长度不能超过 ${maxLength} 个字符`,
      };
    }
    return { ok: true, value: str };
  }

  if (typeof raw === 'string') {
    if (raw.length === 0) {
      return {
        ok: false,
        code: 'INVALID_SCOPE_ID',
        message: '工作区标识不能为空字符串',
      };
    }
    if (raw !== raw.trim()) {
      return {
        ok: false,
        code: 'INVALID_SCOPE_ID',
        message: '工作区标识不能包含首尾空白',
      };
    }
    if (CONTROL_CHAR_RE.test(raw)) {
      return {
        ok: false,
        code: 'INVALID_SCOPE_ID',
        message: '工作区标识包含非法控制字符',
      };
    }
    if (raw.length > maxLength) {
      return {
        ok: false,
        code: 'INVALID_SCOPE_ID',
        message: `工作区标识长度不能超过 ${maxLength} 个字符`,
      };
    }
    return { ok: true, value: raw };
  }

  return {
    ok: false,
    code: 'INVALID_SCOPE_ID',
    message: '工作区标识必须是字符串或非负安全整数',
  };
}

export function parseScopeIdOrThrow(
  raw: unknown,
  maxLength = MAX_SCOPE_ID_LENGTH
): string {
  const res = normalizeScopeId(raw, maxLength);
  if (!res.ok) {
    throw new Error(res.message);
  }
  return res.value;
}

export interface ScopeIdInputSource {
  source: string;
  values: unknown[];
}

/**
 * 统一解析来自查询参数、请求体、同名重复参数及 siteId / scopeId 别名的输入。
 * - 严格区分“未传入（undefined）”与“显式传入 0 / "0"”
 * - 传入多个值时，规范化后必须完全一致，否则返回 SCOPE_ID_CONFLICT
 * - 任何显式传入 null / 空串 / 非法类型均返回 INVALID_SCOPE_ID
 */
export function resolveRequestedScopeId(
  sources: ScopeIdInputSource[],
  maxLength = MAX_SCOPE_ID_LENGTH
): ResolveRequestedScopeIdResult {
  let resolved: string | null = null;
  let firstSource = '';
  let provided = false;

  for (const entry of sources) {
    for (const raw of entry.values) {
      if (raw === undefined) continue;
      provided = true;
      const normalized = normalizeScopeId(raw, maxLength);
      if (!normalized.ok) {
        return {
          ok: false,
          code: 'INVALID_SCOPE_ID',
          message: `${entry.source}: ${normalized.message}`,
        };
      }
      if (resolved === null) {
        resolved = normalized.value;
        firstSource = entry.source;
      } else if (resolved !== normalized.value) {
        return {
          ok: false,
          code: 'SCOPE_ID_CONFLICT',
          message: `工作区标识冲突：${firstSource}("${resolved}") 与 ${entry.source}("${normalized.value}") 不一致`,
        };
      }
    }
  }

  return { ok: true, provided, scopeId: resolved };
}
