import { NextResponse } from 'next/server';
import { linggoStore } from '@/lib/linggo-adapter/store';

export const dynamic = 'force-dynamic';

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const convId = Number(id);
  const body = (await req.json().catch(() => ({}))) as { messageId?: number };
  const result = linggoStore.rewindFromMessage(convId, Number(body.messageId));
  if (!result) {
    return NextResponse.json({ ok: false, message: '未找到可撤回的消息' }, { status: 404 });
  }
  return NextResponse.json({
    ok: true,
    messages: linggoStore.getSerializedMessages(convId),
    restored: {
      content: result.restoredContent,
      attachments: result.restoredAttachments,
    },
  });
}
