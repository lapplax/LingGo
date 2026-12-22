import { createConversationDetailHandlers } from '@linggo/server/index';
import { resolveHostContext } from '@/lib/host-auth';
import { ensureStartupRecoveryOnce } from '@/lib/linggo-adapter/config';
import { mysqlLingGoStore } from '@/lib/linggo-adapter/mysql-store';

const handlers = createConversationDetailHandlers({
  resolveContext: resolveHostContext,
  store: mysqlLingGoStore,
});

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  await ensureStartupRecoveryOnce();
  return handlers.GET(request, context);
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  await ensureStartupRecoveryOnce();
  return handlers.DELETE(request, context);
}
