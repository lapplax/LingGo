'use client';

import { useEffect } from 'react';

function isChunkLoadError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = 'name' in err ? String(err.name || '') : '';
  const msg = 'message' in err ? String(err.message || '') : '';
  return (
    name === 'ChunkLoadError' ||
    /Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed/i.test(
      msg
    )
  );
}

export default function DemoError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    if (isChunkLoadError(error)) {
      try {
        const key = 'linggo_chunk_reload_v1';
        if (!window.sessionStorage.getItem(key)) {
          window.sessionStorage.setItem(key, '1');
          window.location.reload();
          return;
        }
      } catch {
        // ignore storage error
      }
    }
  }, [error]);

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        background: 'var(--bbg-bg, #fafafa)',
        color: 'var(--bbg-text, #171716)',
        fontFamily: 'system-ui, -apple-system, sans-serif',
      }}
    >
      <div
        style={{
          maxWidth: 460,
          width: '100%',
          padding: 24,
          borderRadius: 12,
          border: '1px solid var(--bbg-border, rgba(23, 23, 22, 0.14))',
          background: 'var(--bbg-surface, #ffffff)',
        }}
      >
        <h2 style={{ margin: '0 0 8px', fontSize: 18, fontWeight: 700 }}>
          页面加载遇到异常
        </h2>
        <p
          style={{
            margin: '0 0 14px',
            fontSize: 13.5,
            lineHeight: 1.6,
            color: 'var(--bbg-text-muted, #575752)',
          }}
        >
          可能是浏览器缓存了旧版资源或扩展脚本干扰，刷新页面通常即可恢复。
        </p>
        <pre
          style={{
            margin: '0 0 16px',
            padding: '10px 12px',
            borderRadius: 8,
            fontSize: 12,
            lineHeight: 1.45,
            overflowX: 'auto',
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
            background: 'var(--bbg-surface-subtle, rgba(23, 23, 22, 0.05))',
            border: '1px solid var(--bbg-border, rgba(23, 23, 22, 0.1))',
          }}
        >
          {error?.name ? `${error.name}: ` : ''}
          {error?.message || '未知客户端异常'}
          {error?.digest ? `\n(digest: ${error.digest})` : ''}
          {error?.stack ? `\n\n${error.stack.split('\n').slice(0, 5).join('\n')}` : ''}
        </pre>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              padding: '7px 14px',
              borderRadius: 8,
              border: 0,
              cursor: 'pointer',
              fontSize: 13,
              fontWeight: 600,
              background: '#171716',
              color: '#ffffff',
            }}
          >
            刷新页面
          </button>
          <button
            type="button"
            onClick={() => reset()}
            style={{
              padding: '7px 14px',
              borderRadius: 8,
              border: '1px solid var(--bbg-border, rgba(23, 23, 22, 0.2))',
              background: 'transparent',
              color: 'inherit',
              cursor: 'pointer',
              fontSize: 13,
              fontWeight: 500,
            }}
          >
            重试渲染
          </button>
          <a
            href="/"
            style={{
              padding: '7px 14px',
              borderRadius: 8,
              border: '1px solid var(--bbg-border, rgba(23, 23, 22, 0.2))',
              color: 'inherit',
              textDecoration: 'none',
              fontSize: 13,
              fontWeight: 500,
            }}
          >
            返回首页
          </a>
        </div>
      </div>
    </div>
  );
}
