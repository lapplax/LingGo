import { NextResponse } from 'next/server';
import { demoOwner, linggoStore } from '@/lib/linggo-adapter/store';
import { abortActiveRun } from '@/lib/linggo-core';

export const dynamic = 'force-dynamic';

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const conv = linggoStore.getConversation(Number(id));
  if (!conv) return NextResponse.json({ ok: false, message: '对话不存在' }, { status: 404 });
  const stopped = abortActiveRun(conv.id, demoOwner, conv.scopeId);
  return NextResponse.json({ ok: true, stopped });
}
