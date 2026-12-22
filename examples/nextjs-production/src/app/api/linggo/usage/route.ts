import { createUsageHandlers } from '@linggo/server/index';
import { resolveHostContext } from '@/lib/host-auth';
import { ensureStartupRecoveryOnce } from '@/lib/linggo-adapter/config';
import { mysqlLingGoStore } from '@/lib/linggo-adapter/mysql-store';

const handlers = createUsageHandlers({
  resolveContext: resolveHostContext,
  store: mysqlLingGoStore,
});

export async function GET(request: Request) {
  await ensureStartupRecoveryOnce();
  return handlers.GET(request);
}

export async function PUT(request: Request) {
  await ensureStartupRecoveryOnce();
  return handlers.PUT(request);
}
