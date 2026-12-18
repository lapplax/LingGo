import { NextResponse } from 'next/server';
import { linggoStore } from '@/lib/linggo-adapter/store';
import { LINGGO_TOOLS } from '@/lib/linggo-adapter/tools';

export const dynamic = 'force-dynamic';

export async function GET() {
  const conversations = linggoStore.listConversations(1);
  const notes = linggoStore.listDemoNotes();
  return NextResponse.json({
    ok: true,
    storage: 'SQLite (demo/.data/linggo-demo.sqlite)',
    conversationCount: conversations.length,
    notes,
    tools: LINGGO_TOOLS.map((t) => ({
      name: t.name,
      title: t.title,
      risk: t.risk,
      description: t.description,
    })),
  });
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { title?: string; content?: string };
  const title = String(body.title || '').trim() || '展厅测试备忘';
  const content = String(body.content || '').trim() || `写入于 ${new Date().toLocaleString('zh-CN')}`;
  const note = linggoStore.addDemoNote(title, content);
  return NextResponse.json({ ok: true, note });
}
