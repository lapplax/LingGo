export function isTableRowLine(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.includes('|') && trimmed.length >= 2;
}

export function splitTableCells(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
  return trimmed.split('|').map((c) => c.trim());
}

export function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|') || !trimmed.includes('-')) return false;
  const cells = splitTableCells(trimmed);
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

export const HEADING_REGEX = /^(#{1,6})\s+(.*)$/;
export const HR_REGEX = /^(-{3,}|\*{3,}|_{3,})\s*$/;

/**
 * 将规范化后的 Markdown 文本切分为顶层独立语法块，保证围栏代码块、表格、引用与连续列表不被拆断。
 * 流式输出时可对前置已稳定块按字符串复用缓存，每帧仅重解析最后一个活跃块。
 */
export function splitMarkdownBlocks(normalized: string): string[] {
  if (!normalized) return [];
  const lines = normalized.split('\n');
  const blocks: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const prevI = i;
    const line = lines[i];

    if (!line.trim()) {
      i++;
      continue;
    }

    if (line.trimStart().startsWith('```')) {
      const start = i;
      i++;
      while (i < lines.length && !lines[i].trimStart().startsWith('```')) {
        i++;
      }
      if (i < lines.length) i++;
      blocks.push(lines.slice(start, i).join('\n'));
      continue;
    }

    if (HR_REGEX.test(line.trim())) {
      blocks.push(line);
      i++;
      continue;
    }

    if (
      isTableRowLine(line) &&
      i + 1 < lines.length &&
      isTableSeparatorLine(lines[i + 1])
    ) {
      const start = i;
      i += 2;
      while (i < lines.length && lines[i].trim() && isTableRowLine(lines[i])) {
        i++;
      }
      blocks.push(lines.slice(start, i).join('\n'));
      continue;
    }

    if (HEADING_REGEX.test(line)) {
      blocks.push(line);
      i++;
      continue;
    }

    if (line.trimStart().startsWith('> ')) {
      const start = i;
      while (i < lines.length && lines[i].trimStart().startsWith('> ')) {
        i++;
      }
      blocks.push(lines.slice(start, i).join('\n'));
      continue;
    }

    if (/^\s*[-*•]\s+/.test(line)) {
      const start = i;
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
        i++;
      }
      blocks.push(lines.slice(start, i).join('\n'));
      continue;
    }

    if (/^\s*\d+\.\s+/.test(line)) {
      const start = i;
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        i++;
      }
      blocks.push(lines.slice(start, i).join('\n'));
      continue;
    }

    const start = i;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trimStart().startsWith('```') &&
      !HR_REGEX.test(lines[i].trim()) &&
      !(
        isTableRowLine(lines[i]) &&
        i + 1 < lines.length &&
        isTableSeparatorLine(lines[i + 1])
      ) &&
      !HEADING_REGEX.test(lines[i]) &&
      !lines[i].trimStart().startsWith('> ') &&
      !/^\s*[-*•]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i])
    ) {
      i++;
    }

    if (i > start) {
      blocks.push(lines.slice(start, i).join('\n'));
    } else if (i === prevI) {
      blocks.push(lines[i]);
      i++;
    }
  }

  return blocks;
}
