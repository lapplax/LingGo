import { NextResponse } from 'next/server';
import { linggoConfigService } from '@/lib/linggo-adapter/config';
import { linggoStore } from '@/lib/linggo-adapter/store';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const url = new URL(req.url);
  const scopeId = Number(url.searchParams.get('siteId')) || 1;
  const config = await linggoConfigService.getAgentConfigStatus();
  const conversations = linggoStore.listConversations(scopeId);
  return NextResponse.json({
    ok: true,
    dbConfigured: linggoStore.isAvailable(),
    config,
    conversations,
  });
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    siteId?: number;
    lastPath?: string;
    title?: string;
  };
  const conversation = linggoStore.createConversation({
    scopeId: Number(body.siteId) || 1,
    lastPath: typeof body.lastPath === 'string' ? body.lastPath : '/',
    title: typeof body.title === 'string' ? body.title : undefined,
  });
  return NextResponse.json({ ok: true, conversation });
}
