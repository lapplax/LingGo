'use client';

import React from 'react';
import Link from 'next/link';
import {
  HEADING_REGEX,
  HR_REGEX,
  isTableRowLine,
  isTableSeparatorLine,
  splitMarkdownBlocks,
  splitTableCells,
} from './markdown-blocks';

export { splitMarkdownBlocks };

interface SafeMarkdownProps {
  content: string;
}

function sanitizeHref(raw: string): { href: string; external: boolean } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return { href: trimmed, external: false };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return { href: parsed.toString(), external: true };
    }
    return null;
  } catch {
    return null;
  }
}

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRegex =
    /(`[^`\n]+`)|(\[([^\]]+)\]\(([^)\s]+)\))|(\*\*([^*\n]+)\*\*)|(\*([^*\n]+)\*)|(https?:\/\/[^\s<>)"]+)/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let tokenIdx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const key = `${keyPrefix}-${tokenIdx++}`;
    if (match[1]) {
      nodes.push(
        <code
          key={key}
          className="rounded bg-black/5 px-1.5 py-0.5 font-mono text-[0.85em] text-neutral-900 dark:bg-white/10 dark:text-neutral-100"
        >
          {match[1].slice(1, -1)}
        </code>
      );
    } else if (match[2]) {
      const label = match[3];
      const safe = sanitizeHref(match[4]);
      if (safe) {
        nodes.push(
          safe.external ? (
            <a
              key={key}
              href={safe.href}
              target="_blank"
              rel="noopener noreferrer"
              className="underline decoration-amber-500/70 underline-offset-2 text-blue-700 hover:text-blue-800 dark:text-[#2563eb] dark:hover:text-[#ffe466]"
            >
              {label}
            </a>
          ) : (
            <Link
              key={key}
              href={safe.href}
              className="underline decoration-amber-500/70 underline-offset-2 text-blue-700 hover:text-blue-800 dark:text-[#2563eb] dark:hover:text-[#ffe466]"
            >
              {label}
            </Link>
          )
        );
      } else {
        nodes.push(label);
      }
    } else if (match[5]) {
      nodes.push(
        <strong key={key} className="font-semibold text-neutral-950 dark:text-neutral-50">
          {match[6]}
        </strong>
      );
    } else if (match[7]) {
      nodes.push(
        <em key={key} className="italic">
          {match[8]}
        </em>
      );
    } else if (match[9]) {
      const safe = sanitizeHref(match[9]);
      if (safe && safe.external) {
        nodes.push(
          <a
            key={key}
            href={safe.href}
            target="_blank"
            rel="noopener noreferrer"
            className="underline decoration-amber-500/70 underline-offset-2 break-all text-blue-700 hover:text-blue-800 dark:text-[#2563eb] dark:hover:text-[#ffe466]"
          >
            {match[9]}
          </a>
        );
      } else {
        nodes.push(match[9]);
      }
    }

    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

const MAX_BLOCK_CACHE_SIZE = 512;
const blockRenderCache = new Map<string, React.ReactNode>();

function parseSingleBlock(blockText: string, keyPrefix: string): React.ReactNode {
  const lines = blockText.split('\n');
  const line = lines[0] ?? '';

  if (line.trimStart().startsWith('```')) {
    const lang = line.trimStart().slice(3).trim();
    const hasClosing =
      lines.length > 1 && lines[lines.length - 1].trimStart().startsWith('```');
    const codeLines = hasClosing ? lines.slice(1, -1) : lines.slice(1);
    return (
      <pre
        key={keyPrefix}
        className="my-2 overflow-x-auto rounded-lg border border-[#e6dfd0] bg-[#18191e] p-2.5 font-mono text-xs leading-relaxed text-neutral-100 dark:border-[#2e323d]"
      >
        {lang && (
          <div className="mb-1 text-[10px] uppercase tracking-wider text-neutral-400">
            {lang}
          </div>
        )}
        <code>{codeLines.join('\n')}</code>
      </pre>
    );
  }

  if (HR_REGEX.test(line.trim())) {
    return (
      <hr
        key={keyPrefix}
        className="my-2.5 border-0 border-t border-[#e8e1d1] dark:border-[#323642]"
      />
    );
  }

  if (
    isTableRowLine(line) &&
    lines.length >= 2 &&
    isTableSeparatorLine(lines[1])
  ) {
    const headerCells = splitTableCells(line);
    const bodyRows = lines.slice(2).map((rowLine) => splitTableCells(rowLine));
    return (
      <div
        key={keyPrefix}
        className="my-2 overflow-x-auto rounded-lg border border-[#e8e1d1] dark:border-[#323642]"
      >
        <table className="w-full border-collapse text-left text-xs">
          <thead className="bg-[#f8f4e8] text-neutral-800 dark:bg-[#262933] dark:text-neutral-100">
            <tr>
              {headerCells.map((cell, ci) => (
                <th
                  key={ci}
                  className="border-b border-[#e8e1d1] px-2.5 py-1.5 font-semibold whitespace-nowrap dark:border-[#323642]"
                >
                  {renderInline(cell, `${keyPrefix}-th-${ci}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#efe9da] dark:divide-[#2e323d]">
            {bodyRows.map((row, ri) => (
              <tr
                key={ri}
                className="bg-white/70 hover:bg-[#fcfbf7] dark:bg-transparent dark:hover:bg-white/5"
              >
                {headerCells.map((_, ci) => (
                  <td
                    key={ci}
                    className="px-2.5 py-1.5 align-top text-neutral-700 dark:text-neutral-200"
                  >
                    {renderInline(row[ci] ?? '', `${keyPrefix}-td-${ri}-${ci}`)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  const headingMatch = HEADING_REGEX.exec(line);
  if (headingMatch) {
    const level = headingMatch[1].length;
    const cls =
      level === 1
        ? 'text-base font-bold mt-2 mb-1'
        : level === 2
          ? 'text-sm font-bold mt-2 mb-1'
          : 'text-[13px] font-semibold mt-1.5 mb-0.5';
    return (
      <div key={keyPrefix} className={cls}>
        {renderInline(headingMatch[2], `${keyPrefix}-h`)}
      </div>
    );
  }

  if (line.trimStart().startsWith('> ')) {
    const quoteLines = lines.map((l) => l.trimStart().slice(2));
    return (
      <blockquote
        key={keyPrefix}
        className="my-1.5 border-l-2 border-blue-400 pl-2.5 text-neutral-600 dark:text-neutral-300"
      >
        {renderInline(quoteLines.join(' '), `${keyPrefix}-q`)}
      </blockquote>
    );
  }

  if (/^\s*[-*•]\s+/.test(line)) {
    const listItems = lines.map((l) => l.replace(/^\s*[-*•]\s+/, ''));
    return (
      <ul key={keyPrefix} className="my-1.5 list-disc space-y-1 pl-4">
        {listItems.map((item, idx) => (
          <li key={idx}>{renderInline(item, `${keyPrefix}-ul-${idx}`)}</li>
        ))}
      </ul>
    );
  }

  if (/^\s*\d+\.\s+/.test(line)) {
    const listItems = lines.map((l) => l.replace(/^\s*\d+\.\s+/, ''));
    return (
      <ol key={keyPrefix} className="my-1.5 list-decimal space-y-1 pl-4">
        {listItems.map((item, idx) => (
          <li key={idx}>{renderInline(item, `${keyPrefix}-ol-${idx}`)}</li>
        ))}
      </ol>
    );
  }

  return (
    <p key={keyPrefix} className="my-1 whitespace-pre-wrap break-words">
      {renderInline(blockText, `${keyPrefix}-p`)}
    </p>
  );
}

function renderStableCachedBlock(blockText: string, index: number): React.ReactNode {
  const cached = blockRenderCache.get(blockText);
  if (cached !== undefined) {
    blockRenderCache.delete(blockText);
    blockRenderCache.set(blockText, cached);
    return <React.Fragment key={`sb-${index}`}>{cached}</React.Fragment>;
  }
  const node = parseSingleBlock(blockText, 'stable');
  if (blockRenderCache.size >= MAX_BLOCK_CACHE_SIZE) {
    const oldestKey = blockRenderCache.keys().next().value;
    if (oldestKey !== undefined) blockRenderCache.delete(oldestKey);
  }
  blockRenderCache.set(blockText, node);
  return <React.Fragment key={`sb-${index}`}>{node}</React.Fragment>;
}

const LingGoMarkdown = React.memo(function LingGoMarkdown({
  content,
}: SafeMarkdownProps) {
  const normalized = content.replace(/\r\n/g, '\n');
  const rawBlocks = splitMarkdownBlocks(normalized);
  if (rawBlocks.length === 0) {
    return <div className="space-y-0.5 text-[13px] leading-relaxed" />;
  }

  const lastIndex = rawBlocks.length - 1;
  const blocks: React.ReactNode[] = new Array(rawBlocks.length);
  for (let i = 0; i < lastIndex; i += 1) {
    blocks[i] = renderStableCachedBlock(rawBlocks[i], i);
  }
  blocks[lastIndex] = parseSingleBlock(rawBlocks[lastIndex], `tail-${lastIndex}`);

  return <div className="space-y-0.5 text-[13px] leading-relaxed">{blocks}</div>;
});

export default LingGoMarkdown;
