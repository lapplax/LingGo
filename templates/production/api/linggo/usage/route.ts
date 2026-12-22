import { createUsageHandlers } from '@/lib/linggo-server';
import { resolveHostLingGoContext } from '@/lib/linggo-adapter/context';
import { hostLingGoStore } from '@/lib/linggo-adapter/store';

export const { GET, PUT } = createUsageHandlers({
  resolveContext: resolveHostLingGoContext,
  store: hostLingGoStore,
});
