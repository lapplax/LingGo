import type { Metadata } from 'next';
import { ColorSchemeScript } from '@mantine/core';
import AdminThemeProvider from '@/components/admin/AdminThemeProvider';
import './globals.css';

export const metadata: Metadata = {
  title: 'LingGo 全能力交互展厅',
  description: 'LingGo 跨框架视觉规范、点阵动效、后台表单控件、AI 助手抽屉与工具插件交互演示站',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <ColorSchemeScript defaultColorScheme="light" />
      </head>
      <body className="bbg-admin-body antialiased">
        <AdminThemeProvider>
          {children}
        </AdminThemeProvider>
      </body>
    </html>
  );
}
