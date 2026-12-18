export interface QuickActionOption {
  label: string;
  message: string;
  description?: string;
}

const FENCE_OPEN_RE = /^[ \t]*(```|~~~)[ \t]*actions[ \t]*$/i;
const FENCE_CLOSE_RE = /^[ \t]*(```|~~~)[ \t]*$/;
const BARE_ACTIONS_HEADER_RE = /^[ \t]*actions[ \t]*$/i;
const LEAKED_DSML_TAG_RE = /<\/?\s*[|｜]+\s*DSML\s*[|｜]+[^>]*>/gi;
const LEAKED_DSML_PARTIAL_RE = /<\/?\s*[|｜]+\s*DSML[^\n]*$/gi;

export function stripLeakedModelMarkup(text: string): string {
  if (!text) return text;
  if (!text.includes('DSML') && !text.includes('dsml')) return text;
  return text
    .replace(LEAKED_DSML_TAG_RE, '')
    .replace(LEAKED_DSML_PARTIAL_RE, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n');
}

function pushParsedActions(
  jsonText: string,
  target: QuickActionOption[],
  seen: Set<string>
): boolean {
  try {
    const parsed: unknown = JSON.parse(jsonText.trim());
    if (!Array.isArray(parsed)) return false;
    let matchedAny = false;
    for (const item of parsed) {
      if (
        item &&
        typeof item === 'object' &&
        typeof (item as Record<string, unknown>).label === 'string' &&
        typeof (item as Record<string, unknown>).message === 'string'
      ) {
        const rec = item as Record<string, unknown>;
        const label = (rec.label as string).trim();
        const message = (rec.message as string).trim();
        const description =
          typeof rec.description === 'string' && rec.description.trim()
            ? rec.description.trim()
            : undefined;
        if (label && message) {
          matchedAny = true;
          const key = `${label}\0${message}`;
          if (!seen.has(key) && target.length < 4) {
            seen.add(key);
            target.push({ label, message, ...(description ? { description } : {}) });
          }
        }
      }
    }
    return matchedAny;
  } catch {
    return false;
  }
}

/**
 * Starting at `startIdx`, finds a balanced JSON array `[...]` (respecting
 * string literals and escapes). Returns null if the first non-whitespace char
 * is not `[` or the array is not closed.
 */
export function extractBalancedJsonArray(
  text: string,
  startIdx: number
): { json: string; startIdx: number; endIdx: number } | null {
  let pos = startIdx;
  while (pos < text.length && /\s/.test(text[pos])) {
    pos += 1;
  }
  if (pos >= text.length || text[pos] !== '[') return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = pos; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '[') {
      depth += 1;
    } else if (ch === ']') {
      depth -= 1;
      if (depth === 0) {
        return {
          json: text.slice(pos, i + 1),
          startIdx: pos,
          endIdx: i + 1,
        };
      }
    }
  }

  return null;
}

function getLineRanges(text: string): Array<{ start: number; end: number; line: string }> {
  const ranges: Array<{ start: number; end: number; line: string }> = [];
  let start = 0;
  while (start <= text.length) {
    const nlIdx = text.indexOf('\n', start);
    if (nlIdx === -1) {
      ranges.push({ start, end: text.length, line: text.slice(start) });
      break;
    }
    ranges.push({ start, end: nlIdx, line: text.slice(start, nlIdx) });
    start = nlIdx + 1;
  }
  return ranges;
}

function findLineIndexCoveringOffset(
  ranges: Array<{ start: number; end: number; line: string }>,
  offset: number
): number {
  for (let i = 0; i < ranges.length; i += 1) {
    if (offset <= ranges[i].end) return i;
  }
  return ranges.length - 1;
}

