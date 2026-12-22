import {
  LingGoHttpError,
  type LingGoProductionStore,
  type LingGoRequestContext,
  type LingGoStoreScope,
} from '@/lib/linggo-server';

/**
 * 宿主 MySQL + Prisma 持久化适配器模板（owned）。
 * 请参考仓内 examples/nextjs-production/src/lib/linggo-adapter/mysql-store.ts
 * 接入宿主 PrismaClient，并在服务启动时调用 recoverInterruptedOnStartup()。
 */
export const hostLingGoStore: LingGoProductionStore = {
  isAvailable() {
    return false;
  },
  async recoverInterruptedOnStartup() {
    return { interruptedRuns: 0, interruptedExecutions: 0, interruptedActions: 0 };
  },
  forContext(_ctx: LingGoRequestContext): LingGoStoreScope {
    throw new LingGoHttpError(
      'SERVICE_UNAVAILABLE',
      '请在 src/lib/linggo-adapter/store.ts 中接入宿主 MySQL/Prisma 存储',
      503
    );
  },
};
