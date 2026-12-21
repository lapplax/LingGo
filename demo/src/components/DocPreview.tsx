'use client';

import { useState, type ReactNode } from 'react';
import { Check, Code2, Copy, Eye } from 'lucide-react';

interface DocPreviewProps {
  children: ReactNode;
  code?: string;
  align?: 'center' | 'stretch';
  padded?: boolean;
  dotted?: boolean;
  minHeight?: number;
}

export function DocPreview({
  children,
  code,
  align = 'center',
  padded = true,
  dotted = false,
  minHeight,
}: DocPreviewProps) {
  const [tab, setTab] = useState<'preview' | 'code'>('preview');
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="docs-preview-shell">
      {code && (
        <div className="docs-preview-bar">
          <div className="docs-preview-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'preview'}
              className="docs-preview-tab"
              data-active={tab === 'preview' ? 'true' : undefined}
              onClick={() => setTab('preview')}
            >
              <Eye size={13} />
              <span>预览</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'code'}
              className="docs-preview-tab"
              data-active={tab === 'code' ? 'true' : undefined}
              onClick={() => setTab('code')}
            >
              <Code2 size={13} />
              <span>代码</span>
            </button>
          </div>

          <button
            type="button"
            className="docs-copy-btn"
            onClick={handleCopy}
            title="复制代码"
          >
            {copied ? <Check size={13} /> : <Copy size={13} />}
            <span>{copied ? '已复制' : '复制'}</span>
          </button>
        </div>
      )}

      {tab === 'preview' ? (
        <div
          className={`docs-preview-stage ${dotted ? 'docs-preview-dotted' : ''} ${
            align === 'center' ? 'docs-preview-center' : 'docs-preview-stretch'
          }`}
          style={{
            padding: padded ? '28px 24px' : '0',
            minHeight: minHeight ? `${minHeight}px` : undefined,
          }}
        >
          {children}
        </div>
      ) : (
        <pre className="docs-code-block">
          <code>{code}</code>
        </pre>
      )}
    </div>
  );
}

export function DocSection({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="docs-section">
      <div className="docs-section-head">
        <h2 className="docs-h2">{title}</h2>
        {description && <p className="docs-lead-sm">{description}</p>}
      </div>
      {children}
    </section>
  );
}
