import { createConfigHandlers } from '@/lib/linggo-server';
import {
  getHostApprovedConnections,
  onHostAuditEvent,
} from '@/lib/linggo-adapter/config';
import { resolveHostLingGoContext } from '@/lib/linggo-adapter/context';
import { hostLingGoStore } from '@/lib/linggo-adapter/store';

export const { GET, PUT, POST } = createConfigHandlers({
  resolveContext: resolveHostLingGoContext,
  store: hostLingGoStore,
  getApprovedConnections: getHostApprovedConnections,
  onAuditEvent: onHostAuditEvent,
});
