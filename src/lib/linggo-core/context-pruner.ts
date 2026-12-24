import type { AgentMessage } from '@earendil-works/pi-agent-core';
import type {
  AssistantMessage,
  ImageContent,
  JsonObject,
  TextContent,
  ToolCall,
  ToolResultMessage,
} from '@earendil-works/pi-ai';
import type {
  ResponsesInputContentPart,
  ResponsesInputItem,
} from './responses-client';

export interface PruneAgentContextOptions {
  /** 最多保留多少张最新的 input_image（默认 2 张） */
  maxImages?: number;
  /** 最近多少条 function_call_output 保持原样不折叠 */
  keepRecentToolOutputs?: number;
  /** 超过该字符数的旧 function_call_output 会被折叠为紧凑摘要 */
  foldToolOutputThreshold?: number;
  /** 上下文总字符软上限 */
  maxTotalChars?: number;
}

function foldLargeToolOutputJson(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return raw;
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const compact: Record<string, unknown> = {
        _foldedForContextBudget: true,
      };
      const keepKeys = [
        'ok',
        'summary',
        'sectionId',
        'widgetId',
        'widgetCount',
        'autoCalibratedCount',
        'matchedCount',
        'totalSlices',
        'regionCount',
        'sectionCount',
        'modalsCount',
        'diagnosticsCount',
        'availableSliceAssetsCount',
        'writtenToDraft',
        'targetKey',
        'updatedParts',
        'sectionSummaries',
        'errorMessage',
        'code',
      ];
      for (const k of keepKeys) {
        if (parsed[k] !== undefined) {
          compact[k] = parsed[k];
        }
      }
      compact.note =
        '该历史工具返回体较大，已为节省上下文自动折叠；如需重新查看完整明细可再次调用对应只读工具。';
      return JSON.stringify(compact);
    }
  } catch {
    // non-JSON output
  }
  return `${trimmed.slice(0, 480)}\n...[历史工具结果过长，已自动折叠以节省上下文]`;
}

function estimateItemChars(item: ResponsesInputItem): number {
  if (item.type === 'function_call') {
    return (item.name?.length ?? 0) + (item.arguments?.length ?? 0) + 40;
  }
  if (item.type === 'function_call_output') {
    return (item.output?.length ?? 0) + 40;
  }
  if (typeof item.content === 'string') {
    return item.content.length + 24;
  }
  let total = 24;
  for (const part of item.content) {
    if (part.type === 'input_text') {
      total += part.text.length;
    } else if (part.type === 'input_image') {
      total += 4500;
    }
  }
  return total;
}

