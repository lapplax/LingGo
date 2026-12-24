import type {
  LingGoExecutionMiddleware,
  LingGoToolMiddlewareContext,
} from './types';

/**
 * 极简洋葱模型中间件组合器：
 * - before（await next() 之前）在状态认领与真实写操作前运行
 * - after（await next() 之后）可读取 mwCtx.result 并向 mwCtx.extraReceipt 注入扩展回执
 */
export async function composeExecutionMiddlewares<TExtras = Record<string, unknown>>(
  middlewares: ReadonlyArray<LingGoExecutionMiddleware<TExtras>> | undefined,
  mwCtx: LingGoToolMiddlewareContext<TExtras>,
  coreHandler: () => Promise<void>
): Promise<void> {
  if (!middlewares || middlewares.length === 0) {
    await coreHandler();
    return;
  }

  let currentIndex = -1;
  async function dispatch(index: number): Promise<void> {
    if (index <= currentIndex) {
      throw new Error('中间件禁止重复调用 next()');
    }
    currentIndex = index;
    if (index >= middlewares!.length) {
      await coreHandler();
      return;
    }
    const fn = middlewares![index];
    await fn(mwCtx, () => dispatch(index + 1));
  }

  await dispatch(0);
}
