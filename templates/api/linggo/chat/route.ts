import { Agent } from '@earendil-works/pi-agent-core';
import {
  type AgentAttachment,
  type AgentRunStats,
  type AgentToolEvent,
  type StoredFunctionCall,
  buildLingGoPiTools,
  buildPiModel,
  buildPiUserMessageFromRow,
  convertStoredRowsToPiMessages,
  createRunNdjsonResponse,
  createLingGoResponsesStreamFn,
  finishRun,
  getActiveRun,
  prunePiAgentMessages,
  emitRunEvent,
  createActiveRun,
} from '@/lib/linggo-core';
import { linggoConfigService } from '@/lib/linggo-adapter/config';
import { demoOwner, linggoStore, toPendingView } from '@/lib/linggo-adapter/store';
import {
  LINGGO_TOOLS,
  buildSystemPrompt,
  type LingGoToolExecutionResult,
} from '@/lib/linggo-adapter/tools';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      siteId?: number;
      conversationId?: number;
      message?: string;
      attachments?: AgentAttachment[];
      pageContext?: Record<string, unknown>;
    };

    const scopeId = Number(body.siteId) || 1;
    const message = (body.message || '').trim();
    const attachments = Array.isArray(body.attachments) ? body.attachments : [];
    if (!message) {
      return Response.json({ ok: false, message: '消息内容不能为空' }, { status: 400 });
    }

    const runtimeConfig = await linggoConfigService.getAgentRuntimeConfig();
    let convId = body.conversationId ? Number(body.conversationId) : null;
    let convTitle = message.slice(0, 28);

    if (convId) {
      const existing = linggoStore.getConversation(convId);
      if (!existing || existing.scopeId !== scopeId) {
        return Response.json({ ok: false, message: '对话不存在' }, { status: 404 });
      }
      else convTitle = existing.title === '新对话' ? convTitle : existing.title;
    }
    if (!convId) {
      const created = linggoStore.createConversation({
        scopeId,
        title: convTitle,
        lastPath:
          typeof body.pageContext?.pathname === 'string' ? body.pageContext.pathname : '/',
      });
      convId = created.id;
    } else if (linggoStore.getConversation(convId)?.title === '新对话') {
      linggoStore.updateConversation(convId, { title: convTitle });
    }

    if (getActiveRun(convId, demoOwner, scopeId)) {
      return Response.json(
        { ok: false, message: '当前对话正在执行中，请等待完成或先点击停止生成。' },
        { status: 409 }
      );
    }

    const cancelledIds = linggoStore.cancelPendingActionsForConversation(convId);
    const userMsg = linggoStore.appendMessage({
      conversationId: convId,
      role: 'user',
      content: message,
      attachments,
    });

    const run = createActiveRun({ conversationId: convId, ownerSub: demoOwner, siteId: scopeId, userMessageId: userMsg.id });
    const response = createRunNdjsonResponse(run, req.signal);

    void (async () => {
      const startedAt = Date.now();
      let finalContent = '';
      let finalThinking = '';
      const toolEvents: AgentToolEvent[] = [];
      const functionCalls: StoredFunctionCall[] = [];
      let draftWritten = false;
      let inputTokens = 0;
      let outputTokens = 0;
      let steps = 0;

      try {
        emitRunEvent(run, {
          type: 'meta',
          conversationId: convId!,
          title: convTitle,
          userMessageId: userMsg.id,
        });
        if (cancelledIds.length > 0) {
          emitRunEvent(run, {
            type: 'cancelled_pending',
            cancelledActionIds: cancelledIds,
          });
        }

        const model = buildPiModel(runtimeConfig);
        const systemPrompt = buildSystemPrompt(body.pageContext);
        const historyRows = linggoStore.getRawMessages(convId!).slice(0, -1);
        const priorPiMessages = convertStoredRowsToPiMessages(historyRows, model, {
          visionEnabled: runtimeConfig.visionEnabled,
        });
        const prunedHistory = prunePiAgentMessages(priorPiMessages).messages;

        const piTools = buildLingGoPiTools<LingGoToolExecutionResult>({
          visionEnabled: runtimeConfig.visionEnabled,
          tools: LINGGO_TOOLS.map((t) => ({
            name: t.name,
            title: t.title,
            description: t.description,
            risk: t.risk,
            schema: t.schema,
            execute: async (rawArgs) => {
              run.abortController.signal.throwIfAborted();
              const args =
                rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs)
                  ? (rawArgs as Record<string, unknown>)
                  : {};
              if (t.risk === 'destructive') {
                return {
                  ok: true,
                  summary: '等待用户确认后执行',
                  outputText: JSON.stringify({
                    pendingConfirmation: true,
                    toolName: t.name,
                    message: '该操作属于高危操作，已生成确认卡片，请告知用户点击确认按钮。',
                  }),
                };
              }
              return t.execute(args);
            },
          })),
        });

        const streamFn = createLingGoResponsesStreamFn({
          runtimeConfig,
          instructions: systemPrompt,
          tools: LINGGO_TOOLS.map((t) => t.schema),
          sessionId: `linggo_conv_${convId}`,
        });

        const agent = new Agent({
          initialState: {
            systemPrompt,
            model,
            tools: piTools,
            messages: prunedHistory,
          },
          streamFn,
          getApiKey: () => runtimeConfig.apiKey,
        });

        const onAbort = () => agent.abort();
        run.abortController.signal.addEventListener('abort', onAbort, { once: true });

        agent.subscribe((evt) => {
          if (evt.type === 'message_update') {
            const ae = evt.assistantMessageEvent;
            if (ae.type === 'text_delta' && ae.delta) {
              finalContent += ae.delta;
              emitRunEvent(run, { type: 'text_delta', delta: ae.delta });
            } else if (ae.type === 'thinking_delta' && ae.delta) {
              finalThinking += ae.delta;
              emitRunEvent(run, { type: 'thinking_delta', delta: ae.delta });
            }
          } else if (evt.type === 'message_end' && evt.message.role === 'assistant') {
            steps += 1;
            const u = evt.message.usage;
            if (u) {
              inputTokens += u.input || 0;
              outputTokens += u.output || 0;
            }
          } else if (evt.type === 'tool_execution_start') {
            const toolMeta = LINGGO_TOOLS.find((t) => t.name === evt.toolName);
            const ev: AgentToolEvent = {
              callId: evt.toolCallId,
              toolName: evt.toolName,
              title: toolMeta?.title || evt.toolName,
              status: 'running',
            };
            toolEvents.push(ev);
            functionCalls.push({
              call_id: evt.toolCallId,
              name: evt.toolName,
              arguments: JSON.stringify(evt.args ?? {}),
            });
            emitRunEvent(run, {
              type: 'tool_start',
              callId: evt.toolCallId,
              toolName: evt.toolName,
              title: ev.title,
            });
          } else if (evt.type === 'tool_execution_end') {
            const toolMeta = LINGGO_TOOLS.find((t) => t.name === evt.toolName);
            const details = evt.result?.details as LingGoToolExecutionResult | undefined;
            const isPending = toolMeta?.risk === 'destructive';
            if (details?.writtenToDraft) draftWritten = true;
            const doneEv: AgentToolEvent = {
              callId: evt.toolCallId,
              toolName: evt.toolName,
              title: toolMeta?.title || evt.toolName,
              status: evt.isError ? 'error' : isPending ? 'pending_confirmation' : 'completed',
              ok: !evt.isError,
              writtenToDraft: details?.writtenToDraft,
              summary: details?.summary || (evt.isError ? '工具执行失败' : '已完成'),
            };
            const idx = toolEvents.findIndex((x) => x.callId === evt.toolCallId);
            if (idx >= 0) toolEvents[idx] = doneEv;
            else toolEvents.push(doneEv);
            emitRunEvent(run, { type: 'tool_result', event: doneEv });
          }
        });

        const currentUserMessage = buildPiUserMessageFromRow(userMsg, {
          visionEnabled: runtimeConfig.visionEnabled,
        });
        try {
          await agent.prompt(currentUserMessage);
        } finally {
          run.abortController.signal.removeEventListener('abort', onAbort);
        }
        run.abortController.signal.throwIfAborted();
        if (agent.state.errorMessage) throw new Error(agent.state.errorMessage);

        const runStats: AgentRunStats = {
          model: runtimeConfig.model,
          durationMs: Date.now() - startedAt,
          inputTokens,
          outputTokens,
          totalTokens: inputTokens + outputTokens,
          steps: Math.max(1, steps),
        };

        const savedAssistant = linggoStore.appendMessage({
          conversationId: convId!,
          role: 'assistant',
          content: finalContent.trim() || '（已完成）',
          thinking: finalThinking.trim() || null,
          functionCalls,
          toolEvents,
          runStats,
        });

        // 为本轮触发的高危工具创建持久化待确认卡片
        for (const fc of functionCalls) {
          const toolMeta = LINGGO_TOOLS.find((t) => t.name === fc.name);
          if (toolMeta?.risk !== 'destructive') continue;
          if (!toolEvents.some(event => event.callId === fc.call_id && event.status === 'pending_confirmation')) continue;
          const parsedArgs = JSON.parse(fc.arguments) as Record<string, unknown>;
          const createdPa = linggoStore.createPendingAction({
            conversationId: convId!,
            messageId: savedAssistant.id,
            callId: fc.call_id,
            toolName: toolMeta.name,
            toolTitle: toolMeta.title,
            args: parsedArgs,
          });
          emitRunEvent(run, { type: 'pending_action', action: toPendingView(createdPa) });
        }

        const allMessages = linggoStore.getSerializedMessages(convId!);
        const assistantView =
          allMessages.find((m) => m.id === savedAssistant.id) ?? allMessages[allMessages.length - 1];

        emitRunEvent(run, {
          type: 'done',
          assistantMessage: assistantView,
          messages: allMessages,
          draftWritten,
          runStats,
        });
        finishRun(run, 'completed');
      } catch (err) {
        const aborted = run.abortController.signal.aborted;
        emitRunEvent(run, {
          type: 'error',
          message: aborted ? '已停止生成' : err instanceof Error ? err.message : '对话执行失败',
        });
        finishRun(run, aborted ? 'aborted' : 'error');
      }
    })();

    return response;
  } catch (err) {
    return Response.json(
      { ok: false, message: err instanceof Error ? err.message : '请求失败' },
      { status: 500 }
    );
  }
}
