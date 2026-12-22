import type { LingGoToolDefinition } from '@linggo/server/index';
import { getPrismaClient } from '../prisma';

/**
 * 生产样例内置工具集（用于阶段 3 真库端到端验收）：
 * - memo_create：普通 write 工具（可自动执行，落库 HostMemo + ToolExecution 审计）
 * - memo_delete：destructive 工具（必须先生成待确认卡，用户确认后再执行软删除，带版本校验）
 * - flaky_external_write：用于验证“明确未生效失败（failed）允许重试，重试成功”
 * - timeout_external_write：用于验证“外部调用超时状态未知（interrupted）永久阻断自动重试”
 */
const flakyAttemptCounter = new Map<string, number>();

export function getProductionTools(): LingGoToolDefinition[] {
  return [
    {
      name: 'memo_create',
      title: '创建业务备忘',
      risk: 'write',
      version: '1',
      resolveTargetRef(args) {
        const title = typeof args.title === 'string' ? args.title.trim() : '';
        return title ? `memo:title:${title.slice(0, 64)}` : null;
      },
      buildBizOpKey(args, ctx) {
        const key =
          typeof args.clientBizKey === 'string' && args.clientBizKey.trim()
            ? args.clientBizKey.trim()
            : `${ctx.actor.sub}:${String(args.title ?? '').trim()}`;
        return `memo_create:${key.slice(0, 96)}`;
      },
      async execute(args, toolCtx) {
        const prisma = getPrismaClient();
        if (!prisma) {
          return { outcome: 'failed', message: 'MySQL 未配置' };
        }
        const title = typeof args.title === 'string' ? args.title.trim() : '';
        const body = typeof args.body === 'string' ? args.body.trim() : '';
        if (!title) {
          return { outcome: 'failed', message: '备忘标题不能为空' };
        }
        const created = await prisma.hostMemo.create({
          data: {
            scopeId: toolCtx.ctx.scopeId,
            ownerSub: toolCtx.ctx.actor.sub,
            title,
            body: body || title,
            version: 1,
          },
        });
        return {
          outcome: 'succeeded',
          receiptId: `memo:${created.id}`,
          summary: `已创建备忘 #${created.id}「${created.title}」`,
        };
      },
    },
    {
      name: 'memo_delete',
      title: '删除业务备忘',
      risk: 'destructive',
      version: '1',
      resolveTargetRef(args) {
        const id = Number(args.memoId);
        return Number.isInteger(id) && id > 0 ? `memo:${id}` : null;
      },
      buildBizOpKey(args) {
        const id = Number(args.memoId);
        return `memo_delete:${id}`;
      },
      async verifyTargetVersion(args, expectedVersion, ctx) {
        const prisma = getPrismaClient();
        if (!prisma) return false;
        const id = Number(args.memoId);
        if (!Number.isInteger(id) || id <= 0) return false;
        const memo = await prisma.hostMemo.findFirst({
          where: { id, scopeId: ctx.scopeId, ownerSub: ctx.actor.sub, deletedAt: null },
          select: { version: true },
        });
        if (!memo) return false;
        if (expectedVersion && String(memo.version) !== expectedVersion) {
          return false;
        }
        return true;
      },
      async execute(args, toolCtx) {
        const prisma = getPrismaClient();
        if (!prisma) {
          return { outcome: 'failed', message: 'MySQL 未配置' };
        }
        const id = Number(args.memoId);
        if (!Number.isInteger(id) || id <= 0) {
          return { outcome: 'failed', message: '缺少有效的备忘 ID' };
        }
        const res = await prisma.hostMemo.updateMany({
          where: {
            id,
            scopeId: toolCtx.ctx.scopeId,
            ownerSub: toolCtx.ctx.actor.sub,
            deletedAt: null,
          },
          data: {
            deletedAt: new Date(),
            version: { increment: 1 },
          },
        });
        if (res.count === 0) {
          return { outcome: 'failed', message: `备忘 #${id} 不存在或已删除` };
        }
        return {
          outcome: 'succeeded',
          receiptId: `memo-del:${id}`,
          summary: `已删除备忘 #${id}`,
        };
      },
    },
    {
      name: 'flaky_external_write',
      title: '模拟首次失败后可重试的外部写入',
      risk: 'destructive',
      version: '1',
      resolveTargetRef(args) {
        return typeof args.bizKey === 'string' ? `ext:${args.bizKey}` : null;
      },
      buildBizOpKey(args) {
        return `flaky:${String(args.bizKey ?? 'default')}`;
      },
      async execute(args) {
        const key = String(args.bizKey ?? 'default');
        const attempt = (flakyAttemptCounter.get(key) ?? 0) + 1;
        flakyAttemptCounter.set(key, attempt);
        if (attempt === 1) {
          return {
            outcome: 'failed',
            message: '外部服务在写入前返回 400 校验拒绝（明确未生效，可安全重试）',
          };
        }
        return {
          outcome: 'succeeded',
          receiptId: `flaky-ok:${key}:${attempt}`,
          summary: `外部写入 ${key} 第 ${attempt} 次重试成功`,
        };
      },
    },
    {
      name: 'timeout_external_write',
      title: '模拟外部写入超时状态未知',
      risk: 'destructive',
      version: '1',
      resolveTargetRef(args) {
        return typeof args.bizKey === 'string' ? `ext-timeout:${args.bizKey}` : null;
      },
      buildBizOpKey(args) {
        return `timeout:${String(args.bizKey ?? 'default')}`;
      },
      async execute(args) {
        const key = String(args.bizKey ?? 'default');
        return {
          outcome: 'interrupted',
          message: `外部写入 ${key} 响应超时，无法确认是否已生效，请先人工核对`,
        };
      },
    },
  ];
}
