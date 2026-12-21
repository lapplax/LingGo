import { createConversationsHandlers } from '@linggo/server/index';
import { resolveHostContext } from '@/lib/host-auth';
import { mysqlLingGoStore } from '@/lib/linggo-adapter/mysql-store';

export const { GET, POST } = createConversationsHandlers({
  resolveContext: resolveHostContext,
  store: mysqlLingGoStore,
  getModelStatus: () => ({
    configured: true,
    missing: [],
    model: 'mock-v17',
    visionEnabled: false,
    source: 'database',
  }),
});
