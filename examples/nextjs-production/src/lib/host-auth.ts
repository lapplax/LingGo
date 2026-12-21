import {
  LingGoHttpError,
  createRequestId,
  type LingGoPermission,
  type LingGoRequestContext,
} from '@linggo/server/index';

interface TestWorkspaceGrant {
  /** 外部请求可传入的工作区简称或数字字符串，如 "tg", "TG", "0", "1", "01" */
  externalScopeId: string;
  /** 全库唯一、稳定的内部工作区键（不同租户的同名 "tg" 解析出不同值） */
  internalScopeId: string;
  permissions: Set<LingGoPermission>;
}

interface TestUserRecord {
  sub: string;
  name: string;
  tenantId: string;
  defaultExternalScopeId: string | null;
  expired?: boolean;
  grants: TestWorkspaceGrant[];
}

const ALL_USER_PERMS: LingGoPermission[] = [
  'agent:use',
  'agent:chat',
  'agent:conversation:delete',
  'agent:usage:read_self',
  'agent:tool:execute',
];

const READONLY_PERMS: LingGoPermission[] = ['agent:use', 'agent:usage:read_self'];

const ADMIN_PERMS: LingGoPermission[] = [
  ...ALL_USER_PERMS,
  'agent:config:read',
  'agent:config:write',
  'agent:config:test',
  'agent:usage:read_workspace',
  'agent:usage:write_rates',
];

/**
 * 隔离测试环境账号矩阵（仅 LINGGO_ENABLE_TEST_AUTH=1 时启用）：
 * - alice（甲，租户 t1）：tg 全权、sg 只读、0 与 1 与 "01" 与 "TG" 独立隔离，默认选中 1
 * - bob（乙，租户 t1）：tg 全权（与甲同空间，互不可见）
 * - admin（丙，租户 t1）：tg 管理员（含配置与团队汇总权限）
 * - tenant2-alice（租户 t2）：同样拥有简称 "tg"，但解析为 t2:tg，与 t1:tg 完全隔离
 * - no-access：已登录但无任何工作区权限
 * - expired：已过期会话（返回 401）
 */
const TEST_SESSIONS: Record<string, TestUserRecord> = {
  'sess-alice': {
    sub: 't1:user-alice',
    name: '甲（Alice）',
    tenantId: 't1',
    defaultExternalScopeId: '1',
    grants: [
      { externalScopeId: 'tg', internalScopeId: 't1:tg', permissions: new Set(ALL_USER_PERMS) },
      { externalScopeId: 'TG', internalScopeId: 't1:TG', permissions: new Set(ALL_USER_PERMS) },
      { externalScopeId: 'sg', internalScopeId: 't1:sg', permissions: new Set(READONLY_PERMS) },
      { externalScopeId: '0', internalScopeId: 't1:0', permissions: new Set(ALL_USER_PERMS) },
      { externalScopeId: '1', internalScopeId: 't1:1', permissions: new Set(ALL_USER_PERMS) },
      { externalScopeId: '01', internalScopeId: 't1:01', permissions: new Set(ALL_USER_PERMS) },
    ],
  },
  'sess-bob': {
    sub: 't1:user-bob',
    name: '乙（Bob）',
    tenantId: 't1',
    defaultExternalScopeId: 'tg',
    grants: [
      { externalScopeId: 'tg', internalScopeId: 't1:tg', permissions: new Set(ALL_USER_PERMS) },
    ],
  },
  'sess-admin': {
    sub: 't1:user-admin',
    name: '丙（Admin）',
    tenantId: 't1',
    defaultExternalScopeId: 'tg',
    grants: [
      { externalScopeId: 'tg', internalScopeId: 't1:tg', permissions: new Set(ADMIN_PERMS) },
    ],
  },
  'sess-t2-alice': {
    sub: 't2:user-alice',
    name: '租户2-甲',
    tenantId: 't2',
    defaultExternalScopeId: 'tg',
    grants: [
      { externalScopeId: 'tg', internalScopeId: 't2:tg', permissions: new Set(ALL_USER_PERMS) },
    ],
  },
  'sess-no-access': {
    sub: 't1:user-none',
    name: '无权用户',
    tenantId: 't1',
    defaultExternalScopeId: null,
    grants: [],
  },
  'sess-expired': {
    sub: 't1:user-expired',
    name: '过期用户',
    tenantId: 't1',
    defaultExternalScopeId: 'tg',
    expired: true,
    grants: [],
  },
};

function readCookie(request: Request, name: string): string | null {
  const cookieHeader = request.headers.get('cookie') || '';
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export async function resolveHostContext(
  request: Request,
  requestedScopeId: string | null
): Promise<LingGoRequestContext> {
  if (process.env.LINGGO_ENABLE_TEST_AUTH !== '1') {
    throw new LingGoHttpError(
      'SERVICE_UNAVAILABLE',
      '宿主服务端鉴权未接入，且测试身份入口未开启',
      503
    );
  }

  const token =
    readCookie(request, 'linggo_test_session') ||
    request.headers.get('x-linggo-test-session')?.trim() ||
    null;

  if (!token) {
    throw new LingGoHttpError('UNAUTHENTICATED', '请先登录', 401);
  }

  const user = TEST_SESSIONS[token];
  if (!user || user.expired) {
    throw new LingGoHttpError('UNAUTHENTICATED', '登录会话无效或已过期', 401);
  }

  const targetExternal = requestedScopeId ?? user.defaultExternalScopeId;
  if (targetExternal === null) {
    throw new LingGoHttpError('FORBIDDEN', '当前账号未分配可用工作区', 403);
  }

  const grant = user.grants.find((g) => g.externalScopeId === targetExternal);
  if (!grant) {
    throw new LingGoHttpError('FORBIDDEN', '无权访问目标工作区', 403);
  }

  return {
    requestId: createRequestId(request),
    actor: {
      sub: user.sub,
      name: user.name,
      role: grant.permissions.has('agent:config:write') ? 'admin' : 'member',
    },
    scopeId: grant.internalScopeId,
    requestedScopeId,
    can(permission) {
      return grant.permissions.has(permission);
    },
  };
}
