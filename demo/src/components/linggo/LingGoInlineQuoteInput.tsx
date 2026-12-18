'use client';

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';

export interface AgentInlineQuoteInputHandle {
  focus: () => void;
  insertQuote: (text: string) => void;
}

export interface AgentInlineQuoteInputProps {
  value: string;
  onChange: (nextValue: string) => void;
  placeholder?: string;
  disabled?: boolean;
  isStreaming?: boolean;
  onSubmit?: () => void;
  onPasteImages?: (files: File[]) => void;
}

export type LingGoInlineQuoteInputHandle = AgentInlineQuoteInputHandle;
export type LingGoInlineQuoteInputProps = AgentInlineQuoteInputProps;

function createQuotePillElement(quoteText: string): HTMLSpanElement {
  const pill = document.createElement('span');
  pill.contentEditable = 'false';
  pill.dataset.quotePill = 'true';
  pill.dataset.quoteText = quoteText;
  pill.title = quoteText;
  pill.className =
    'mx-0.5 inline-flex max-w-[260px] select-none items-center gap-1 rounded-[6px] border border-[#c7ddf5] bg-[#e8f1fb] px-1.5 py-[1px] align-middle text-[12px] leading-[1.35] text-[#1d5fa7] dark:border-[#324660]/80 dark:bg-[#1f2c3d] dark:text-[#7cc4ff]';

  const mark = document.createElement('span');
  mark.className = 'shrink-0 font-serif text-[13px] font-semibold leading-none opacity-85';
  mark.textContent = '“';

  const label = document.createElement('span');
  label.className = 'min-w-0 truncate';
  label.textContent = quoteText.replace(/\s+/g, ' ').trim();

  const removeBtn = document.createElement('button');
  removeBtn.type = 'button';
  removeBtn.dataset.quoteRemove = 'true';
  removeBtn.setAttribute('aria-label', '移除引用');
  removeBtn.className =
    'ml-0.5 shrink-0 cursor-pointer rounded px-0.5 text-[11px] leading-none opacity-55 transition hover:bg-black/10 hover:opacity-100 dark:hover:bg-white/10';
  removeBtn.textContent = '×';

  pill.appendChild(mark);
  pill.appendChild(label);
  pill.appendChild(removeBtn);
  return pill;
}

function serializeEditorContent(root: HTMLElement): string {
  const parts: string[] = [];

  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const txt = (node.textContent ?? '').replace(/\u00A0/g, ' ');
      if (txt) parts.push(txt);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;

    const el = node as HTMLElement;
    if (el.dataset.quotePill === 'true') {
      const qText = (el.dataset.quoteText ?? '').trim();
      if (qText) {
        const prev = parts[parts.length - 1] ?? '';
        if (prev && !prev.endsWith('\n')) {
          parts.push('\n');
        }
        const formatted = qText
          .split('\n')
          .map((line) => `> ${line}`)
          .join('\n');
        parts.push(`${formatted}\n`);
      }
      return;
    }

    const tag = el.tagName;
    if (tag === 'BR') {
      parts.push('\n');
      return;
    }

    const isBlock = tag === 'DIV' || tag === 'P';
    if (isBlock && parts.length > 0) {
      const prev = parts[parts.length - 1] ?? '';
      if (prev && !prev.endsWith('\n')) {
        parts.push('\n');
      }
    }

    for (let i = 0; i < el.childNodes.length; i += 1) {
      walk(el.childNodes[i]);
    }

    if (isBlock) {
      const last = parts[parts.length - 1] ?? '';
      if (last && !last.endsWith('\n')) {
        parts.push('\n');
      }
    }
  };

  for (let i = 0; i < root.childNodes.length; i += 1) {
    walk(root.childNodes[i]);
  }

  return parts
    .join('')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^[ \t]+\n/gm, '\n')
    .replace(/^\n+|\n+$/g, '');
}

