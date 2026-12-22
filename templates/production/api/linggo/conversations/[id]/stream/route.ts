import { createConversationStreamHandler } from '@/lib/linggo-server';
import { resolveHostLingGoContext } from '@/lib/linggo-adapter/context';
import { hostLingGoStore } from '@/lib/linggo-adapter/store';

export const { GET } = createConversationStreamHandler({
  resolveContext: resolveHostLingGoContext,
  store: hostLingGoStore,
});
