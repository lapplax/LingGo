import { createConversationStopHandler } from '@/lib/linggo-server';
import { resolveHostLingGoContext } from '@/lib/linggo-adapter/context';
import { hostLingGoStore } from '@/lib/linggo-adapter/store';

export const { POST } = createConversationStopHandler({
  resolveContext: resolveHostLingGoContext,
  store: hostLingGoStore,
});
