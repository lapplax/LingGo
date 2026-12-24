import crypto from 'node:crypto';
import { Agent } from '@earendil-works/pi-agent-core';
import type { AssistantMessage } from '@earendil-works/pi-ai';
import { prunePiAgentMessages } from '../../linggo-core/context-pruner';
import type { StoredAgentMessageRow } from '../../linggo-core/history';
import {
  buildLingGoPiTools,
  buildPiModel,
  buildPiUserMessageFromRow,
  convertStoredRowsToPiMessages,
  createLingGoResponsesStreamFn,
  type LingGoPiToolSpec,
  type LingGoVisionErrorEvent,
} from '../../linggo-core/pi-runtime';
import type {
  AgentAttachment,
  AgentMessageView,
  AgentPendingActionPreview,
  AgentRunStats,
  AgentRuntimeConfig,
  AgentToolEvent,
  ResponsesFunctionToolSchema,
  StoredFunctionCall,
} from '../../linggo-core/types';
import type {
  LingGoConfirmPolicy,
  LingGoRequestContext,
  LingGoTextReplyGenerator,
  LingGoTextReplyGeneratorInput,
  LingGoToolDefinition,
  PendingActionDraftInput,
} from '../types';

export interface PiAgentToolAdapter<TExtras = Record<string, unknown>> {
  definition: LingGoToolDefinition<TExtras>;
  buildPreview?: (
    args: Record<string, unknown>,
    ctx: LingGoRequestContext<TExtras>
  ) => AgentPendingActionPreview | null;
  resolveTargetVersion?: (
    args: Record<string, unknown>,
    ctx: LingGoRequestContext<TExtras>
  ) => Promise<string | null> | string | null;
  resolveInspectImageUrl?: (
    args: Record<string, unknown>,
    summary: string
  ) => string | undefined;
}

export interface PiAgentRunnerConfig<TExtras = Record<string, unknown>> {
  resolveRuntimeConfig: (
    ctx: LingGoRequestContext<TExtras>,
    input: LingGoTextReplyGeneratorInput<TExtras>
  ) => Promise<AgentRuntimeConfig> | AgentRuntimeConfig;
  buildInstructions: (
    ctx: LingGoRequestContext<TExtras>,
    input: LingGoTextReplyGeneratorInput<TExtras>
  ) => Promise<string> | string;
  tools?: ReadonlyArray<LingGoToolDefinition<TExtras> | PiAgentToolAdapter<TExtras>>;
  requiresConfirmation?: LingGoConfirmPolicy<TExtras>;
  normalizeImageUrl?: (url: string) => string;
  resolveUserAttachmentImageUrl?: (att: AgentAttachment) => string | null;
  onVisionError?: (
    event: LingGoVisionErrorEvent,
    ctx: LingGoRequestContext<TExtras>
  ) => void;
  maxTurns?: number;
  pendingActionTtlMs?: number;
}

function isToolAdapter<TExtras>(
  item: LingGoToolDefinition<TExtras> | PiAgentToolAdapter<TExtras>
): item is PiAgentToolAdapter<TExtras> {
  return 'definition' in item;
}

function toStoredMessageRows(
  history: ReadonlyArray<AgentMessageView>,
  conversationId: number
): StoredAgentMessageRow[] {
  return history.map((m) => ({
    id: m.id,
    conversationId,
    role: m.role,
    content: m.content,
    callId: m.callId,
    functionCallsJson: null,
    toolEventsJson: m.toolEvents.length > 0 ? JSON.stringify(m.toolEvents) : null,
    attachmentsJson: m.attachments.length > 0 ? JSON.stringify(m.attachments) : null,
    thinking: m.thinking ?? null,
    runStatsJson: m.runStats ? JSON.stringify(m.runStats) : null,
    metaJson: m.meta ? JSON.stringify(m.meta) : null,
    createdAt: new Date(m.createdAt),
  }));
}

interface PiRunnerOutcome {
  ok: boolean;
  outputText: string;
  inspectImageUrl?: string;
  pendingAction?: PendingActionDraftInput;
  toolEvent?: AgentToolEvent;
}

/**
 * 官方可选 Addon：基于 `@earendil-works/pi-agent-core` 与 `linggo-core/pi-runtime`
 * 的标准 Agent 执行器，接入 `createChatHandler` / `runGuardedChatTurn`。
 */
