import { createConversationRewindHandler } from '@/lib/linggo-server';
import { resolveHostLingGoContext } from '@/lib/linggo-adapter/context';
import { hostLingGoStore } from '@/lib/linggo-adapter/store';

export const { POST } = createConversationRewindHandler({
  resolveContext: resolveHostLingGoContext,
  store: hostLingGoStore,
});
