import { createConversationRewindHandler } from '@linggo/server/index';
import { resolveHostContext } from '@/lib/host-auth';
import { ensureStartupRecoveryOnce } from '@/lib/linggo-adapter/config';
import { mysqlLingGoStore } from '@/lib/linggo-adapter/mysql-store';

const handlers = createConversationRewindHandler({
  resolveContext: resolveHostContext,
  store: mysqlLingGoStore,
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  await ensureStartupRecoveryOnce();
  return handlers.POST(request, context);
}