function hydrateEditorFromValue(root: HTMLElement, value: string) {
  root.innerHTML = '';
  if (!value) return;

  const lines = value.replace(/\r\n/g, '\n').split('\n');
  let i = 0;
  let needLineBreak = false;

  while (i < lines.length) {
    if (/^> ?/.test(lines[i])) {
      const qLines: string[] = [];
      while (i < lines.length && /^> ?/.test(lines[i])) {
        qLines.push(lines[i].replace(/^> ?/, ''));
        i += 1;
      }
      const qText = qLines.join('\n').trim();
      if (qText) {
        if (needLineBreak) {
          root.appendChild(document.createElement('br'));
        }
        root.appendChild(createQuotePillElement(qText));
        root.appendChild(document.createTextNode('\u00A0'));
        needLineBreak = false;
      }
    } else {
      if (needLineBreak) {
        root.appendChild(document.createElement('br'));
      }
      if (lines[i].length > 0) {
        root.appendChild(document.createTextNode(lines[i]));
      }
      needLineBreak = true;
      i += 1;
    }
  }
}

const LingGoInlineQuoteInput = forwardRef<
  AgentInlineQuoteInputHandle,
  AgentInlineQuoteInputProps
>(function LingGoInlineQuoteInput(
  { value, onChange, placeholder, disabled = false, isStreaming = false, onSubmit, onPasteImages },
  ref
) {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const lastRangeRef = useRef<Range | null>(null);
  const lastSerializedRef = useRef<string>(value);
  const isComposingRef = useRef(false);
  const [hasContent, setHasContent] = useState(Boolean(value.trim()));

  const saveSelectionRange = useCallback(() => {
    const el = editorRef.current;
    if (!el || typeof window === 'undefined') return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (el.contains(range.startContainer) && el.contains(range.endContainer)) {
      lastRangeRef.current = range.cloneRange();
    }
  }, []);

  const syncFromDom = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    const hasPill = Boolean(el.querySelector('[data-quote-pill="true"]'));
    const rawText = (el.textContent ?? '').replace(/\u00A0/g, ' ').trim();
    const nonEmpty = hasPill || rawText.length > 0;
    setHasContent(nonEmpty);

    const serialized = nonEmpty ? serializeEditorContent(el) : '';
    lastSerializedRef.current = serialized;
    onChange(serialized);
  }, [onChange]);

  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    if (value === lastSerializedRef.current) return;
    hydrateEditorFromValue(el, value);
    lastSerializedRef.current = value;
    setHasContent(Boolean(value.trim()));
  }, [value]);

  const placeCaretAtEnd = useCallback(() => {
    const el = editorRef.current;
    if (!el || typeof window === 'undefined') return;
    el.focus();
    const sel = window.getSelection();
    if (!sel) return;
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
    lastRangeRef.current = range.cloneRange();
    el.scrollTop = el.scrollHeight;
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      focus: () => {
        placeCaretAtEnd();
      },
      insertQuote: (text: string) => {
        const el = editorRef.current;
        if (!el || disabled || typeof window === 'undefined') return;
        const clean = text.trim();
        if (!clean) return;

        el.focus();
        const sel = window.getSelection();
        if (!sel) return;

        let range: Range;
        if (
          lastRangeRef.current &&
          el.contains(lastRangeRef.current.startContainer) &&
          el.contains(lastRangeRef.current.endContainer)
        ) {
          range = lastRangeRef.current.cloneRange();
        } else {
          range = document.createRange();
          range.selectNodeContents(el);
          range.collapse(false);
        }

        range.deleteContents();
        const pill = createQuotePillElement(clean);
        const trailingSpace = document.createTextNode('\u00A0');
        const frag = document.createDocumentFragment();
        frag.appendChild(pill);
        frag.appendChild(trailingSpace);
        range.insertNode(frag);

        const nextRange = document.createRange();
        nextRange.setStartAfter(trailingSpace);
        nextRange.collapse(true);
        sel.removeAllRanges();
        sel.addRange(nextRange);
        lastRangeRef.current = nextRange.cloneRange();
        el.scrollTop = el.scrollHeight;

        syncFromDom();
      },
    }),
    [disabled, placeCaretAtEnd, syncFromDom]
  );

  return (
    <div
      className={`relative rounded-xl border transition-colors ${
        isStreaming
          ? 'bbg-linggo-input-scan cursor-not-allowed border-[#dcd7c9] bg-white/95 dark:border-[#2e2e2b] dark:bg-[#161615]'
          : disabled
            ? 'cursor-not-allowed border-neutral-200/80 bg-neutral-100/80 opacity-60 dark:border-[#2e2e2b] dark:bg-[#161615]'
            : 'border-[#dcd7c9] bg-white/95 shadow-[0_1px_2px_rgba(0,0,0,0.03)] focus-within:border-neutral-500 dark:border-[#2e2e2b] dark:bg-[#161615] dark:focus-within:border-neutral-400'
      }`}
    >
      {!hasContent && placeholder && (
        <div
          className={`pointer-events-none absolute inset-x-3 top-2 select-none text-[13px] leading-relaxed transition-opacity ${
            isStreaming
              ? 'text-neutral-400/50 dark:text-neutral-500/45'
              : 'text-neutral-400 dark:text-neutral-500'
          }`}
        >
          {placeholder}
        </div>
      )}
      <div
        ref={editorRef}
        role="textbox"
        aria-multiline="true"
        aria-disabled={disabled}
        contentEditable={!disabled}
        suppressContentEditableWarning
        onCompositionStart={() => {
          isComposingRef.current = true;
        }}
        onCompositionEnd={() => {
          isComposingRef.current = false;
          syncFromDom();
        }}
        onInput={() => {
          saveSelectionRange();
          syncFromDom();
        }}
        onKeyUp={saveSelectionRange}
        onMouseUp={saveSelectionRange}
        onBlur={saveSelectionRange}
        onClick={(e) => {
          const target = e.target as HTMLElement | null;
          const removeBtn = target?.closest('[data-quote-remove="true"]');
          if (removeBtn) {
            e.preventDefault();
            e.stopPropagation();
            const pill = removeBtn.closest('[data-quote-pill="true"]');
            if (pill) {
              const nextSibling = pill.nextSibling;
              if (
                nextSibling &&
                nextSibling.nodeType === Node.TEXT_NODE &&
                nextSibling.textContent === '\u00A0'
              ) {
                nextSibling.parentNode?.removeChild(nextSibling);
              }
              pill.parentNode?.removeChild(pill);
              syncFromDom();
              editorRef.current?.focus();
            }
          }
        }}
        onPaste={(e) => {
          const items = Array.from(e.clipboardData?.items ?? []);
          const imageFiles: File[] = [];
          for (const item of items) {
            if (item.kind === 'file' && item.type.startsWith('image/')) {
              const f = item.getAsFile();
              if (f) imageFiles.push(f);
            }
          }
          if (imageFiles.length === 0 && e.clipboardData?.files?.length) {
            for (const f of Array.from(e.clipboardData.files)) {
              if (f.type.startsWith('image/')) imageFiles.push(f);
            }
          }
          if (imageFiles.length > 0) {
            e.preventDefault();
            onPasteImages?.(imageFiles);
            return;
          }

          e.preventDefault();
          const plain = e.clipboardData?.getData('text/plain') ?? '';
          if (plain) {
            document.execCommand('insertText', false, plain);
            syncFromDom();
          }
        }}
        onKeyDown={(e) => {
          if (
            e.key === 'Enter' &&
            !e.shiftKey &&
            !isComposingRef.current &&
            !e.nativeEvent.isComposing &&
            e.keyCode !== 229
          ) {
            e.preventDefault();
            onSubmit?.();
          }
        }}
        className="bbg-thin-scroll min-h-[56px] max-h-[210px] w-full overflow-y-auto whitespace-pre-wrap break-words px-3 py-2 text-[13px] leading-relaxed text-neutral-900 outline-none dark:text-neutral-100"
      />
    </div>
  );
});

export default LingGoInlineQuoteInput;
