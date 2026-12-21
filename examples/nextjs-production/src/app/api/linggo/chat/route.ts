import { createChatHandler } from '@linggo/server/index';
import { resolveHostContext } from '@/lib/host-auth';
import { mysqlLingGoStore } from '@/lib/linggo-adapter/mysql-store';

export const { POST } = createChatHandler({
  resolveContext: resolveHostContext,
  store: mysqlLingGoStore,
  async generateReply({ ctx, userContent, onTextDelta }) {
    const replyText = `[${ctx.scopeId}/${ctx.actor.sub}] 收到：${userContent}`;
    const mid = Math.max(1, Math.floor(replyText.length / 2));
    onTextDelta(replyText.slice(0, mid));
    onTextDelta(replyText.slice(mid));
    return {
      content: replyText,
      model: 'mock-v17',
      usage: {
        model: 'mock-v17',
        durationMs: 12,
        inputTokens: userContent.length,
        outputTokens: replyText.length,
        totalTokens: userContent.length + replyText.length,
        steps: 1,
      },
    };
  },
});
