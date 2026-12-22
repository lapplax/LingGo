import {
  LingGoHttpError,
  createRequestId,
  type LingGoRequestContext,
} from '@/lib/linggo-server';

/**
 * 宿主身份与权限解析模板（owned，请替换为真实登录态与 RBAC 校验）。
 * 规则：
 * - 未登录必须抛 401 UNAUTHORIZED
 * - 无工作区权限或权限不足必须抛 403 FORBIDDEN
 * - 严禁信任客户端传入的 actor / userId / role
 * - 严禁在生产环境留存测试后门 Cookie / Header
 */
export async function resolveHostLingGoContext(
  request: Request,
  requestedScopeId: string | null
): Promise<LingGoRequestContext> {
  const requestId = createRequestId(request);
  void requestedScopeId;
  throw new LingGoHttpError(
    'UNAUTHORIZED',
    `[${requestId}] 请在 src/lib/linggo-adapter/context.ts 中接入宿主真实登录态与权限系统`,
    401
  );
}