export function pruneAgentContext(
  items: ReadonlyArray<ResponsesInputItem>,
  options?: PruneAgentContextOptions
): {
  items: ResponsesInputItem[];
  strippedImages: number;
  foldedToolOutputs: number;
  droppedEarlyItems: number;
} {
  const maxImages = options?.maxImages ?? 2;
  const keepRecentToolOutputs = options?.keepRecentToolOutputs ?? 4;
  const foldThreshold = options?.foldToolOutputThreshold ?? 1800;
  const maxTotalChars = options?.maxTotalChars ?? 220_000;

  let strippedImages = 0;
  let foldedToolOutputs = 0;
  let droppedEarlyItems = 0;

  const imageLocations: Array<{ itemIdx: number; partIdx: number }> = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it.type === 'message' && Array.isArray(it.content)) {
      for (let p = 0; p < it.content.length; p++) {
        if (it.content[p].type === 'input_image') {
          imageLocations.push({ itemIdx: i, partIdx: p });
        }
      }
    }
  }
  const keepImageSet = new Set(
    imageLocations
      .slice(Math.max(0, imageLocations.length - maxImages))
      .map((loc) => `${loc.itemIdx}:${loc.partIdx}`)
  );

  const toolOutputIndices: number[] = [];
  for (let i = 0; i < items.length; i++) {
    if (items[i].type === 'function_call_output') {
      toolOutputIndices.push(i);
    }
  }
  const protectedToolOutputSet = new Set(
    toolOutputIndices.slice(Math.max(0, toolOutputIndices.length - keepRecentToolOutputs))
  );

  let nextItems: ResponsesInputItem[] = items.map((it, idx) => {
    if (it.type === 'message' && Array.isArray(it.content)) {
      let changed = false;
      const nextParts: ResponsesInputContentPart[] = [];
      for (let p = 0; p < it.content.length; p++) {
        const part = it.content[p];
        if (part.type === 'input_image' && !keepImageSet.has(`${idx}:${p}`)) {
          changed = true;
          strippedImages += 1;
          nextParts.push({
            type: 'input_text',
            text: '[历史图片已自动释放以节省上下文；如需重看请重新调用对应看图工具]',
          });
        } else {
          nextParts.push(part);
        }
      }
      return changed ? { ...it, content: nextParts } : it;
    }

    if (
      it.type === 'function_call_output' &&
      !protectedToolOutputSet.has(idx) &&
      it.output.length > foldThreshold
    ) {
      foldedToolOutputs += 1;
      return {
        ...it,
        output: foldLargeToolOutputJson(it.output),
      };
    }

    return it;
  });

  const charLens = nextItems.map((it) => estimateItemChars(it));
  let totalChars = 0;
  for (let i = 0; i < charLens.length; i++) totalChars += charLens[i];

  if (totalChars > maxTotalChars) {
    nextItems = nextItems.map((it, idx) => {
      if (
        it.type === 'function_call_output' &&
        idx < nextItems.length - 2 &&
        it.output.length > 900
      ) {
        foldedToolOutputs += 1;
        const foldedItem = { ...it, output: foldLargeToolOutputJson(it.output) };
        const nextLen = estimateItemChars(foldedItem);
        totalChars += nextLen - charLens[idx];
        charLens[idx] = nextLen;
        return foldedItem;
      }
      return it;
    });
  }

  let startIdx = 0;
  while (totalChars > maxTotalChars && nextItems.length - startIdx > 6) {
    let nextSafeCut = -1;
    for (let i = startIdx + 1; i < nextItems.length - 4; i++) {
      const it = nextItems[i];
      if (it.type === 'message' && it.role === 'user') {
        const isSysInject =
          Array.isArray(it.content) &&
          it.content.some(
            (p) => p.type === 'input_text' && p.text.startsWith('[系统看图注入]')
          );
        if (!isSysInject) {
          nextSafeCut = i;
          break;
        }
      }
    }
    if (nextSafeCut <= startIdx) break;
    for (let i = startIdx; i < nextSafeCut; i++) {
      totalChars -= charLens[i];
    }
    droppedEarlyItems += nextSafeCut - startIdx;
    startIdx = nextSafeCut;
  }

  if (startIdx > 0) {
    nextItems = nextItems.slice(startIdx);
  }

  return {
    items: nextItems,
    strippedImages,
    foldedToolOutputs,
    droppedEarlyItems,
  };
}

function foldLargeToolCallArgs(args: JsonObject): JsonObject {
  const compact: JsonObject = {
    _foldedArgsForContextBudget: true,
  };
  const keepKeys = [
    'sectionId',
    'sectionName',
    'name',
    'widgetId',
    'widgetType',
    'modalId',
    'locale',
    'layoutMode',
    'slug',
    'id',
    'targetKey',
    'mode',
  ];
  for (const key of keepKeys) {
    const val = args[key];
    if (
      typeof val === 'string' ||
      typeof val === 'number' ||
      typeof val === 'boolean'
    ) {
      compact[key] = val;
    }
  }
  if (Array.isArray(args.widgets)) {
    compact.widgetCount = args.widgets.length;
  }
  if (Array.isArray(args.sections)) {
    compact.sectionCount = args.sections.length;
  }
  if (args.header && typeof args.header === 'object') {
    compact.hasHeader = true;
  }
  if (args.floatingSidebar && typeof args.floatingSidebar === 'object') {
    compact.hasFloatingSidebar = true;
  }
  if (args.footer && typeof args.footer === 'object') {
    compact.hasFooter = true;
  }
  return compact;
}

