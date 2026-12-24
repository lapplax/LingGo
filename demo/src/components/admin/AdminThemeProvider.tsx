'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import {
  MantineProvider,
  createTheme,
  defaultVariantColorsResolver,
  type VariantColorsResolver,
} from '@mantine/core';

export type AdminSiteThemeKey = 'mtai' | 'blue';

export const ADMIN_THEME_STORAGE_KEY = 'bbg_admin_theme_v1';

const MOTION_EASE_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)';

const sharedComponents = {
  Button: {
    defaultProps: {
      fw: 600,
      variant: 'filled',
    },
  },
  Modal: {
    defaultProps: {
      transitionProps: {
        transition: 'pop' as const,
        duration: 210,
        exitDuration: 150,
        timingFunction: MOTION_EASE_OUT,
      },
      overlayProps: {
        backgroundOpacity: 0.42,
        blur: 4,
      },
    },
  },
  Drawer: {
    defaultProps: {
      transitionProps: {
        duration: 250,
        exitDuration: 180,
        timingFunction: MOTION_EASE_OUT,
      },
      overlayProps: {
        backgroundOpacity: 0.36,
        blur: 3,
      },
    },
  },
  Menu: {
    defaultProps: {
      zIndex: 600,
      transitionProps: {
        transition: 'pop' as const,
        duration: 155,
        exitDuration: 110,
        timingFunction: MOTION_EASE_OUT,
      },
    },
  },
  Popover: {
    defaultProps: {
      transitionProps: {
        transition: 'pop' as const,
        duration: 155,
        exitDuration: 110,
        timingFunction: MOTION_EASE_OUT,
      },
    },
  },
  Select: {
    defaultProps: {
      comboboxProps: {
        transitionProps: {
          transition: 'pop-top-left' as const,
          duration: 155,
          exitDuration: 110,
          timingFunction: MOTION_EASE_OUT,
        },
        shadow: 'md',
      },
    },
  },
  Tooltip: {
    defaultProps: {
      zIndex: 600,
      multiline: true,
      maw: 320,
      openDelay: 180,
      transitionProps: {
        transition: 'pop' as const,
        duration: 135,
        exitDuration: 95,
        timingFunction: MOTION_EASE_OUT,
      },
    },
    styles: {
      tooltip: {
        overflowWrap: 'anywhere',
        wordBreak: 'break-word',
      },
    },
  },
  Accordion: {
    defaultProps: {
      transitionDuration: 240,
    },
  },
  SegmentedControl: {
    defaultProps: {
      transitionDuration: 240,
      transitionTimingFunction: MOTION_EASE_OUT,
    },
  },
  Table: {
    styles: {
      table: {
        fontSize: 'var(--mantine-font-size-sm)',
      },
      th: {
        fontSize: 'var(--mantine-font-size-xs)',
      },
    },
  },
};

/**
 * 后台统一主题色解析器：
 * - 对默认主色 / color="blue" 统一输出 CSS 变量（--bbg-mtai-*），由 :root[data-admin-theme] 在 CSS 层切换黑白或极简蓝
 * - 避免在客户端切换 MantineProvider 的 theme 对象导致 SSR/CSR 水合属性不一致
 * - 其它语义色（teal / green / red / orange / yellow / gray）完全保持 Mantine 默认高对比色阶
 */
const adminVariantColorResolver: VariantColorsResolver = (input) => {
  const resolvedColor = input.color || input.theme.primaryColor;
  if (resolvedColor === 'blue') {
    if (input.variant === 'filled') {
      return {
        background: 'var(--bbg-mtai-primary-bg)',
        hover: 'var(--bbg-mtai-primary-hover)',
        color: 'var(--bbg-mtai-primary-fg)',
        border: 'none',
      };
    }
    if (input.variant === 'light') {
      return {
        background: 'var(--bbg-mtai-light-bg)',
        hover: 'var(--bbg-mtai-light-hover)',
        color: 'var(--bbg-mtai-light-fg)',
        border: 'none',
      };
    }
    if (input.variant === 'outline') {
      return {
        background: 'transparent',
        hover: 'var(--bbg-mtai-light-bg)',
        color: 'var(--bbg-mtai-light-fg)',
        border: '1px solid var(--bbg-mtai-border)',
      };
    }
    if (input.variant === 'subtle') {
      return {
        background: 'transparent',
        hover: 'var(--bbg-mtai-light-bg)',
        color: 'var(--bbg-mtai-light-fg)',
        border: 'none',
      };
    }
  }
  return defaultVariantColorsResolver(input);
};

