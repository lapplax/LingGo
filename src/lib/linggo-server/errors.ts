export type LingGoErrorCode =
  | 'UNAUTHENTICATED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'BAD_REQUEST'
  | 'INVALID_SCOPE_ID'
  | 'SCOPE_ID_CONFLICT'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'SERVICE_UNAVAILABLE'
  | 'INTERNAL_ERROR';

export function errorCodeToStatus(code: LingGoErrorCode): number {
  switch (code) {
    case 'UNAUTHENTICATED':
      return 401;
    case 'FORBIDDEN':
      return 403;
    case 'NOT_FOUND':
      return 404;
    case 'BAD_REQUEST':
    case 'INVALID_SCOPE_ID':
    case 'SCOPE_ID_CONFLICT':
      return 400;
    case 'CONFLICT':
      return 409;
    case 'RATE_LIMITED':
      return 429;
    case 'SERVICE_UNAVAILABLE':
      return 503;
    case 'INTERNAL_ERROR':
    default:
      return 500;
  }
}

export class LingGoHttpError extends Error {
  readonly code: LingGoErrorCode;
  readonly status: number;

  constructor(code: LingGoErrorCode, message: string, status?: number) {
    super(message);
    this.name = 'LingGoHttpError';
    this.code = code;
    this.status = status ?? errorCodeToStatus(code);
  }
}

export interface LingGoErrorBody {
  ok: false;
  code: LingGoErrorCode;
  message: string;
  requestId: string;
}

export function toErrorJsonResponse(err: unknown, requestId: string): Response {
  if (err instanceof LingGoHttpError) {
    const body: LingGoErrorBody = {
      ok: false,
      code: err.code,
      message: err.message,
      requestId,
    };
    return Response.json(body, {
      status: err.status,
      headers: { 'x-linggo-request-id': requestId },
    });
  }

  const body: LingGoErrorBody = {
    ok: false,
    code: 'INTERNAL_ERROR',
    message: '服务内部异常，请稍后重试',
    requestId,
  };
  return Response.json(body, {
    status: 500,
    headers: { 'x-linggo-request-id': requestId },
  });
}
