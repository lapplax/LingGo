import { randomUUID } from 'node:crypto';
import {
  createChatHandler,
  type PendingActionDraftInput,
} from '@linggo/server/index';
import { resolveHostContext } from '@/lib/host-auth';
import {
  ensureStartupRecoveryOnce,
  getProductionModelStatus,
} from '@/lib/linggo-adapter/config';
import { mysqlLingGoStore } from '@/lib/linggo-adapter/mysql-store';
import { getProductionTools } from '@/lib/linggo-adapter/tools';
import { getPrismaClient } from '@/lib/prisma';

function sleepWithSignal(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

const handlers = createChatHandler({
  resolveContext: resolveHostContext,
  store: mysqlLingGoStore,
  tools: getProductionTools(),
  async generateReply({
    ctx,
    userContent,
    signal,
    onTextDelta,
    executeWriteTool,
  }) {
    const modelStatus = await getProductionModelStatus(ctx);
    const model = modelStatus.model ?? 'mock-v17';

    // 1. 慢流模式：[slow:600]（用于并发锁、停止、断线重连回放测试）
    const slowMatch = userContent.match(/\[slow:(\d+)\]/);
    if (slowMatch) {
      const totalMs = Math.min(Math.max(Number(slowMatch[1]), 100), 5000);
      const chunks = 4;
      const stepMs = Math.floor(totalMs / chunks);
      let acc = '';
      for (let i = 1; i <= chunks; i++) {
        if (signal.aborted) break;
        const piece = `段${i} `;
        acc += piece;
        onTextDelta(piece);
        await sleepWithSignal(stepMs, signal);
      }
      return {
        content: acc.trim(),
        model,
        usage: {
          inputTokens: 100,
          outputTokens: 40,
          totalTokens: 140,
          model,
          durationMs: 120,
          steps: 1,
        },
      };
    }

    // 2. 普通 write 工具自动执行：[memo:create:标题] 或 [memo:create:标题|key=xxx]
    const createMatch = userContent.match(/\[memo:create:([^\]|]+)(?:\|key=([^\]]+))?\]/);
    if (createMatch && executeWriteTool) {
      const title = createMatch[1].trim();
      const clientBizKey = createMatch[2]?.trim();
      const res = await executeWriteTool({
        toolName: 'memo_create',
        args: {
          title,
          body: `由 ${ctx.actor.sub} 通过 LingGo 创建`,
          ...(clientBizKey ? { clientBizKey } : {}),
        },
        toolCallId: `call_${randomUUID().slice(0, 12)}`,
      });
      const text =
        res.outcome === 'succeeded'
          ? `已完成：${res.summary}（回执 ${res.receiptId ?? '-'}）`
          : `创建失败：${res.message}`;
      onTextDelta(text);
      return {
        content: text,
        model,
        usage: {
          inputTokens: 110,
          outputTokens: 35,
          totalTokens: 145,
          model,
          durationMs: 80,
          steps: 1,
        },
      };
    }

    // 3. destructive 工具生成确认卡：[memo:delete:123]（可选 |ver=1 |expired=1）
    const deleteMatch = userContent.match(/\[memo:delete:(\d+)([^\]]*)\]/);
    if (deleteMatch) {
      const memoId = Number(deleteMatch[1]);
      const flags = deleteMatch[2] || '';
      const expiredFlag = flags.includes('expired=1');
      const verMatch = flags.match(/ver=([^|\]]+)/);
      let targetVersion: string | null = verMatch ? verMatch[1] : null;
      if (!targetVersion) {
        const prisma = getPrismaClient();
        const memo = prisma
          ? await prisma.hostMemo.findFirst({
              where: {
                id: memoId,
                scopeId: ctx.scopeId,
                ownerSub: ctx.actor.sub,
                deletedAt: null,
              },
              select: { version: true },
            })
          : null;
        targetVersion = memo ? String(memo.version) : '1';
      }

      const pendingActions: PendingActionDraftInput[] = [
        {
          callId: `call_del_${randomUUID().slice(0, 12)}`,
          operationId: randomUUID(),
          toolName: 'memo_delete',
          toolVersion: '1',
          targetRef: `memo:${memoId}`,
          targetVersion,
          toolTitle: `删除备忘 #${memoId}`,
          args: { memoId },
          preview: {
            summary: `将永久软删除备忘 #${memoId}，确认后不可直接恢复`,
          },
          expiresAt: new Date(
            Date.now() + (expiredFlag ? -60_000 : 10 * 60_000)
          ),
        },
      ];
      const text = `删除备忘 #${memoId} 属于破坏性操作，请先确认后执行。`;
      onTextDelta(text);
      return {
        content: text,
        model,
        usage: {
          inputTokens: 115,
          outputTokens: 30,
          totalTokens: 145,
          model,
          durationMs: 80,
          steps: 1,
        },
        pendingActions,
      };
    }

    // 4. 模拟外部写入失败/中断确认卡：[tool:flaky:key] 或 [tool:timeout:key]
    const flakyMatch = userContent.match(/\[tool:(flaky|timeout):([^\]]+)\]/);
    if (flakyMatch) {
      const kind = flakyMatch[1];
      const bizKey = flakyMatch[2].trim();
      const toolName =
        kind === 'flaky' ? 'flaky_external_write' : 'timeout_external_write';
      const pendingActions: PendingActionDraftInput[] = [
        {
          callId: `call_${kind}_${randomUUID().slice(0, 12)}`,
          operationId: randomUUID(),
          toolName,
          toolVersion: '1',
          targetRef: `ext:${bizKey}`,
          toolTitle:
            kind === 'flaky'
              ? `外部写入测试（首次失败）:${bizKey}`
              : `外部写入测试（超时未知）:${bizKey}`,
          args: { bizKey },
          expiresAt: new Date(Date.now() + 10 * 60_000),
        },
      ];
      const text = `已生成 ${toolName} 确认卡，等待确认执行。`;
      onTextDelta(text);
      return {
        content: text,
        model,
        usage: {
          inputTokens: 90,
          outputTokens: 25,
          totalTokens: 115,
          model,
          durationMs: 60,
          steps: 1,
        },
        pendingActions,
      };
    }

    // 5. 默认纯文本回复
    const reply = `[${ctx.scopeId}/${ctx.actor.sub}] 已收到：${userContent}`;
    onTextDelta(reply);
    return {
      content: reply,
      model,
      usage: {
        inputTokens: 120,
        outputTokens: 45,
        totalTokens: 165,
        model,
          durationMs: 50,
          steps: 1,
      },
    };
  },
});

export async function POST(request: Request) {
  await ensureStartupRecoveryOnce();
  return handlers.POST(request);
}