export function extractQuickActions(rawContent: string): {
  displayContent: string;
  actions: QuickActionOption[];
} {
  if (!rawContent) return { displayContent: '', actions: [] };

  const normalized = stripLeakedModelMarkup(rawContent.replace(/\r\n/g, '\n'));
  const actions: QuickActionOption[] = [];
  const seen = new Set<string>();

  const ranges = getLineRanges(normalized);
  const keptChunks: string[] = [];
  let cursorLine = 0;

  while (cursorLine < ranges.length) {
    const current = ranges[cursorLine];
    const openFenceMatch = FENCE_OPEN_RE.exec(current.line);

    if (openFenceMatch) {
      const fenceToken = openFenceMatch[1];
      const bodyStartOffset =
        cursorLine + 1 < ranges.length ? ranges[cursorLine + 1].start : normalized.length;

      // 1) Look for a clean closing fence BEFORE any new opening fence
      let closingLineIdx = -1;
      for (let j = cursorLine + 1; j < ranges.length; j += 1) {
        if (FENCE_OPEN_RE.test(ranges[j].line)) {
          break;
        }
        const closeMatch = FENCE_CLOSE_RE.exec(ranges[j].line);
        if (closeMatch && closeMatch[1] === fenceToken) {
          closingLineIdx = j;
          break;
        }
      }

      if (closingLineIdx !== -1) {
        const bodyText = normalized.slice(bodyStartOffset, ranges[closingLineIdx].start);
        pushParsedActions(bodyText, actions, seen);
        cursorLine = closingLineIdx + 1;
        continue;
      }

      // 2) Unclosed ```actions block: try to parse a complete JSON array right after it
      //    so we only strip the actions block and preserve any subsequent prose or blocks.
      const balanced = extractBalancedJsonArray(normalized, bodyStartOffset);
      if (balanced && pushParsedActions(balanced.json, actions, seen)) {
        const endLineIdx = findLineIndexCoveringOffset(ranges, balanced.endIdx - 1);
        let nextLineIdx = endLineIdx + 1;
        if (
          nextLineIdx < ranges.length &&
          FENCE_CLOSE_RE.test(ranges[nextLineIdx].line)
        ) {
          nextLineIdx += 1;
        }
        cursorLine = nextLineIdx;
        continue;
      }

      // 3) Unclosed and incomplete (e.g. mid-stream or truncated mid-JSON):
      //    hide up to the next blank line followed by non-JSON prose, or EOF.
      let skipTo = ranges.length;
      for (let j = cursorLine + 1; j < ranges.length; j += 1) {
        if (FENCE_OPEN_RE.test(ranges[j].line)) {
          skipTo = j;
          break;
        }
        if (
          !ranges[j].line.trim() &&
          j + 1 < ranges.length &&
          ranges[j + 1].line.trim() &&
          !/^[ \t]*[\[{"]/.test(ranges[j + 1].line)
        ) {
          skipTo = j + 1;
          break;
        }
      }
      cursorLine = skipTo;
      continue;
    }

    // Bare/unfenced `actions` header followed immediately by a valid quick-action JSON array
    if (BARE_ACTIONS_HEADER_RE.test(current.line) && cursorLine + 1 < ranges.length) {
      const nextOffset = ranges[cursorLine + 1].start;
      const balanced = extractBalancedJsonArray(normalized, nextOffset);
      if (balanced && pushParsedActions(balanced.json, actions, seen)) {
        const endLineIdx = findLineIndexCoveringOffset(ranges, balanced.endIdx - 1);
        cursorLine = endLineIdx + 1;
        continue;
      }
    }

    keptChunks.push(current.line);
    cursorLine += 1;
  }

  // Also strip any partial trailing ` ```actions` that hasn't finished its header line yet (mid-stream)
  let displayContent = keptChunks
    .join('\n')
    .replace(/(?:^|\n)[ \t]*(?:```|~~~)[ \t]*actions[^\n]*$/i, '')
    .replace(/\n{3,}/g, '\n\n')
    .trimEnd();

  displayContent = displayContent.replace(/^\n+/, '');

  return {
    displayContent,
    actions,
  };
}
