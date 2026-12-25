'use client';

import { useEffect, useState } from 'react';
import { Badge, Box, Button, Group, Text, Tooltip } from '@mantine/core';
import { Check, Copy, Sparkles } from 'lucide-react';

export interface CliCopyBarProps {
  prompt?: string;
  command?: string;
  label?: string;
  compact?: boolean;
}

export default function CliCopyBar({
  prompt,
  command,
  label = '发给 AI',
  compact = false,
}: CliCopyBarProps) {
  const [copied, setCopied] = useState(false);
  const textToCopy = prompt ?? command ?? '';

  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(t);
  }, [copied]);

  const handleCopy = async () => {
    if (!textToCopy) return;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopied(true);
    } catch {
      const el = document.createElement('textarea');
      el.value = textToCopy;
      el.setAttribute('readonly', '');
      el.style.position = 'fixed';
      el.style.opacity = '0';
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      setCopied(true);
    }
  };

  return (
    <Box
      className="demo-cli-bar"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: compact ? 6 : 8,
        padding: compact ? '10px 12px' : '12px 16px',
        borderRadius: 10,
        border: '1px solid var(--bbg-border, rgba(23, 23, 22, 0.12))',
        background: 'var(--bbg-surface-subtle, rgba(23, 23, 22, 0.03))',
        minWidth: 0,
        maxWidth: '100%',
      }}
    >
      <Group justify="space-between" align="center" gap={8} wrap="nowrap">
        <Group gap={compact ? 6 : 8} align="center" wrap="nowrap" style={{ minWidth: 0 }}>
          <Sparkles
            size={compact ? 13 : 14}
            style={{
              flexShrink: 0,
              color: 'var(--bbg-mtai-primary-bg, #2563eb)',
            }}
          />
          {label && (
            <Badge size="xs" variant="light" color="blue" style={{ flexShrink: 0 }}>
              {label}
            </Badge>
          )}
        </Group>

        <Tooltip label={copied ? '已复制提示词' : '复制发给 AI 的提示词'} position="left">
          <Button
            size="compact-xs"
            variant={copied ? 'light' : compact ? 'subtle' : 'default'}
            color={copied ? 'teal' : compact ? 'gray' : undefined}
            leftSection={copied ? <Check size={12} /> : <Copy size={12} />}
            aria-label={copied ? '已复制提示词' : '复制提示词'}
            onClick={() => void handleCopy()}
            style={{ flexShrink: 0 }}
          >
            {copied ? '已复制' : compact ? '复制' : '复制提示词'}
          </Button>
        </Tooltip>
      </Group>

      <Text
        style={{
          fontSize: compact ? 12.5 : 14,
          lineHeight: 1.6,
          color: 'var(--bbg-text, #171716)',
          textWrap: 'pretty',
          overflowWrap: 'break-word',
          minWidth: 0,
          width: '100%',
        }}
      >
        {textToCopy}
      </Text>
    </Box>
  );
}
