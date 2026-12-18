import type { Metadata } from 'next';
import { ColorSchemeScript } from '@mantine/core';
import AdminThemeProvider from '@/components/admin/AdminThemeProvider';
import { LingGoDotWipeOverlay } from '@/components/linggo/effects';
import './globals.css';

export const metadata: Metadata = {
  title: 'LingGo 全能力交互展厅',
  description: 'BBGame LingGo 受控 UI 壳层、动效层、后台控件库、AI 抽屉与可选插件全能力演示站',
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
          <LingGoDotWipeOverlay triggerKey={0} />
          {children}
        </AdminThemeProvider>
      </body>
    </html>
  );
}