/**
 * 统一后台 Mantine 主题：
 * - 默认视觉为 mt.ai 极简黑白；当 html[data-admin-theme="blue"] 生效时，通过 globals-custom.css 中的 CSS 变量无缝切换为极简蓝
 * - 统一中文后台字号阶梯（主标题 h2=20px、正文/表格/表单/侧栏 13px~14px、辅助说明兜底 12px），避免侧栏大于表格及标题断层
 */
const adminTheme = createTheme({
  cursorType: 'pointer',
  primaryColor: 'blue',
  primaryShade: { light: 6, dark: 6 },
  autoContrast: true,
  luminanceThreshold: 0.35,
  defaultRadius: 'md',
  fontSizes: {
    xs: '0.75rem',
    sm: '0.8125rem',
    md: '0.875rem',
    lg: '1rem',
    xl: '1.125rem',
  },
  headings: {
    fontWeight: '700',
    sizes: {
      h1: { fontSize: '1.5rem', lineHeight: '1.3' },
      h2: { fontSize: '1.25rem', lineHeight: '1.35' },
      h3: { fontSize: '1.0625rem', lineHeight: '1.4' },
      h4: { fontSize: '0.9375rem', lineHeight: '1.4' },
      h5: { fontSize: '0.875rem', lineHeight: '1.45' },
      h6: { fontSize: '0.8125rem', lineHeight: '1.45' },
    },
  },
  variantColorResolver: adminVariantColorResolver,
  colors: {
    blue: [
      '#fafafa',
      '#e8e8e6',
      '#d4d4d1',
      '#a3a39e',
      '#73736e',
      '#52524e',
      '#262624',
      '#1f1f1d',
      '#171716',
      '#0c0c0b',
    ],
    dark: [
      '#f5f5f3',
      '#d4d4d1',
      '#a3a39e',
      '#73736e',
      '#40403d',
      '#2e2e2b',
      '#232321',
      '#1a1a19',
      '#141413',
      '#0b0b0a',
    ],
  },
  components: sharedComponents,
});

interface AdminThemeContextValue {
  siteTheme: AdminSiteThemeKey;
  setSiteTheme: (next: AdminSiteThemeKey) => void;
}

const AdminThemeContext = createContext<AdminThemeContextValue>({
  siteTheme: 'mtai',
  setSiteTheme: () => {},
});

export function useAdminSiteTheme() {
  return useContext(AdminThemeContext);
}

export default function AdminThemeProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [siteTheme, setSiteThemeState] = useState<AdminSiteThemeKey>('mtai');

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(ADMIN_THEME_STORAGE_KEY);
      const resolved: AdminSiteThemeKey = saved === 'blue' ? 'blue' : 'mtai';
      setSiteThemeState(resolved);
      document.documentElement.setAttribute('data-admin-theme', resolved);
      document.documentElement.setAttribute('data-bbg-theme', resolved);
    } catch {
      document.documentElement.setAttribute('data-admin-theme', 'mtai');
      document.documentElement.setAttribute('data-bbg-theme', 'mtai');
    }
  }, []);

  const setSiteTheme = useCallback((next: AdminSiteThemeKey) => {
    setSiteThemeState(next);
    document.documentElement.setAttribute('data-admin-theme', next);
    document.documentElement.setAttribute('data-bbg-theme', next);
    try {
      window.localStorage.setItem(ADMIN_THEME_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);

  return (
    <AdminThemeContext.Provider value={{ siteTheme, setSiteTheme }}>
      <MantineProvider theme={adminTheme} defaultColorScheme="light">
        {children}
      </MantineProvider>
    </AdminThemeContext.Provider>
  );
}
