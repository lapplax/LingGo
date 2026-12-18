'use client';

import { useEffect, useState } from 'react';
import { ActionIcon, Badge, Box, Group, Text, Tooltip } from '@mantine/core';
import { Check, Copy, Terminal } from 'lucide-react';

export interface CliCopyBarProps {
  command: string;
  label?: string;
  compact?: boolean;
}

export default function CliCopyBar({ command, label, compact = false }: CliCopyBarProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(t);
  }, [copied]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
    } catch {
      // Fallback for non-HTTPS or restricted clipboard environments
      const el = document.createElement('textarea');
      el.value = command;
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
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
        padding: compact ? '6px 10px' : '8px 12px',
        borderRadius: 8,
        border: '1px solid var(--mantine-color-default-border)',
        background: 'var(--mantine-color-default-hover)',
        minWidth: 0,
        maxWidth: '100%',
      }}
    >
      <Group gap={8} wrap="nowrap" style={{ minWidth: 0, flex: 1 }}>
        <Terminal size={compact ? 13 : 14} style={{ flexShrink: 0, opacity: 0.7 }} />
        {label && (
          <Badge size="xs" variant="light" color="blue" style={{ flexShrink: 0 }}>
            {label}
          </Badge>
        )}
        <Text
          component="code"
          style={{
            fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace',
            fontSize: compact ? 11.5 : 12.5,
            whiteSpace: 'nowrap',
            overflowX: 'auto',
            scrollbarWidth: 'none',
            minWidth: 0,
            flex: 1,
          }}
        >
          {command}
        </Text>
      </Group>

      <Tooltip label={copied ? '已复制' : '复制命令'} position="left">
        <ActionIcon
          size={compact ? 'xs' : 'sm'}
          variant={copied ? 'light' : 'subtle'}
          color={copied ? 'teal' : 'gray'}
          aria-label={copied ? '已复制命令' : '复制命令'}
          onClick={() => void handleCopy()}
          style={{ flexShrink: 0 }}
        >
          {copied ? <Check size={13} /> : <Copy size={13} />}
        </ActionIcon>
      </Tooltip>
    </Box>
  );
}
