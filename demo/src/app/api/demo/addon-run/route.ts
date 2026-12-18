import { NextResponse } from 'next/server';
import { ensureDemoSamples } from '@/lib/demo-samples';
import { findLingGoTool } from '@/lib/linggo-adapter/tools';

export const dynamic = 'force-dynamic';

export async function GET() {
  const samples = await ensureDemoSamples();
  return NextResponse.json({ ok: true, samples });
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { action?: string };
  const action = String(body.action || '');
  const samples = await ensureDemoSamples();

  const tool = findLingGoTool(action);
  if (!tool) {
    return NextResponse.json({ ok: false, message: `不支持的演练动作：${action}` }, { status: 400 });
  }

  let args: Record<string, unknown> = {};
  if (action === 'image_inspect') {
    args = { imageUrl: samples.designUrl };
  } else if (action === 'image_crop') {
    args = {
      imageUrl: samples.designUrl,
      unit: 'px',
      x: 28,
      y: 104,
      width: 380,
      height: 224,
      filename: 'demo-cropped-panel.png',
    };
  } else if (action === 'image_pixel_diff') {
    args = {
      referenceUrl: samples.designUrl,
      actualUrl: samples.diffUrl,
      threshold: 0.1,
    };
  } else if (action === 'image_match_slices') {
    args = {
      referenceUrl: samples.designUrl,
      sliceUrls: [samples.ctaSliceUrl, samples.badgeSliceUrl],
      nonOverlapping: true,
    };
  } else {
    return NextResponse.json({ ok: false, message: `未配置演示参数：${action}` }, { status: 400 });
  }

  try {
    const result = await tool.execute(args);
    return NextResponse.json({
      ok: result.ok,
      action,
      args,
      summary: result.summary,
      outputText: result.outputText,
      inspectImageUrl: result.inspectImageUrl ?? null,
      samples,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '插件执行失败';
    return NextResponse.json({ ok: false, action, message }, { status: 500 });
  }
}
