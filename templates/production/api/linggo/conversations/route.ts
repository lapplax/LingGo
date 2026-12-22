import { createConversationsHandlers } from '@/lib/linggo-server';
import { getHostModelStatus } from '@/lib/linggo-adapter/config';
import { resolveHostLingGoContext } from '@/lib/linggo-adapter/context';
import { hostLingGoStore } from '@/lib/linggo-adapter/store';

export const { GET, POST } = createConversationsHandlers({
  resolveContext: resolveHostLingGoContext,
  store: hostLingGoStore,
  getModelStatus: getHostModelStatus,
});
