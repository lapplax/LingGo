import { createConversationDetailHandlers } from '@linggo/server/index';
import { resolveHostContext } from '@/lib/host-auth';
import { mysqlLingGoStore } from '@/lib/linggo-adapter/mysql-store';

export const { GET } = createConversationDetailHandlers({
  resolveContext: resolveHostContext,
  store: mysqlLingGoStore,
});
