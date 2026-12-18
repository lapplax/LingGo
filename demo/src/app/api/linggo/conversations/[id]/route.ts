import { NextResponse } from 'next/server';
import { getActiveRun } from '@/lib/linggo-core';
import { demoOwner, linggoStore } from '@/lib/linggo-adapter/store';

export const dynamic = 'force-dynamic';

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const convId = Number(id);
  const conv = linggoStore.getConversation(convId);
  if (!conv) {
    return NextResponse.json({ ok: false, message: '对话不存在' }, { status: 404 });
  }
  const activeRun = getActiveRun(convId, demoOwner, conv.scopeId);
  return NextResponse.json({
    ok: true,
    conversation: conv,
    messages: linggoStore.getSerializedMessages(convId),
    activeRun: activeRun
      ? {
          runId: activeRun.runId,
          startedAt: activeRun.startedAt,
          userMessageId: activeRun.userMessageId,
        }
      : null,
  });
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const convId = Number(id);
  const deleted = linggoStore.deleteConversation(convId);
  if (!deleted) {
    return NextResponse.json({ ok: false, message: '对话不存在' }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
