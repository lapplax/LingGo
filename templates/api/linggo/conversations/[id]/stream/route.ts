import { demoOwner, linggoStore } from '@/lib/linggo-adapter/store';
import { createRunNdjsonResponse, getActiveRun } from '@/lib/linggo-core';

export const dynamic = 'force-dynamic';

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const convId = Number(id);
  const conv = linggoStore.getConversation(convId);
  if (!conv) return Response.json({ ok: false, message: '对话不存在' }, { status: 404 });
  const run = getActiveRun(convId, demoOwner, conv.scopeId, { includeRecentlyFinished: true });
  if (!run) {
    return new Response(null, { status: 204 });
  }
  return createRunNdjsonResponse(run, req.signal);
}
