'use client';

import React from 'react';
import { LingGoDrawer } from '@/components/linggo';
import '@/components/linggo/linggo.css';

/**
 * 极简挂载组件：直接放进你的 Next.js app/layout.tsx（需位于 MantineProvider 内部）即可生效。
 */
export default function LingGoMount() {
  return (
    <LingGoDrawer
      apiBasePath="/api/linggo"
      uploadUrl="/api/upload"
      brandTitle="LingGo"
      wakeLabel="灵构"
      headerSubtitle="AI 智能工作台助手"
      showScopeFilter={false}
      welcomeCard={{
        codeLabel: 'NO.01 // AGENT',
        studioLabel: 'LINGGO STUDIO',
        title: '你的项目专属 AI 助手',
        items: [
          ['查询', '自动调用工作区只读工具获取实时信息'],
          ['协作', '支持多轮深度推理、引用追问与附件解析'],
          ['写入', '按你的指令执行业务写入与任务编排'],
          ['保护', '高危删除操作需人工弹窗确认后再执行'],
        ],
        quickPrompts: ['查看当前工作区概览', '帮我记一条今天的待办备忘'],
      }}
    />
  );
}
