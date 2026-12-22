import { createChatHandler } from '@/lib/linggo-server';
import { resolveHostLingGoContext } from '@/lib/linggo-adapter/context';
import { hostLingGoStore } from '@/lib/linggo-adapter/store';
import { getHostLingGoTools } from '@/lib/linggo-adapter/tools';

export const { POST } = createChatHandler({
  resolveContext: resolveHostLingGoContext,
  store: hostLingGoStore,
  tools: getHostLingGoTools(),
  async generateReply({ userContent, onTextDelta }) {
    const reply = `收到：${userContent}`;
    onTextDelta(reply);
    return { content: reply, model: process.env.LINGGO_DEFAULT_MODEL || 'gpt-4o-mini' };
  },
});
