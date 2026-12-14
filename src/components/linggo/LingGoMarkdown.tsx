'use client';

import React from 'react';
import Link from 'next/link';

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

function isTableRowLine(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.includes('|') && trimmed.length >= 2;
}

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|') || !trimmed.includes('-')) return false;
  const cells = splitTableCells(trimmed);
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function splitTableCells(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
  return trimmed.split('|').map((c) => c.trim());
}

const HEADING_REGEX = /^(#{1,6})\s+(.*)$/;
const HR_REGEX = /^(-{3,}|\*{3,}|_{3,})\s*$/;

export default function LingGoMarkdown({ content }: SafeMarkdownProps) {
  const normalized = content.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const prevI = i;
    const line = lines[i];

    if (!line.trim()) {
      i++;
      continue;
    }

    if (line.trimStart().startsWith('```')) {
      const lang = line.trimStart().slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trimStart().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push(
        <pre
          key={`b-${blockKey++}`}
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
      continue;
    }

    if (HR_REGEX.test(line.trim())) {
      blocks.push(
        <hr
          key={`b-${blockKey++}`}
          className="my-2.5 border-0 border-t border-[#e8e1d1] dark:border-[#323642]"
        />
      );
      i++;
      continue;
    }

    if (
      isTableRowLine(line) &&
      i + 1 < lines.length &&
      isTableSeparatorLine(lines[i + 1])
    ) {
      const headerCells = splitTableCells(line);
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i].trim() && isTableRowLine(lines[i])) {
        bodyRows.push(splitTableCells(lines[i]));
        i++;
      }
      const key = `b-${blockKey++}`;
      blocks.push(
        <div
          key={key}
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
                    {renderInline(cell, `${key}-th-${ci}`)}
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
                      {renderInline(row[ci] ?? '', `${key}-td-${ri}-${ci}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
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
      blocks.push(
        <div key={`b-${blockKey++}`} className={cls}>
          {renderInline(headingMatch[2], `h-${blockKey}`)}
        </div>
      );
      i++;
      continue;
    }

    if (line.trimStart().startsWith('> ')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trimStart().startsWith('> ')) {
        quoteLines.push(lines[i].trimStart().slice(2));
        i++;
      }
      blocks.push(
        <blockquote
          key={`b-${blockKey++}`}
          className="my-1.5 border-l-2 border-blue-400 pl-2.5 text-neutral-600 dark:text-neutral-300"
        >
          {renderInline(quoteLines.join(' '), `q-${blockKey}`)}
        </blockquote>
      );
      continue;
    }

    if (/^\s*[-*•]\s+/.test(line)) {
      const listItems: string[] = [];
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
        listItems.push(lines[i].replace(/^\s*[-*•]\s+/, ''));
        i++;
      }
      blocks.push(
        <ul key={`b-${blockKey++}`} className="my-1.5 list-disc space-y-1 pl-4">
          {listItems.map((item, idx) => (
            <li key={idx}>{renderInline(item, `ul-${blockKey}-${idx}`)}</li>
          ))}
        </ul>
      );
      continue;
    }

    if (/^\s*\d+\.\s+/.test(line)) {
      const listItems: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        listItems.push(lines[i].replace(/^\s*\d+\.\s+/, ''));
        i++;
      }
      blocks.push(
        <ol key={`b-${blockKey++}`} className="my-1.5 list-decimal space-y-1 pl-4">
          {listItems.map((item, idx) => (
            <li key={idx}>{renderInline(item, `ol-${blockKey}-${idx}`)}</li>
          ))}
        </ol>
      );
      continue;
    }

    const paraLines: string[] = [];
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
      paraLines.push(lines[i]);
      i++;
    }

    if (paraLines.length > 0) {
      blocks.push(
        <p key={`b-${blockKey++}`} className="my-1 whitespace-pre-wrap break-words">
          {renderInline(paraLines.join('\n'), `p-${blockKey}`)}
        </p>
      );
    }

    if (i === prevI) {
      blocks.push(
        <p key={`b-${blockKey++}`} className="my-1 whitespace-pre-wrap break-words">
          {renderInline(lines[i], `fb-${blockKey}`)}
        </p>
      );
      i++;
    }
  }

  return <div className="space-y-0.5 text-[13px] leading-relaxed">{blocks}</div>;
}