function estimatePiMessageChars(msg: AgentMessage): number {
  if (msg.role === 'system') {
    if (typeof msg.content === 'string') return msg.content.length + 32;
    return msg.content.reduce((sum, p) => sum + p.text.length, 32);
  }
  if (msg.role === 'user') {
    if (typeof msg.content === 'string') return msg.content.length + 24;
    return msg.content.reduce(
      (sum, p) => sum + (p.type === 'text' ? p.text.length : 4500),
      24
    );
  }
  if (msg.role === 'assistant') {
    let total = 24;
    for (const block of msg.content) {
      if (block.type === 'text') total += block.text.length;
      else if (block.type === 'thinking') total += block.thinking.length;
      else if (block.type === 'toolCall') {
        total += block.name.length + JSON.stringify(block.arguments ?? {}).length + 32;
      }
    }
    return total;
  }
  if (msg.role === 'toolResult') {
    return msg.content.reduce(
      (sum, p) => sum + (p.type === 'text' ? p.text.length : 4500),
      32
    );
  }
  return 64;
}

export function prunePiAgentMessages(
  messages: ReadonlyArray<AgentMessage>,
  options?: PruneAgentContextOptions & {
    keepRecentToolCallTurns?: number;
    foldToolCallArgsThreshold?: number;
  }
): {
  messages: AgentMessage[];
  strippedImages: number;
  foldedToolOutputs: number;
  foldedToolCallArgs: number;
  droppedEarlyItems: number;
} {
  const maxImages = options?.maxImages ?? 2;
  const keepRecentToolOutputs = options?.keepRecentToolOutputs ?? 14;
  const foldThreshold = options?.foldToolOutputThreshold ?? 6000;
  const keepRecentToolCallTurns = options?.keepRecentToolCallTurns ?? 8;
  const foldArgsThreshold = options?.foldToolCallArgsThreshold ?? 6000;
  const maxTotalChars = options?.maxTotalChars ?? 280_000;

  let strippedImages = 0;
  let foldedToolOutputs = 0;
  let foldedToolCallArgs = 0;
  let droppedEarlyItems = 0;

  const imageLocs: Array<{ msgIdx: number; partIdx: number }> = [];
  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i];
    if (
      (msg.role === 'user' || msg.role === 'toolResult') &&
      Array.isArray(msg.content)
    ) {
      for (let p = 0; p < msg.content.length; p++) {
        if (msg.content[p].type === 'image') {
          imageLocs.push({ msgIdx: i, partIdx: p });
        }
      }
    }
  }
  const keepImageSet = new Set(
    imageLocs
      .slice(Math.max(0, imageLocs.length - maxImages))
      .map((loc) => `${loc.msgIdx}:${loc.partIdx}`)
  );

  const toolResultIndices: number[] = [];
  const assistantToolCallIndices: number[] = [];
  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i];
    if (msg.role === 'toolResult') {
      toolResultIndices.push(i);
    } else if (
      msg.role === 'assistant' &&
      msg.content.some((b) => b.type === 'toolCall')
    ) {
      assistantToolCallIndices.push(i);
    }
  }
  const protectedToolResultSet = new Set(
    toolResultIndices.slice(
      Math.max(0, toolResultIndices.length - keepRecentToolOutputs)
    )
  );
  const protectedAssistantToolCallSet = new Set(
    assistantToolCallIndices.slice(
      Math.max(0, assistantToolCallIndices.length - keepRecentToolCallTurns)
    )
  );

  const charLens = new Array<number>(messages.length);
  let totalChars = 0;

  let nextMessages: AgentMessage[] = messages.map((msg, idx) => {
    if (msg.role === 'user' && Array.isArray(msg.content)) {
      let changed = false;
      const nextParts: (TextContent | ImageContent)[] = msg.content.map(
        (part, pIdx) => {
          if (part.type === 'image' && !keepImageSet.has(`${idx}:${pIdx}`)) {
            changed = true;
            strippedImages += 1;
            return {
              type: 'text',
              text: '[历史图片已自动释放以节省上下文；如需重看请重新调用对应看图工具]',
            };
          }
          return part;
        }
      );
      const resMsg = changed ? { ...msg, content: nextParts } : msg;
      const len = estimatePiMessageChars(resMsg);
      charLens[idx] = len;
      totalChars += len;
      return resMsg;
    }

    if (msg.role === 'toolResult') {
      const tr = msg as ToolResultMessage;
      let changed = false;
      const shouldFoldText = !protectedToolResultSet.has(idx);
      const nextParts: (TextContent | ImageContent)[] = tr.content.map(
        (part, pIdx) => {
          if (part.type === 'image' && !keepImageSet.has(`${idx}:${pIdx}`)) {
            changed = true;
            strippedImages += 1;
            return {
              type: 'text',
              text: '[历史图片已自动释放以节省上下文；如需重看请重新调用对应看图工具]',
            };
          }
          if (
            part.type === 'text' &&
            shouldFoldText &&
            part.text.length > foldThreshold
          ) {
            changed = true;
            foldedToolOutputs += 1;
            return {
              type: 'text',
              text: foldLargeToolOutputJson(part.text),
            };
          }
          return part;
        }
      );
      const resMsg = changed ? { ...tr, content: nextParts } : tr;
      const len = estimatePiMessageChars(resMsg);
      charLens[idx] = len;
      totalChars += len;
      return resMsg;
    }

    if (msg.role === 'assistant') {
      const am = msg as AssistantMessage;
      const allowFoldArgs = !protectedAssistantToolCallSet.has(idx);
      let changed = false;
      let msgChars = 24;
      const nextBlocks = am.content.map((block) => {
        if (block.type === 'text') {
          msgChars += block.text.length;
          return block;
        }
        if (block.type === 'thinking') {
          msgChars += block.thinking.length;
          return block;
        }
        if (block.type === 'toolCall') {
          const serializedLen = JSON.stringify(block.arguments ?? {}).length;
          if (allowFoldArgs && serializedLen > foldArgsThreshold) {
            changed = true;
            foldedToolCallArgs += 1;
            const foldedArgs = foldLargeToolCallArgs(block.arguments ?? {});
            msgChars += block.name.length + JSON.stringify(foldedArgs).length + 32;
            const folded: ToolCall = {
              ...block,
              arguments: foldedArgs,
            };
            return folded;
          }
          msgChars += block.name.length + serializedLen + 32;
          return block;
        }
        return block;
      });
      charLens[idx] = msgChars;
      totalChars += msgChars;
      return changed ? { ...am, content: nextBlocks } : am;
    }

    const len = estimatePiMessageChars(msg);
    charLens[idx] = len;
    totalChars += len;
    return msg;
  });

  if (totalChars > maxTotalChars) {
    let bodyStart = 0;
    while (
      bodyStart < nextMessages.length &&
      nextMessages[bodyStart].role === 'system'
    ) {
      bodyStart += 1;
    }
    let curStart = bodyStart;
    while (totalChars > maxTotalChars && nextMessages.length - curStart > 6) {
      let nextUserCut = -1;
      for (let i = curStart + 1; i < nextMessages.length - 4; i++) {
        if (nextMessages[i].role === 'user') {
          nextUserCut = i;
          break;
        }
      }
      if (nextUserCut <= curStart) break;
      for (let i = curStart; i < nextUserCut; i++) {
        totalChars -= charLens[i];
      }
      droppedEarlyItems += nextUserCut - curStart;
      curStart = nextUserCut;
    }
    if (curStart > bodyStart) {
      nextMessages = [
        ...nextMessages.slice(0, bodyStart),
        ...nextMessages.slice(curStart),
      ];
    }
  }

  return {
    messages: nextMessages,
    strippedImages,
    foldedToolOutputs,
    foldedToolCallArgs,
    droppedEarlyItems,
  };
}
