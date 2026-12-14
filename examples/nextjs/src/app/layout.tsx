import './globals.css';
import '@mantine/core/styles.css';
import { MantineProvider } from '@mantine/core';
import type { ReactNode } from 'react';
import LingGoMount from '@/components/LingGoMount';

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>
        <MantineProvider>
          {children}
          <LingGoMount />
        </MantineProvider>
      </body>
    </html>
  );
}