export function createPiAgentChatRunner<TExtras = Record<string, unknown>>(
  config: PiAgentRunnerConfig<TExtras>
): LingGoTextReplyGenerator<TExtras> {
  const adapters: PiAgentToolAdapter<TExtras>[] = (config.tools ?? []).map((item) =>
    isToolAdapter(item) ? item : { definition: item }
  );
  const adapterMap = new Map<string, PiAgentToolAdapter<TExtras>>();
  for (const adapter of adapters) {
    adapterMap.set(adapter.definition.name, adapter);
  }

  return async (input) => {
    const startedAt = Date.now();
    const runtimeConfig = await config.resolveRuntimeConfig(input.ctx, input);
    const baseInstructions = await config.buildInstructions(input.ctx, input);
    const pageContextText = input.pageContext
      ? `\n\n[当前页面上下文]\n${JSON.stringify(input.pageContext)}`
      : '';
    const instructions = `${baseInstructions}${pageContextText}`;

    const model = buildPiModel(runtimeConfig);
    const storedRows = toStoredMessageRows(input.history, input.conversationId);
    const historyMessages = convertStoredRowsToPiMessages(storedRows, model, {
      maxTurns: config.maxTurns ?? 10,
      visionEnabled: runtimeConfig.visionEnabled,
      resolveImageUrl: config.resolveUserAttachmentImageUrl,
    });

    const schemas: ResponsesFunctionToolSchema[] = adapters.map((a) => ({
      type: 'function',
      name: a.definition.name,
      description: a.definition.description || a.definition.title,
      parameters: a.definition.parameters || { type: 'object', properties: {} },
    }));

    const pendingActions: PendingActionDraftInput[] = [];
    const functionCalls: StoredFunctionCall[] = [];
    const toolEvents: AgentToolEvent[] = [];
    const ttlMs = config.pendingActionTtlMs ?? 30 * 60 * 1000;

    const piSpecs: LingGoPiToolSpec<PiRunnerOutcome>[] = adapters.map((adapter) => {
      const def = adapter.definition;
      return {
        name: def.name,
        title: def.title,
        description: def.description || def.title,
        risk: def.risk,
        schema: {
          type: 'function',
          name: def.name,
          description: def.description || def.title,
          parameters: def.parameters || { type: 'object', properties: {} },
        },
        execute: async (rawArgs) => {
          const args =
            rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs)
              ? (rawArgs as Record<string, unknown>)
              : {};
          const callId = `call_${crypto.randomBytes(8).toString('hex')}`;
          const operationId = `op_${crypto.randomBytes(10).toString('hex')}`;
          functionCalls.push({
            call_id: callId,
            name: def.name,
            arguments: JSON.stringify(args),
          });

          input.onToolStart?.({
            callId,
            toolName: def.name,
            title: def.title,
          });

          const needsConfirm = config.requiresConfirmation
            ? Boolean(await config.requiresConfirmation(def, args, input.ctx))
            : def.risk === 'destructive' || Boolean(def.requireConfirm);

          if (needsConfirm) {
            const targetRef = def.resolveTargetRef?.(args) ?? null;
            const targetVersion = adapter.resolveTargetVersion
              ? await adapter.resolveTargetVersion(args, input.ctx)
              : null;
            const preview = adapter.buildPreview?.(args, input.ctx) ?? null;
            const draft: PendingActionDraftInput = {
              callId,
              operationId,
              toolName: def.name,
              toolVersion: def.version ?? '1',
              targetRef,
              targetVersion,
              toolTitle: def.title,
              args,
              preview,
              expiresAt: new Date(Date.now() + ttlMs),
            };
            pendingActions.push(draft);

            const toolEvent: AgentToolEvent = {
              id: callId,
              toolName: def.name,
              title: def.title,
              status: 'pending_confirmation',
              summary: `已生成待确认卡片（${def.title}），等待用户点击确认后执行`,
              pendingActionId: undefined,
            };
            toolEvents.push(toolEvent);
            input.onToolResult?.(toolEvent);

            return {
              ok: true,
              pendingAction: draft,
              toolEvent,
              outputText: JSON.stringify({
                pending_confirmation: true,
                operationId,
                toolName: def.name,
                toolTitle: def.title,
                message: '该高危操作已提交待确认卡片，需等待用户确认后才能真正执行。',
              }),
            };
          }

          if (def.risk === 'write' && input.executeWriteTool) {
            const outcome = await input.executeWriteTool({
              toolName: def.name,
              args,
              toolCallId: callId,
            });
            const status = outcome.outcome === 'succeeded' ? 'completed' : 'error';
            const summary =
              outcome.outcome === 'succeeded' ? outcome.summary : outcome.message;
            const toolEvent: AgentToolEvent = {
              id: callId,
              toolName: def.name,
              title: def.title,
              status,
              summary,
            };
            toolEvents.push(toolEvent);
            input.onToolResult?.(toolEvent);
            return {
              ok: outcome.outcome === 'succeeded',
              toolEvent,
              inspectImageUrl:
                outcome.outcome === 'succeeded'
                  ? adapter.resolveInspectImageUrl?.(args, summary)
                  : undefined,
              outputText: JSON.stringify({
                ok: outcome.outcome === 'succeeded',
                operationId: outcome.operationId,
                outcome: outcome.outcome,
                summary,
              }),
            };
          }

          try {
            const outcome = await def.execute(args, {
              ctx: input.ctx,
              conversationId: input.conversationId,
              runId: input.runId,
              operationId,
              bizOpKey:
                def.buildBizOpKey?.(args, input.ctx) ?? `${def.name}:${operationId}`,
              signal: input.signal,
            });
            const status = outcome.outcome === 'succeeded' ? 'completed' : 'error';
            const summary =
              outcome.outcome === 'succeeded' ? outcome.summary : outcome.message;
            const toolEvent: AgentToolEvent = {
              id: callId,
              toolName: def.name,
              title: def.title,
              status,
              summary,
            };
            toolEvents.push(toolEvent);
            input.onToolResult?.(toolEvent);
            return {
              ok: outcome.outcome === 'succeeded',
              toolEvent,
              inspectImageUrl:
                outcome.outcome === 'succeeded'
                  ? adapter.resolveInspectImageUrl?.(args, summary)
                  : undefined,
              outputText: JSON.stringify({
                ok: outcome.outcome === 'succeeded',
                outcome: outcome.outcome,
                summary,
              }),
            };
          } catch (err) {
            const msg = err instanceof Error ? err.message : '工具执行异常';
            const toolEvent: AgentToolEvent = {
              id: callId,
              toolName: def.name,
              title: def.title,
              status: 'error',
              summary: msg,
            };
            toolEvents.push(toolEvent);
            input.onToolResult?.(toolEvent);
            return {
              ok: false,
              toolEvent,
              outputText: JSON.stringify({ ok: false, error: msg }),
            };
          }
        },
      };
    });

    const piTools = buildLingGoPiTools({
      tools: piSpecs,
      visionEnabled: runtimeConfig.visionEnabled,
      normalizeImageUrl: config.normalizeImageUrl,
    });

    const streamFn = createLingGoResponsesStreamFn({
      runtimeConfig,
      instructions,
      tools: schemas,
      sessionId: `linggo-${input.conversationId}`,
      normalizeImageUrl: config.normalizeImageUrl,
      onVisionError: config.onVisionError
        ? (evt) => config.onVisionError?.(evt, input.ctx)
        : undefined,
    });

    const agent = new Agent({
      initialState: {
        systemPrompt: instructions,
        model,
        tools: piTools,
        messages: historyMessages,
      },
      streamFn,
      transformContext: async (messages) => prunePiAgentMessages(messages).messages,
    });

    const onAbort = () => agent.abort();
    input.signal.addEventListener('abort', onAbort, { once: true });

    let content = '';
    let thinking = '';
    let inputTokens = 0;
    let outputTokens = 0;
    let totalTokens = 0;
    let steps = 0;

    const unsubscribe = agent.subscribe((event) => {
      if (event.type === 'message_update') {
        const ame = event.assistantMessageEvent;
        if (ame.type === 'text_delta' && ame.delta) {
          content += ame.delta;
          input.onTextDelta(ame.delta);
        } else if (ame.type === 'thinking_delta' && ame.delta) {
          thinking += ame.delta;
          input.onThinkingDelta?.(ame.delta);
        }
      } else if (event.type === 'turn_end') {
        steps += 1;
        const msg = event.message as AssistantMessage;
        if (msg.usage) {
          inputTokens += msg.usage.input ?? 0;
          outputTokens += msg.usage.output ?? 0;
          totalTokens +=
            msg.usage.totalTokens ?? (msg.usage.input ?? 0) + (msg.usage.output ?? 0);
        }
      }
    });

    try {
      const currentRow: StoredAgentMessageRow = {
        id: 0,
        conversationId: input.conversationId,
        role: 'user',
        content: input.userContent,
        callId: null,
        functionCallsJson: null,
        toolEventsJson: null,
        attachmentsJson:
          input.attachments && input.attachments.length > 0
            ? JSON.stringify(input.attachments)
            : null,
        createdAt: new Date(),
      };
      const promptMsg = buildPiUserMessageFromRow(currentRow, {
        visionEnabled: runtimeConfig.visionEnabled,
        resolveImageUrl: config.resolveUserAttachmentImageUrl,
      });
      await agent.prompt(promptMsg);
      await agent.waitForIdle();
    } finally {
      unsubscribe();
      input.signal.removeEventListener('abort', onAbort);
    }

    const durationMs = Math.max(0, Date.now() - startedAt);
    const usage: AgentRunStats = {
      model: runtimeConfig.model,
      inputTokens,
      outputTokens,
      totalTokens: totalTokens || inputTokens + outputTokens,
      durationMs,
      steps: steps || 1,
      toolCount: toolEvents.length,
    };

    return {
      content,
      thinking: thinking.trim() || null,
      functionCalls: functionCalls.length > 0 ? functionCalls : undefined,
      toolEvents: toolEvents.length > 0 ? toolEvents : undefined,
      pendingActions: pendingActions.length > 0 ? pendingActions : undefined,
      model: runtimeConfig.model,
      usage,
    };
  };
}
