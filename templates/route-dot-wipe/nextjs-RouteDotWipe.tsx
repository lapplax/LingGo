'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { LingGoDotWipeOverlay } from '@/components/linggo/effects';

/**
 * Next.js App Router 路由切换自动触发的六边形点阵扫光封装
 * 用法：直接挂载到根 layout.tsx 中即可。
 */
export function RouteDotWipe() {
  const pathname = usePathname();
  const prevRef = useRef<string | null>(null);
  const [seq, setSeq] = useState(0);

  useEffect(() => {
    if (prevRef.current === null) {
      prevRef.current = pathname;
      setSeq(1);
      return;
    }
    if (prevRef.current !== pathname) {
      prevRef.current = pathname;
      setSeq((n) => n + 1);
    }
  }, [pathname]);

  return <LingGoDotWipeOverlay triggerKey={seq} />;
}
