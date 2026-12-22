import { createConversationDetailHandlers } from '@/lib/linggo-server';
import { resolveHostLingGoContext } from '@/lib/linggo-adapter/context';
import { hostLingGoStore } from '@/lib/linggo-adapter/store';

export const { GET, DELETE } = createConversationDetailHandlers({
  resolveContext: resolveHostLingGoContext,
  store: hostLingGoStore,
});
