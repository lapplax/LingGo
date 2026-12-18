import { NextResponse } from 'next/server';
import { linggoConfigService } from '@/lib/linggo-adapter/config';

export const dynamic = 'force-dynamic';

export async function GET() {
  const config = await linggoConfigService.getAgentConfigForAdmin();
  return NextResponse.json({ ok: true, config });
}

export async function PUT(req: Request) {
  try {
    const body = (await req.json()) as {
      apiBaseUrl?: string;
      apiKey?: string;
      model?: string;
      visionEnabled?: boolean;
      clearApiKey?: boolean;
    };
    const config = await linggoConfigService.saveAgentConfigToDb({
      apiBaseUrl: String(body.apiBaseUrl || ''),
      apiKey: typeof body.apiKey === 'string' ? body.apiKey : undefined,
      model: String(body.model || ''),
      visionEnabled: body.visionEnabled !== false,
      clearApiKey: body.clearApiKey === true,
    });
    return NextResponse.json({ ok: true, config });
  } catch (err) {
    return NextResponse.json(
      { ok: false, message: err instanceof Error ? err.message : '保存配置失败' },
      { status: 400 }
    );
  }
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    apiBaseUrl?: string;
    apiKey?: string;
    model?: string;
  };
  const result = await linggoConfigService.testAgentConnection(body);
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
