import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { LingGoDotWipeOverlay } from '@/components/linggo/effects';

/**
 * React Router（Vite / SPA）路由切换自动触发的六边形点阵扫光封装
 * 用法：挂载在 <BrowserRouter> 内即可。
 */
export function RouteDotWipe() {
  const { pathname } = useLocation();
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
