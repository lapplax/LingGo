import { LingGoHttpError } from './errors';

export const MAX_BIZ_OP_KEY_LENGTH = 128;
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;

/**
 * 校验宿主服务端生成的业务操作防重键（bizOpKey）：
 * - 拒绝缺失、空串、纯空白、首尾空白、控制字符或超 128 字符
 * - 绝不截断、绝不回退为 operationId
 */
export function validateBizOpKey(raw: unknown): string {
  if (typeof raw !== 'string' || raw.length === 0) {
    throw new LingGoHttpError('BAD_REQUEST', '宿主未生成有效的业务操作防重键（bizOpKey）', 400);
  }
  if (raw !== raw.trim()) {
    throw new LingGoHttpError('BAD_REQUEST', '业务操作防重键（bizOpKey）不能包含首尾空白', 400);
  }
  if (CONTROL_CHAR_RE.test(raw)) {
    throw new LingGoHttpError('BAD_REQUEST', '业务操作防重键（bizOpKey）包含非法控制字符', 400);
  }
  if (raw.length > MAX_BIZ_OP_KEY_LENGTH) {
    throw new LingGoHttpError(
      'BAD_REQUEST',
      `业务操作防重键（bizOpKey）长度不能超过 ${MAX_BIZ_OP_KEY_LENGTH} 个字符`,
      400
    );
  }
  return raw;
}
