import { createConversationsHandlers } from '@linggo/server/index';
import { resolveHostContext } from '@/lib/host-auth';
import {
  ensureStartupRecoveryOnce,
  getProductionModelStatus,
} from '@/lib/linggo-adapter/config';
import { mysqlLingGoStore } from '@/lib/linggo-adapter/mysql-store';

const handlers = createConversationsHandlers({
  resolveContext: resolveHostContext,
  store: mysqlLingGoStore,
  getModelStatus: getProductionModelStatus,
});

export async function GET(request: Request) {
  await ensureStartupRecoveryOnce();
  return handlers.GET(request);
}

export async function POST(request: Request) {
  await ensureStartupRecoveryOnce();
  return handlers.POST(request);
}
