import { NextResponse } from 'next/server';
import { linggoStore, toPendingView } from '@/lib/linggo-adapter/store';
import { findLingGoTool } from '@/lib/linggo-adapter/tools';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    actionId?: number;
    decision?: 'confirm' | 'cancel';
  };
  const actionId = Number(body.actionId);
  const decision = body.decision;

  const pa = linggoStore.getPendingAction(actionId);
  if (!pa) {
    return NextResponse.json({ ok: false, message: '待确认操作不存在' }, { status: 404 });
  }
  if (pa.status !== 'pending') {
    return NextResponse.json({ ok: false, message: '该操作已处理，不能重复提交' }, { status: 409 });
  }

  if (decision !== 'confirm' && decision !== 'cancel') {
    return NextResponse.json({ ok: false, message: '请明确确认或取消' }, { status: 400 });
  }
  if (pa.expiresAt.getTime() <= Date.now()) {
    linggoStore.updatePendingAction(actionId, { status: 'expired' });
    return NextResponse.json({ ok: false, message: '操作已过期' }, { status: 409 });
  }

  if (decision === 'cancel') {
    const updated = linggoStore.updatePendingAction(actionId, {
      status: 'cancelled',
      resultSummary: '已取消执行',
    })!;
    return NextResponse.json({ ok: true, action: toPendingView(updated), writtenToDraft: false });
  }

  const tool = findLingGoTool(pa.toolName);
  if (!tool || tool.risk !== 'destructive') {
    const failed = linggoStore.updatePendingAction(actionId, {
      status: 'failed',
      errorMessage: `未找到工具：${pa.toolName}`,
    })!;
    return NextResponse.json(
      { ok: false, message: failed.errorMessage, action: toPendingView(failed) },
      { status: 404 }
    );
  }

  if (!linggoStore.claimPendingAction(actionId)) {
    return NextResponse.json({ ok: false, message: '该操作已被其他请求认领或已过期' }, { status: 409 });
  }

  try {
    const result = await tool.execute(toPendingView(pa).args);
    const updated = linggoStore.updatePendingAction(actionId, {
      status: result.ok ? 'confirmed' : 'failed',
      resultSummary: result.summary,
      errorMessage: result.ok ? null : result.outputText,
    })!;
    return NextResponse.json({
      ok: result.ok,
      action: toPendingView(updated),
      writtenToDraft: Boolean(result.writtenToDraft),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '高危操作执行失败';
    const failed = linggoStore.updatePendingAction(actionId, {
      status: 'failed',
      errorMessage: message,
    })!;
    return NextResponse.json({ ok: false, message, action: toPendingView(failed) }, { status: 500 });
  }
}
