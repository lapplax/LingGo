'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Accordion,
  Badge,
  Box,
  Button,
  Card,
  Group,
  Menu,
  Modal,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  Table,
  Text,
  Tooltip,
} from '@mantine/core';
import {
  ArrowRight,
  Bot,
  ChevronRight,
  Database,
  Lock,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import AddonsWorkbench from '@/components/AddonsWorkbench';
import AdminControlsPlayground from '@/components/AdminControlsPlayground';
import CliCopyBar from '@/components/CliCopyBar';
import { DocPreview, DocSection } from '@/components/DocPreview';
import AdminDotArrowIcon from '@/components/admin/AdminDotArrowIcon';
import AdminDotButton from '@/components/admin/AdminDotButton';
import AdminThemeToggle from '@/components/admin/AdminThemeToggle';
import BrandDotLogo from '@/components/common/BrandDotLogo';
import DotLogoWorkbench from '@/components/DotLogoWorkbench';
import LingGoDrawer from '@/components/linggo/LingGoDrawer';
import {
  DotMatrixInlineLoader,
  FloatingDotSyncPill,
  LingGoDotPerimeterOverlay,
  LingGoDotTransitionShell,
  LingGoMark,
  triggerDotWipe,
} from '@/components/linggo/effects';

interface DemoNote {
  id: number;
  title: string;
  content: string;
  createdAt: string;
}

interface DemoToolInfo {
  name: string;
  title: string;
  risk: 'read' | 'write' | 'destructive';
  description: string;
}

interface DemoStatusResponse {
  ok: boolean;
  storage: string;
  conversationCount: number;
  notes: DemoNote[];
  tools: DemoToolInfo[];
}

type ViewMode = 'landing' | 'docs';
type LandingTab = 'cards' | 'theme' | 'effects' | 'agent';
type DocId =
  | 'getting-started'
  | 'mcp'
  | 'tokens'
  | 'logo'
  | 'buttons'
  | 'cards'
  | 'effects'
  | 'controls'
  | 'core'
  | 'addons';

type DocGroupId = 'start' | 'visual' | 'mantine' | 'agent';

interface TocItem {
  id: string;
  label: string;
}

interface DocPageMeta {
  id: DocId;
  group: DocGroupId;
  groupLabel: string;
  title: string;
  navLabel: string;
  lead: string;
  badge?: string;
  framework: 'agnostic' | 'mantine';
  moduleTag: string;
  agentPrompt: string;
  toc: TocItem[];
}

const DOC_GROUPS: Array<{ id: DocGroupId; title: string; tag?: string }> = [
  { id: 'start', title: '开始使用' },
  { id: 'visual', title: '视觉与动效', tag: '跨框架' },
  { id: 'mantine', title: '表单控件', tag: 'Mantine' },
  { id: 'agent', title: 'Agent 套件', tag: '跨框架' },
];

const DOC_PAGES: DocPageMeta[] = [
  {
    id: 'getting-started',
    group: 'start',
    groupLabel: '开始使用',
    title: '快速开始',
    navLabel: '快速开始',
    lead: '把下面的简短提示词发给你的 AI Agent，它会自动识别你的项目框架并完成对应模块接入与校验，你无需了解底层命令行和路径细节。',
    framework: 'agnostic',
    moduleTag: '快速接入',
    agentPrompt: '请先阅读 https://linggo.lapplax.com/llms.txt，帮当前项目接入合适的 LingGo 模块并完成校验。',
    toc: [
      { id: 'architecture', label: '三层架构与框架边界' },
      { id: 'install', label: '按场景发给 AI' },
      { id: 'workflow', label: '后续升级与维护（交给 AI）' },
    ],
  },
  {
    id: 'mcp',
    group: 'start',
    groupLabel: '开始使用',
    title: 'MCP 接入（AI Agent）',
    navLabel: 'MCP 接入',
    lead: '复制上方一句话发给 Cursor / Claude Code / Codex，Agent 会自动为你配好 LingGo MCP 服务并验证可用；配置完成后可直接查清单、读源码、安装与校验模块。',
    badge: '6 工具',
    framework: 'agnostic',
    moduleTag: 'MCP',
    agentPrompt: '请先阅读 https://linggo.lapplax.com/llms.txt，帮我为当前客户端配置好 LingGo MCP 服务并验证可用。',
    toc: [
      { id: 'mcp-config', label: '交给 AI 自动配置' },
      { id: 'mcp-tools', label: '内置 6 个工具能力' },
      { id: 'mcp-prompts', label: '推荐对话指令示例' },
    ],
  },
  {
    id: 'tokens',
    group: 'visual',
    groupLabel: '视觉与动效',
    title: '色彩与主题',
    navLabel: '色彩与主题',
    lead: '零框架依赖的语义视觉令牌（ui-tokens），原生支持亮色、暗色与极简蓝三套主题无缝切换。',
    framework: 'agnostic',
    moduleTag: 'ui-tokens',
    agentPrompt: '请先阅读 https://linggo.lapplax.com/llms.txt，帮当前项目接入 LingGo 色彩与三套主题令牌。',
    toc: [
      { id: 'theme-switch', label: '三套主题实时切换' },
      { id: 'semantic-tokens', label: '核心语义令牌' },
      { id: 'surface-hierarchy', label: '表面层级与排版' },
    ],
  },
  {
    id: 'logo',
    group: 'visual',
    groupLabel: '视觉与动效',
    title: '品牌点阵 Logo',
    navLabel: '品牌 Logo',
    lead: '23×23 高精度矢量点阵盾牌 B（BrandDotLogo），零 Mantine / 零 Tailwind 依赖，支持有框无框、黑白金色切换与静态 SVG 资源复用。',
    framework: 'agnostic',
    moduleTag: '品牌 Logo',
    agentPrompt: '请先阅读 https://linggo.lapplax.com/llms.txt，帮当前项目接入 LingGo 点阵 Logo 或将我的 Logo 转为点阵组件。',
    toc: [
      { id: 'brand-dot-logo-workbench', label: '在线转点阵体验台' },
      { id: 'brand-dot-logo-variants', label: '四态样式矩阵' },
      { id: 'brand-dot-logo-sizes', label: '多尺寸与静态资源' },
      { id: 'brand-dot-logo-workflow', label: '让 AI 帮你批量精修与导出' },
    ],
  },
  {
    id: 'buttons',
    group: 'visual',
    groupLabel: '视觉与动效',
    title: '按钮',
    navLabel: '按钮',
    lead: '框架无关的点阵方向语义按钮、微动效箭头与常用基础交互弹层。',
    framework: 'agnostic',
    moduleTag: '按钮',
    agentPrompt: '请先阅读 https://linggo.lapplax.com/llms.txt，帮当前项目接入 LingGo 点阵语义按钮组件。',
    toc: [
      { id: 'dot-button', label: 'AdminDotButton 矩阵' },
      { id: 'dot-arrow', label: '点阵方向箭头' },
      { id: 'overlays', label: '基础交互与弹层' },
    ],
  },
  {
    id: 'cards',
    group: 'visual',
    groupLabel: '视觉与动效',
    title: '状态卡片',
    navLabel: '状态卡片',
    lead: '典型三态业务状态卡片组合规范（运行中 / 待初始化 / 已归档），自动适配全套主题。',
    framework: 'agnostic',
    moduleTag: '状态卡片',
    agentPrompt: '请先阅读 https://linggo.lapplax.com/llms.txt，帮当前项目接入 LingGo 三态状态卡片与扫光/围边样式。',
    toc: [
      { id: 'status-cards-sheen', label: '斜向玻璃扫光卡片' },
      { id: 'status-cards-perimeter', label: '点阵围边流光卡片' },
    ],
  },
  {
    id: 'effects',
    group: 'visual',
    groupLabel: '视觉与动效',
    title: '点阵动效',
    navLabel: '点阵动效',
    lead: '标志性的六边形呼吸点阵扫屏、局部过渡壳、围边流光与内联点阵加载态。',
    framework: 'agnostic',
    moduleTag: 'dot-wipe',
    agentPrompt: '请先阅读 https://linggo.lapplax.com/llms.txt，帮当前项目接入 LingGo 点阵扫屏与加载动效。',
    toc: [
      { id: 'dot-wipe', label: '全屏六边形点阵扫屏' },
      { id: 'transition-shell', label: '局部过渡壳与骨架屏' },
      { id: 'perimeter-loader', label: '围边流光与点阵加载' },
    ],
  },
  {
    id: 'controls',
    group: 'mantine',
    groupLabel: '表单控件',
    title: '后台表单控件',
    navLabel: '后台表单控件',
    lead: '面向 Mantine 后台的 6 个高频表单控件；非 Mantine 项目（如 shadcn/ui）使用自身表单组件套用 ui-tokens 即可。',
    badge: '6',
    framework: 'mantine',
    moduleTag: 'ui-controls',
    agentPrompt: '请先阅读 https://linggo.lapplax.com/llms.txt，帮当前 Mantine 后台项目接入 LingGo 的 6 个表单控件。',
    toc: [
      { id: 'controls-playground', label: '实时交互演练' },
    ],
  },
  {
    id: 'core',
    group: 'agent',
    groupLabel: 'Agent 套件',
    title: 'AI 助手（Core）',
    navLabel: 'AI 助手',
    lead: '100% 零 Mantine 依赖的 AI 侧边抽屉、设置弹窗、高危操作二次确认闭环与持久化支持。',
    framework: 'agnostic',
    moduleTag: 'core',
    agentPrompt: '请先阅读 https://linggo.lapplax.com/llms.txt，帮当前项目接入 LingGo AI 助手抽屉与后端对话能力。',
    toc: [
      { id: 'live-runtime', label: '持久化与原版抽屉' },
      { id: 'registered-tools', label: '已注册工具与演示记录' },
      { id: 'mount-usage', label: '宿主挂载代码' },
    ],
  },
  {
    id: 'addons',
    group: 'agent',
    groupLabel: 'Agent 套件',
    title: '工具插件（Addons）',
    navLabel: '工具插件',
    lead: '全部 8 个独立工具插件均已零框架解耦，支持按需组合安装与实时工作台调试。',
    badge: '8',
    framework: 'agnostic',
    moduleTag: 'addon-*',
    agentPrompt: '请先阅读 https://linggo.lapplax.com/llms.txt，按我的业务需要挑选并接入合适的 LingGo 工具插件。',
    toc: [
      { id: 'addons-workbench', label: '8 插件交互工作台' },
    ],
  },
];

const OPEN_LINGGO_EVENT = 'linggo-showcase:open';
const GITHUB_REPO_URL = 'https://github.com/lapplax/LingGo';

const CODE_SNIPPETS = {
  theme: `/* 任意框架只需引入框架无关令牌层，并同步 html 属性 */
import '@/app/tokens.css';

// 切换亮 / 暗模式
document.documentElement.setAttribute('data-bbg-scheme', 'dark');

// 切换黑灰 / 极简蓝主题
document.documentElement.setAttribute('data-bbg-theme', 'blue');`,

  brandDotLogo: `import BrandDotLogo from '@/components/common/BrandDotLogo';

export function BrandHeader() {
  return (
    <div className="flex items-center gap-4">
      <BrandDotLogo className="h-10 w-10" />
      <BrandDotLogo className="h-10 w-10" accent="gold" />
      <BrandDotLogo className="h-10 w-10" framed={false} />
      <BrandDotLogo className="h-10 w-10" framed={false} accent="gold" />
    </div>
  );
}`,

  dotButton: `import AdminDotButton from '@/components/admin/AdminDotButton';

export function Example() {
  return (
    <div className="flex flex-wrap gap-2">
      <AdminDotButton direction="right">进入管理</AdminDotButton>
      <AdminDotButton direction="right" tone="fresh">开始搭建</AdminDotButton>
      <AdminDotButton direction="right" tone="archived">只读工作台</AdminDotButton>
      <AdminDotButton direction="left">返回列表</AdminDotButton>
    </div>
  );
}`,

  statusCards: `<div className="grid gap-4 md:grid-cols-3">
  {/* 标准运行态 + 斜向玻璃扫光 */}
  <Card withBorder radius="md" p="lg" className="demo-hub-card bbg-card-sheen">
    <Group justify="space-between" mb={6}>
      <Text fw={600}>已初始化应用</Text>
      <Badge color="teal" variant="light">运行中</Badge>
    </Group>
    <AdminDotButton direction="right">进入管理</AdminDotButton>
  </Card>

  {/* 待初始化琥珀高亮态 + 暖琥珀斜向扫光 */}
  <Card withBorder radius="md" p="lg" className="demo-hub-card bbg-hub-card-fresh bbg-card-sheen">
    <Group justify="space-between" mb={6}>
      <Text fw={600}>待初始化应用</Text>
      <Badge color="yellow" variant="light">待初始化</Badge>
    </Group>
    <AdminDotButton direction="right" tone="fresh">开始搭建</AdminDotButton>
  </Card>

  {/* 已归档只读态：全虚线 + 下沉斜纹 + 锁徽章 */}
  <Card withBorder radius="md" p="lg" className="demo-hub-card bbg-hub-card-archived bbg-card-sheen">
    <Group justify="space-between" mb={6}>
      <Text fw={600} c="dimmed">已归档应用</Text>
      <Badge color="gray" variant="outline" leftSection={<Lock size={11} />}>只读</Badge>
    </Group>
    <AdminDotButton direction="right" tone="archived">进入只读工作台</AdminDotButton>
  </Card>
</div>`,

  statusCardsPerimeter: `{/* 平时显示原边框，hover 时自动隐藏原实线边框，只保留点阵围边流光 */}
<Card
  withBorder
  radius="md"
  p="lg"
  className="demo-hub-card"
  style={{ position: 'relative', overflow: 'visible' }}
>
  <LingGoDotPerimeterOverlay radius={8} hoverOnly />
  <Group justify="space-between" mb={6}>
    <Text fw={600}>已初始化应用</Text>
    <Badge color="teal" variant="light">运行中</Badge>
  </Group>
  <AdminDotButton direction="right">进入管理</AdminDotButton>
</Card>`,

  dotWipe: `import { triggerDotWipe } from '@/components/linggo/effects';

// 在路由跳转或主题切换时触发全屏六边形点阵扫屏
triggerDotWipe();`,

  coreMount: `import LingGoDrawer from '@/components/linggo/LingGoDrawer';

// 零 Mantine 依赖，可直接挂载在 shadcn / Next.js / Vite 任意 React 宿主中
<LingGoDrawer
  apiBasePath="/api/linggo"
  scopeId={1}
  scopeName="我的业务后台"
  openEventName="linggo-showcase:open"
/>`,
};

const VALID_DOC_IDS = new Set<string>(DOC_PAGES.map((p) => p.id));

export default function DemoShowcase({ initialDoc, version }: { initialDoc?: string; version: string }) {
  const validInitialDoc =
    initialDoc && VALID_DOC_IDS.has(initialDoc) ? (initialDoc as DocId) : null;
  const [viewMode, setViewMode] = useState<ViewMode>(validInitialDoc ? 'docs' : 'landing');
  const [activeDoc, setActiveDoc] = useState<DocId>(validInitialDoc ?? 'getting-started');
  const [landingTab, setLandingTab] = useState<LandingTab>('cards');

  const [skeletonLoading, setSkeletonLoading] = useState(false);
  const [perimeterActive, setPerimeterActive] = useState(true);
  const [switchChecked, setSwitchChecked] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [motionMode, setMotionMode] = useState('standard');
  const [dotBtnLoading, setDotBtnLoading] = useState(false);
  const [installTrack, setInstallTrack] = useState<'agnostic' | 'mantine'>('agnostic');
  const [cardActionNotice, setCardActionNotice] = useState<string | null>(null);

  const [status, setStatus] = useState<DemoStatusResponse | null>(null);
  const [savingNote, setSavingNote] = useState(false);

  const loadStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/demo/status', { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as Partial<DemoStatusResponse>;
        if (data && data.ok) {
          setStatus({
            ok: true,
            storage: typeof data.storage === 'string' ? data.storage : '',
            conversationCount: typeof data.conversationCount === 'number' ? data.conversationCount : 0,
            notes: Array.isArray(data.notes) ? data.notes : [],
            tools: Array.isArray(data.tools) ? data.tools : [],
          });
        }
      }
    } catch {
      // ignore transient network errors
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleAddSampleNote = async () => {
    setSavingNote(true);
    try {
      await fetch('/api/demo/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: `展厅演示备忘 #${(status?.notes?.length ?? 0) + 1}`,
          content: `由交互演示区写入（${new Date().toLocaleTimeString('zh-CN')}）`,
        }),
      });
      await loadStatus();
    } finally {
      setSavingNote(false);
    }
  };

  const handleOpenDrawer = () => {
    window.dispatchEvent(new CustomEvent(OPEN_LINGGO_EVENT));
  };

  const getScrollStorageKey = useCallback((urlKey: string) => `linggo_demo_scroll_v1:${urlKey}`, []);

  const openLanding = useCallback(() => {
    if (typeof window !== 'undefined') {
      document.documentElement.removeAttribute('data-linggo-initial-doc');
    }
    setViewMode('landing');
    if (typeof window !== 'undefined') {
      if (window.location.search) {
        try {
          const prevState =
            window.history.state && typeof window.history.state === 'object'
              ? (window.history.state as Record<string, unknown>)
              : {};
          window.history.pushState({ ...prevState, doc: null }, '', '/');
        } catch {
          // ignore history errors
        }
      }
      try {
        window.sessionStorage.setItem(getScrollStorageKey('/'), '0');
      } catch {
        // ignore storage errors
      }
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [getScrollStorageKey]);

  const openDoc = useCallback((id: DocId) => {
    setActiveDoc(id);
    setViewMode('docs');
    if (typeof window !== 'undefined') {
      const nextUrl = `/?doc=${encodeURIComponent(id)}`;
      if (`${window.location.pathname}${window.location.search}` !== nextUrl) {
        try {
          const prevState =
            window.history.state && typeof window.history.state === 'object'
              ? (window.history.state as Record<string, unknown>)
              : {};
          window.history.pushState({ ...prevState, doc: id }, '', nextUrl);
        } catch {
          // ignore history errors
        }
      }
      try {
        window.sessionStorage.setItem(getScrollStorageKey(nextUrl), '0');
      } catch {
        // ignore storage errors
      }
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [getScrollStorageKey]);

  useEffect(() => {
    const syncFromLocation = () => {
      const docParam = new URLSearchParams(window.location.search).get('doc');
      if (docParam && VALID_DOC_IDS.has(docParam)) {
        setActiveDoc(docParam as DocId);
        setViewMode('docs');
      } else {
        setViewMode('landing');
      }
    };
    if (!validInitialDoc) {
      syncFromLocation();
    }
    window.addEventListener('popstate', syncFromLocation);
    return () => window.removeEventListener('popstate', syncFromLocation);
  }, [validInitialDoc]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const docParam = new URLSearchParams(window.location.search).get('doc');
    const wantsDoc = Boolean(docParam && VALID_DOC_IDS.has(docParam));
    if ((wantsDoc && viewMode === 'docs') || (!wantsDoc && viewMode === 'landing')) {
      document.documentElement.removeAttribute('data-linggo-initial-doc');
    }
  }, [viewMode, activeDoc]);

  // 刷新页面时恢复当前路由的滚动位置，并持续记录当前页面的滚动高度
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const currentUrlKey = `${window.location.pathname}${window.location.search}`;
    const storageKey = getScrollStorageKey(currentUrlKey);

    let savedY = 0;
    try {
      const raw = window.sessionStorage.getItem(storageKey);
      const parsed = raw ? Number(raw) : 0;
      if (Number.isFinite(parsed) && parsed > 0) savedY = parsed;
    } catch {
      // ignore storage errors
    }

    let userInteracted = false;
    const markInteracted = () => {
      userInteracted = true;
    };
    const restoreTimers: number[] = [];

    if (savedY > 0) {
      window.addEventListener('wheel', markInteracted, { passive: true, once: true });
      window.addEventListener('touchstart', markInteracted, { passive: true, once: true });
      const applyRestore = () => {
        if (!userInteracted) {
          window.scrollTo({ top: savedY, behavior: 'auto' });
        }
      };
      const raf = window.requestAnimationFrame(applyRestore);
      restoreTimers.push(window.setTimeout(applyRestore, 90));
      restoreTimers.push(window.setTimeout(applyRestore, 220));
      restoreTimers.push(raf);
    }

    let rafId: number | null = null;
    const saveScroll = () => {
      const key = getScrollStorageKey(`${window.location.pathname}${window.location.search}`);
      try {
        window.sessionStorage.setItem(key, String(Math.round(window.scrollY)));
      } catch {
        // ignore storage errors
      }
    };
    const onScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        saveScroll();
      });
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('pagehide', saveScroll);
    window.addEventListener('beforeunload', saveScroll);

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      for (const id of restoreTimers) {
        window.clearTimeout(id);
        window.cancelAnimationFrame(id);
      }
      window.removeEventListener('wheel', markInteracted);
      window.removeEventListener('touchstart', markInteracted);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('pagehide', saveScroll);
      window.removeEventListener('beforeunload', saveScroll);
    };
  }, [getScrollStorageKey]);

  const currentDocIndex = DOC_PAGES.findIndex((p) => p.id === activeDoc);
  const currentDoc = DOC_PAGES[currentDocIndex] ?? DOC_PAGES[0];
  const prevDoc = currentDocIndex > 0 ? DOC_PAGES[currentDocIndex - 1] : null;
  const nextDoc =
    currentDocIndex >= 0 && currentDocIndex < DOC_PAGES.length - 1
      ? DOC_PAGES[currentDocIndex + 1]
      : null;

  const isComponentDoc = ['tokens', 'logo', 'buttons', 'cards', 'effects', 'controls'].includes(activeDoc);
  const isAgentDoc = ['core', 'addons'].includes(activeDoc);

  const renderStatusCardsGrid = (variant: 'sheen' | 'perimeter' = 'sheen') => {
    const isSheen = variant === 'sheen';
    const isPerimeter = variant === 'perimeter';
    const sheenCls = isSheen ? ' bbg-card-sheen' : '';
    const cardBaseStyle: React.CSSProperties = {
      display: 'flex',
      flexDirection: 'column',
      position: 'relative',
      overflow: isSheen ? 'hidden' : 'visible',
    };

    return (
      <Stack gap="sm">
        {cardActionNotice && (
          <Group justify="flex-end">
            <Badge variant="light" size="sm">
              {cardActionNotice}
            </Badge>
          </Group>
        )}
        <SimpleGrid cols={{ base: 1, md: 3 }} spacing="md">
          <Card
            withBorder
            radius="md"
            p="lg"
            className={`demo-hub-card${sheenCls}`}
            style={cardBaseStyle}
          >
            {isPerimeter && <LingGoDotPerimeterOverlay radius={8} hoverOnly />}
            <Group justify="space-between" mb={6}>
              <Text fw={600} style={{ fontSize: 15 }}>已初始化应用</Text>
              <Badge color="teal" variant="light">运行中</Badge>
            </Group>
            <Text size="xs" c="dimmed" mb="lg" style={{ flex: 1 }}>
              {isSheen ? '鼠标悬停触发斜向玻璃扫光与微抬升。' : '悬停时自动隐去实线边框，仅亮起流动点阵虚线围边。'}
            </Text>
            <Group justify="flex-end">
              <AdminDotButton
                direction="right"
                onClick={() => setCardActionNotice('已触发：标准运行态入口')}
              >
                进入管理
              </AdminDotButton>
            </Group>
          </Card>

          <Card
            withBorder
            radius="md"
            p="lg"
            className={`demo-hub-card bbg-hub-card-fresh${sheenCls}`}
            style={cardBaseStyle}
          >
            {isPerimeter && <LingGoDotPerimeterOverlay radius={8} hoverOnly tone="amber" />}
            <Group justify="space-between" mb={6}>
              <Text fw={600} style={{ fontSize: 15 }}>待初始化应用</Text>
              <Badge color="yellow" variant="light">待初始化</Badge>
            </Group>
            <Text size="xs" c="dimmed" mb="lg" style={{ flex: 1 }}>
              {isSheen ? '琥珀色顶部实线卡片，悬停触发暖琥珀斜向扫光。' : '悬停时自动隐去原边框，亮起琥珀色流动点阵虚线围边。'}
            </Text>
            <Group justify="flex-end">
              <AdminDotButton
                direction="right"
                tone="fresh"
                onClick={() => setCardActionNotice('已触发：待初始化高亮态入口')}
              >
                开始搭建
              </AdminDotButton>
            </Group>
          </Card>

          <Card
            withBorder
            radius="md"
            p="lg"
            className={`demo-hub-card bbg-hub-card-archived${sheenCls}`}
            style={cardBaseStyle}
          >
            {isPerimeter && <LingGoDotPerimeterOverlay radius={8} hoverOnly />}
            <Group justify="space-between" mb={6}>
              <Text fw={600} c="dimmed" style={{ fontSize: 15 }}>已归档应用</Text>
              <Badge color="gray" variant="outline" leftSection={<Lock size={11} />}>只读</Badge>
            </Group>
            <Text size="xs" c="dimmed" mb="lg" style={{ flex: 1 }}>
              {isSheen ? '全虚线边框 + 下沉斜纹底色，悬停轻扫克制高光。' : '全虚线边框 + 下沉斜纹底色，悬停切换点阵围边流光。'}
            </Text>
            <Group justify="flex-end">
              <AdminDotButton
                direction="right"
                tone="archived"
                onClick={() => setCardActionNotice('已触发：只读归档态入口')}
              >
                进入只读工作台
              </AdminDotButton>
            </Group>
          </Card>
        </SimpleGrid>
      </Stack>
    );
  };

  return (
    <Box style={{ minHeight: '100vh' }}>
      {/* 顶部官网导航栏 */}
      <header className="docs-header">
        <div className="docs-header-inner">
          <Group gap={24} wrap="nowrap">
            <button
              type="button"
              className="docs-brand"
              onClick={openLanding}
            >
              <LingGoMark />
              <span className="docs-brand-name">LingGo</span>
              <span className="docs-version-pill">v{version}</span>
            </button>

            <nav className="docs-top-nav" aria-label="主导航">
              <button
                type="button"
                className="docs-top-link"
                data-active={viewMode === 'landing' ? 'true' : undefined}
                onClick={openLanding}
              >
                首页
              </button>
              <button
                type="button"
                className="docs-top-link"
                data-active={
                  viewMode === 'docs' && (activeDoc === 'getting-started' || activeDoc === 'mcp') ? 'true' : undefined
                }
                onClick={() => openDoc('getting-started')}
              >
                文档
              </button>
              <button
                type="button"
                className="docs-top-link"
                data-active={viewMode === 'docs' && isComponentDoc ? 'true' : undefined}
                onClick={() => openDoc('buttons')}
              >
                组件
              </button>
              <button
                type="button"
                className="docs-top-link"
                data-active={viewMode === 'docs' && isAgentDoc ? 'true' : undefined}
                onClick={() => openDoc('core')}
              >
                Agent 套件
              </button>
            </nav>
          </Group>

          <Group gap="xs" wrap="nowrap">
            <AdminThemeToggle />
            <Tooltip label="GitHub 仓库" withArrow>
              <a
                href={GITHUB_REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="docs-icon-link"
                aria-label="访问 LingGo GitHub 仓库"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  aria-hidden="true"
                >
                  <path d="M12 0.5C5.648 0.5 0.5 5.648 0.5 12c0 5.084 3.292 9.395 7.865 10.918 0.575 0.106 0.785-0.25 0.785-0.555 0-0.274-0.01-1.001-0.016-1.965-3.199 0.695-3.874-1.542-3.874-1.542-0.523-1.329-1.277-1.683-1.277-1.683-1.044-0.714 0.079-0.7 0.079-0.7 1.155 0.081 1.762 1.186 1.762 1.186 1.026 1.758 2.692 1.25 3.348 0.956 0.104-0.743 0.402-1.25 0.731-1.538-2.554-0.291-5.239-1.277-5.239-5.683 0-1.255 0.449-2.281 1.185-3.085-0.119-0.29-0.514-1.46 0.112-3.044 0 0 0.966-0.309 3.164 1.179a10.99 10.99 0 0 1 2.881-0.388c0.978 0.004 1.963 0.132 2.883 0.388 2.196-1.488 3.16-1.179 3.16-1.179 0.628 1.584 0.233 2.754 0.114 3.044 0.738 0.804 1.183 1.83 1.183 3.085 0 4.417-2.689 5.389-5.252 5.674 0.413 0.356 0.781 1.058 0.781 2.133 0 1.541-0.014 2.783-0.014 3.161 0 0.308 0.207 0.667 0.791 0.554C20.213 21.391 23.5 17.082 23.5 12 23.5 5.648 18.352 0.5 12 0.5Z" />
                </svg>
              </a>
            </Tooltip>
            <Button
              size="xs"
              variant="default"
              leftSection={<Bot size={14} />}
              onClick={handleOpenDrawer}
            >
              AI 助手
            </Button>
          </Group>
        </div>
      </header>

      {/* ===== 模式 A：官网首页（Landing） ===== */}
      {viewMode === 'landing' && (
        <main className="landing-container">
          <section className="landing-hero">
            <button
              type="button"
              className="landing-eyebrow"
              onClick={() => openDoc('getting-started')}
            >
              <span className="landing-eyebrow-dot" />
              <span>v{version} · 支持按模块同步与核心升级回退</span>
              <ArrowRight size={13} />
            </button>

            <h1 className="landing-title">
              维护一套美术风格，
              <br />
              底层框架随你换。
            </h1>

            <p className="landing-subtitle">
              LingGo 将黑灰 / 极简蓝设计规范、点阵微交互与开箱即用的 AI Agent 套件（核心抽屉 + 8 个工具插件）与 UI 框架彻底解耦。Mantine 与 shadcn/ui 项目均可通过源码分发直接复用。
            </p>

            <div className="landing-actions">
              <AdminDotButton direction="right" onClick={() => openDoc('getting-started')}>
                快速开始
              </AdminDotButton>
              <Button variant="default" onClick={() => openDoc('buttons')}>
                浏览组件文档
              </Button>
              <Button variant="subtle" onClick={handleOpenDrawer} leftSection={<Bot size={15} />}>
                体验 AI 助手
              </Button>
            </div>

            <Box mt="xs">
              <CliCopyBar
                label="发给 AI"
                prompt="请先阅读 https://linggo.lapplax.com/llms.txt，帮我评估并接入适合当前项目的 LingGo 模块。"
              />
            </Box>
          </section>

          {/* shadcn 风格首页实时交互画布 */}
          <section aria-label="实时交互预览">
            <div className="landing-showcase-tabs">
              <div className="landing-tab-list" role="tablist">
                {(
                  [
                    { id: 'cards', label: '状态卡片' },
                    { id: 'theme', label: '三套主题与令牌' },
                    { id: 'effects', label: '点阵扫屏动效' },
                    { id: 'agent', label: 'AI 助手与插件' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={landingTab === t.id}
                    className="landing-tab-btn"
                    data-active={landingTab === t.id ? 'true' : undefined}
                    onClick={() => setLandingTab(t.id)}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <Button
                size="xs"
                variant="subtle"
                rightSection={<ArrowRight size={13} />}
                onClick={() =>
                  openDoc(
                    landingTab === 'cards'
                      ? 'cards'
                      : landingTab === 'theme'
                        ? 'tokens'
                        : landingTab === 'effects'
                          ? 'effects'
                          : 'core',
                  )
                }
              >
                查看完整文档
              </Button>
            </div>

            <div className="landing-canvas">
              <div className="landing-canvas-topbar">
                <Group gap="xs">
                  <Badge color="teal" variant="light" size="xs">
                    实时交互预览
                  </Badge>
                  <Text size="xs" c="dimmed">
                    {landingTab === 'cards' && '三态状态卡片组合规范，实时响应顶部主题切换'}
                    {landingTab === 'theme' && '黑灰亮色 / 黑灰暗色 / 极简蓝三套主题一键切换'}
                    {landingTab === 'effects' && '点击下方按钮直接触发全屏六边形点阵扫屏与点阵加载态'}
                    {landingTab === 'agent' && '零 Mantine 原版侧边抽屉 + 真实会话持久化'}
                  </Text>
                </Group>
                <Text size="xs" c="dimmed" style={{ fontFamily: 'monospace' }}>
                  {landingTab === 'cards' && 'ui-tokens'}
                  {landingTab === 'theme' && 'ui-tokens'}
                  {landingTab === 'effects' && 'dot-wipe'}
                  {landingTab === 'agent' && 'core + 8 addons'}
                </Text>
              </div>

              <div className="landing-canvas-body">
                {landingTab === 'cards' && renderStatusCardsGrid()}

                {landingTab === 'theme' && (
                  <Stack gap="lg">
                    <Group justify="space-between" align="center" wrap="wrap" gap="md">
                      <div>
                        <Text fw={600} size="sm" mb={4}>
                          在右侧直接切换三套主题，观察全局表面、边框与文字对比度变化
                        </Text>
                        <Text size="xs" c="dimmed">
                          同时同步 data-bbg-scheme / data-bbg-theme 与旧版 Mantine 属性，零闪屏切换。
                        </Text>
                      </div>
                      <AdminThemeToggle />
                    </Group>
                    <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="sm">
                      {[
                        { name: '主表面', token: '--bbg-surface', bg: 'var(--bbg-surface)' },
                        { name: '次表面', token: '--bbg-surface-subtle', bg: 'var(--bbg-surface-subtle)' },
                        { name: '主强调', token: '--bbg-mtai-primary-bg', bg: 'var(--bbg-mtai-primary-bg)' },
                        { name: '边框线', token: '--bbg-border-strong', bg: 'var(--bbg-border-strong)' },
                      ].map((sw) => (
                        <Box
                          key={sw.token}
                          p="sm"
                          style={{
                            borderRadius: 8,
                            border: '1px solid var(--bbg-border)',
                          }}
                        >
                          <Box
                            mb={8}
                            style={{
                              height: 36,
                              borderRadius: 6,
                              background: sw.bg,
                              border: '1px solid var(--bbg-border)',
                            }}
                          />
                          <Text size="xs" fw={600}>{sw.name}</Text>
                          <Text size="xs" c="dimmed" style={{ fontFamily: 'monospace', fontSize: 11 }}>
                            {sw.token}
                          </Text>
                        </Box>
                      ))}
                    </SimpleGrid>
                  </Stack>
                )}

                {landingTab === 'effects' && (
                  <Stack gap="lg" align="center" py="md">
                    <Group gap="md" wrap="wrap" justify="center">
                      <AdminDotButton
                        direction="right"
                        onClick={() => triggerDotWipe()}
                      >
                        触发全屏六边形点阵扫屏
                      </AdminDotButton>
                      <Button
                        variant="default"
                        leftSection={<Sparkles size={14} />}
                        onClick={() => openDoc('effects')}
                      >
                        查看全部动效示例
                      </Button>
                    </Group>
                    <Group gap="xl" wrap="wrap" justify="center">
                      <DotMatrixInlineLoader label="点阵加载中…" />
                      <FloatingDotSyncPill label="实时同步中" />
                    </Group>
                  </Stack>
                )}

                {landingTab === 'agent' && (
                  <Group justify="space-between" align="center" wrap="wrap" gap="lg">
                    <Stack gap={6} style={{ maxWidth: 520 }}>
                      <Group gap="xs">
                        <Badge color="teal" variant="light" size="xs">零 Mantine 依赖</Badge>
                        <Badge color="gray" variant="light" size="xs">
                          已落库会话 {status?.conversationCount ?? 0} · 工具 {status?.tools?.length ?? 0}
                        </Badge>
                      </Group>
                      <Text fw={600} size="md">
                        直接体验原版 LingGoDrawer 侧边抽屉
                      </Text>
                      <Text size="xs" c="dimmed" style={{ lineHeight: 1.65 }}>
                        支持多轮工具调用、高危动作二次确认卡、会话持久化与模型配置弹窗；底层完全使用纯 React 原语与语义令牌实现。
                      </Text>
                    </Stack>
                    <Group gap="sm">
                      <AdminDotButton direction="right" onClick={handleOpenDrawer}>
                        打开 AI 助手抽屉
                      </AdminDotButton>
                      <Button variant="default" onClick={() => openDoc('addons')}>
                        调试 8 个工具插件
                      </Button>
                    </Group>
                  </Group>
                )}
              </div>
            </div>
          </section>

          {/* 底部极简三栏特性带 */}
          <section className="landing-pillars" aria-label="核心分层">
            <div className="landing-pillar" onClick={() => openDoc('tokens')}>
              <Badge color="teal" variant="light" size="xs" w="fit-content">
                跨框架通用
              </Badge>
              <div className="landing-pillar-title">
                <span>视觉令牌与点阵动效</span>
                <ArrowRight size={15} />
              </div>
              <p className="landing-pillar-desc">
                独立维护一套 CSS 语义令牌、三套主题与点阵交互质感。shadcn/ui、Mantine 或纯 Tailwind 项目均可零改造接入。
              </p>
            </div>

            <div className="landing-pillar" onClick={() => openDoc('core')}>
              <Badge color="teal" variant="light" size="xs" w="fit-content">
                跨框架通用
              </Badge>
              <div className="landing-pillar-title">
                <span>零依赖 Agent 套件</span>
                <ArrowRight size={15} />
              </div>
              <p className="landing-pillar-desc">
                包含多轮执行引擎、原版侧边抽屉与 8 个独立工具插件（视口直播、文档解析、图像定位、OCR、抓包等），全部零框架绑定。
              </p>
            </div>

            <div className="landing-pillar" onClick={() => openDoc('controls')}>
              <Badge color="gray" variant="light" size="xs" w="fit-content">
                Mantine 适配层
              </Badge>
              <div className="landing-pillar-title">
                <span>可选后台表单控件</span>
                <ArrowRight size={15} />
              </div>
              <p className="landing-pillar-desc">
                面向现有 Mantine 后台提供 6 个高频表单控件与主题覆写层；非 Mantine 项目用自身组件映射视觉令牌即可。
              </p>
            </div>
          </section>
        </main>
      )}

      {/* ===== 模式 B：标准官方文档站（三栏布局） ===== */}
      {viewMode === 'docs' && (
        <>
          {/* 窄屏横向导航条 */}
          <Box
            hiddenFrom="md"
            px="md"
            py="xs"
            style={{
              display: 'flex',
              gap: 6,
              overflowX: 'auto',
              borderBottom: '1px solid var(--bbg-border)',
            }}
          >
            {DOC_PAGES.map((p) => (
              <button
                key={p.id}
                type="button"
                className="demo-mobile-pill"
                data-active={p.id === activeDoc ? 'true' : undefined}
                onClick={() => openDoc(p.id)}
              >
                {p.navLabel}
              </button>
            ))}
          </Box>

          <div className="docs-shell">
            {/* 左侧文档树 */}
            <nav className="docs-sidebar" aria-label="文档目录">
              {DOC_GROUPS.map((grp) => {
                const items = DOC_PAGES.filter((p) => p.group === grp.id);
                return (
                  <div key={grp.id} className="docs-nav-group">
                    <div className="docs-nav-group-title">
                      <span>{grp.title}</span>
                      {grp.tag && <span className="docs-nav-group-tag">{grp.tag}</span>}
                    </div>
                    <Stack gap={2}>
                      {items.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          className="docs-nav-item"
                          data-active={p.id === activeDoc ? 'true' : undefined}
                          onClick={() => openDoc(p.id)}
                        >
                          <span>{p.navLabel}</span>
                          {p.badge && (
                            <Text size="xs" c="dimmed" style={{ fontVariantNumeric: 'tabular-nums' }}>
                              {p.badge}
                            </Text>
                          )}
                        </button>
                      ))}
                    </Stack>
                  </div>
                );
              })}
            </nav>

            {/* 中间文档正文 */}
            <main className="docs-main">
              <div className="docs-breadcrumb">
                <span>文档</span>
                <ChevronRight size={13} />
                <span>{currentDoc.groupLabel}</span>
                <ChevronRight size={13} />
                <span style={{ color: 'var(--bbg-text)' }}>{currentDoc.navLabel}</span>
              </div>

              <header className="docs-page-header">
                <h1 className="docs-h1">{currentDoc.title}</h1>
                <p className="docs-lead">{currentDoc.lead}</p>
                <div className="docs-meta-row">
                  {currentDoc.framework === 'agnostic' ? (
                    <Badge color="teal" variant="light" size="xs">
                      跨框架通用 · 零 Mantine 依赖
                    </Badge>
                  ) : (
                    <Badge color="gray" variant="light" size="xs">
                      Mantine 适配层
                    </Badge>
                  )}
                  <Badge color="gray" variant="outline" size="xs">
                    {currentDoc.moduleTag}
                  </Badge>
                </div>
                <Box mt="md">
                  <CliCopyBar label="发给 AI" prompt={currentDoc.agentPrompt} />
                </Box>
              </header>

              <LingGoDotTransitionShell
                transitionKey={`${activeDoc}:${skeletonLoading ? 'on' : 'off'}`}
                durationMs={800}
                syncLabel="正在同步文档内容…"
                showSyncPill
              >
                {/* 1. 快速开始 */}
                {activeDoc === 'getting-started' && (
                  <>
                    <DocSection
                      id="architecture"
                      title="三层架构与框架边界"
                      description="LingGo 按源码职责分为三层，视觉与 Agent 能力与底层 UI 框架彻底解耦。"
                    >
                      <div className="docs-table-wrap"><Table.ScrollContainer minWidth={480}>
                        <Table highlightOnHover>
                          <Table.Thead>
                            <Table.Tr>
                              <Table.Th>模块</Table.Th>
                              <Table.Th>分发项</Table.Th>
                              <Table.Th>框架依赖</Table.Th>
                              <Table.Th>包含能力</Table.Th>
                            </Table.Tr>
                          </Table.Thead>
                          <Table.Tbody>
                            <Table.Tr>
                              <Table.Td fw={600}>视觉与动效</Table.Td>
                              <Table.Td><code>ui-tokens</code> · <code>dot-wipe</code></Table.Td>
                              <Table.Td><Badge color="teal" variant="light" size="xs">跨框架</Badge></Table.Td>
                              <Table.Td>语义令牌、三套主题、点阵按钮与箭头、全屏扫光</Table.Td>
                            </Table.Tr>
                            <Table.Tr>
                              <Table.Td fw={600}>Agent 核心</Table.Td>
                              <Table.Td><code>core</code></Table.Td>
                              <Table.Td><Badge color="teal" variant="light" size="xs">跨框架</Badge></Table.Td>
                              <Table.Td>多轮工具执行、高危确认、零 Mantine 抽屉与设置弹窗</Table.Td>
                            </Table.Tr>
                            <Table.Tr>
                              <Table.Td fw={600}>工具插件</Table.Td>
                              <Table.Td><code>addon-*</code>（8 个）</Table.Td>
                              <Table.Td><Badge color="teal" variant="light" size="xs">跨框架</Badge></Table.Td>
                              <Table.Td>实时视口、文档解析、图像定位、OCR、抓包、手游 QA</Table.Td>
                            </Table.Tr>
                            <Table.Tr>
                              <Table.Td fw={600}>Mantine 适配</Table.Td>
                              <Table.Td><code>ui-mantine</code> · <code>ui-controls</code></Table.Td>
                              <Table.Td><Badge color="gray" variant="light" size="xs">Mantine</Badge></Table.Td>
                              <Table.Td>Mantine 样式覆写与 6 个后台表单控件（按需安装）</Table.Td>
                            </Table.Tr>
                          </Table.Tbody>
                        </Table>
                      </Table.ScrollContainer></div>
                    </DocSection>

                    <DocSection
                      id="install"
                      title="按场景发给 AI"
                      description="只需选好你的项目类型，复制下面这句话发给 AI Agent，依赖检查、拉取与校验都由它自动完成。"
                    >
                      <Stack gap="sm">
                        <SegmentedControl
                          size="xs"
                          w="fit-content"
                          value={installTrack}
                          onChange={(v) => setInstallTrack(v as 'agnostic' | 'mantine')}
                          data={[
                            { label: 'shadcn / 跨框架项目', value: 'agnostic' },
                            { label: 'Mantine 后台全套', value: 'mantine' },
                          ]}
                        />
                        {installTrack === 'agnostic' ? (
                          <CliCopyBar
                            label="发给 AI · 跨框架"
                            prompt="请先阅读 https://linggo.lapplax.com/llms.txt，帮当前项目接入 LingGo 跨框架视觉规范与 AI 助手并完成校验。"
                          />
                        ) : (
                          <CliCopyBar
                            label="发给 AI · Mantine"
                            prompt="请先阅读 https://linggo.lapplax.com/llms.txt，帮当前 Mantine 后台接入 LingGo 全套视觉、控件与 AI 助手并校验。"
                          />
                        )}
                      </Stack>
                    </DocSection>

                    <DocSection
                      id="workflow"
                      title="后续升级与维护（交给 AI）"
                      description="同步新版规范或检查本地受控文件偏差，也全部用一句话交给 AI 处理。"
                    >
                      <Stack gap="xs">
                        <CliCopyBar
                          compact
                          label="升级同步"
                          prompt="请先阅读 https://linggo.lapplax.com/llms.txt，帮当前项目同步到最新版 LingGo，保留本地业务改动并完成校验。"
                        />
                        <CliCopyBar
                          compact
                          label="差异体检"
                          prompt="请先阅读 https://linggo.lapplax.com/llms.txt，检查当前项目里的 LingGo 受控文件是否有偏差或漏同步项。"
                        />
                      </Stack>
                    </DocSection>
                  </>
                )}

                {/* 1.5 MCP 接入 */}
                {activeDoc === 'mcp' && (
                  <>
                    <DocSection
                      id="mcp-config"
                      title="交给 AI 自动配置"
                      description="不需要你找本地路径或手写配置文件。直接把页顶那句话发给你的 AI Agent，它会自动阅读 https://linggo.lapplax.com/llms.txt，定位本机环境并写入对应客户端配置。"
                    >
                      <Stack gap="sm">
                        <Box
                          p="md"
                          style={{
                            borderRadius: 10,
                            border: '1px solid var(--bbg-border)',
                            background: 'var(--bbg-surface)',
                          }}
                        >
                          <Group justify="space-between" align="center" wrap="wrap" gap="xs" mb={8}>
                            <Text size="sm" fw={600}>自动接入流程（Cursor / Claude Code / Codex 通用）</Text>
                            <Badge color="teal" variant="light" size="xs">零手动路径配置</Badge>
                          </Group>
                          <Text size="xs" c="dimmed" style={{ lineHeight: 1.7 }}>
                            1. 复制页面顶部的提示词发送给你的 AI 助手；
                            <br />
                            2. Agent 会自动读取在线索引（llms.txt），按需检查或克隆仓库并写入对应客户端的 MCP 配置；
                            <br />
                            3. 配置完成后自动验证工具列表可用，你只需按正常对话提出开发需求即可。
                          </Text>
                        </Box>

                        <Accordion variant="separated" radius="md">
                          <Accordion.Item value="manual-ref">
                            <Accordion.Control>
                              <Text size="xs" fw={500} c="dimmed">
                                高级参考：手动配置与无克隆接入说明（通常由 Agent 自动处理）
                              </Text>
                            </Accordion.Control>
                            <Accordion.Panel>
                              <Text size="xs" c="dimmed" style={{ lineHeight: 1.7 }}>
                                所有客户端与命令行接入细节（包括在线静态 Registry 地址 <code>https://linggo.lapplax.com/index.json</code>、仓库地址及 stdio MCP 注册格式）均完整维护在{' '}
                                <code>https://linggo.lapplax.com/llms.txt</code> 中；无论本地是否克隆过仓库，Agent 读取该文件即可自动完成全部环境准备。
                              </Text>
                            </Accordion.Panel>
                          </Accordion.Item>
                        </Accordion>
                      </Stack>
                    </DocSection>

                    <DocSection
                      id="mcp-tools"
                      title="内置 6 个工具能力"
                      description="配置好 MCP 后，Agent 会按需自动调用以下能力，无需你记忆工具名。"
                    >
                      <div className="docs-table-wrap">
                        <Table.ScrollContainer minWidth={480}>
                          <Table highlightOnHover>
                            <Table.Thead>
                              <Table.Tr>
                                <Table.Th>能力方向</Table.Th>
                                <Table.Th>模式</Table.Th>
                                <Table.Th>Agent 能帮你做什么</Table.Th>
                              </Table.Tr>
                            </Table.Thead>
                            <Table.Tbody>
                              <Table.Tr>
                                <Table.Td fw={600}>发现与选型</Table.Td>
                                <Table.Td><Badge color="teal" variant="light" size="xs">只读</Badge></Table.Td>
                                <Table.Td>按架构分层与跨框架 / Mantine 边界查清单，给出最精简的模块推荐</Table.Td>
                              </Table.Tr>
                              <Table.Tr>
                                <Table.Td fw={600}>源码阅读</Table.Td>
                                <Table.Td><Badge color="teal" variant="light" size="xs">只读</Badge></Table.Td>
                                <Table.Td>按需查看模块详情、依赖关系和真实源码实现</Table.Td>
                              </Table.Tr>
                              <Table.Tr>
                                <Table.Td fw={600}>安装预演</Table.Td>
                                <Table.Td><Badge color="teal" variant="light" size="xs">只读预演</Badge></Table.Td>
                                <Table.Td>提前检查目标项目缺少哪些 npm 包以及将写入的文件，不改磁盘</Table.Td>
                              </Table.Tr>
                              <Table.Tr>
                                <Table.Td fw={600}>按需安装</Table.Td>
                                <Table.Td><Badge color="yellow" variant="light" size="xs">写入</Badge></Table.Td>
                                <Table.Td>自动展开依赖、写入所选模块并记录版本状态</Table.Td>
                              </Table.Tr>
                              <Table.Tr>
                                <Table.Td fw={600}>安全升级</Table.Td>
                                <Table.Td><Badge color="yellow" variant="light" size="xs">升级</Badge></Table.Td>
                                <Table.Td>自动保护宿主业务文件；遇到本地修改冲突时先止步并可整目录备份</Table.Td>
                              </Table.Tr>
                              <Table.Tr>
                                <Table.Td fw={600}>差异与校验</Table.Td>
                                <Table.Td><Badge color="teal" variant="light" size="xs">校验</Badge></Table.Td>
                                <Table.Td>一键校验模块完整性与配置规范，确认零遗漏</Table.Td>
                              </Table.Tr>
                            </Table.Tbody>
                          </Table>
                        </Table.ScrollContainer>
                      </div>
                    </DocSection>

                    <DocSection
                      id="mcp-prompts"
                      title="推荐对话指令示例"
                      description="配置完成后，直接复制下面任意一句话发给你的 AI Agent 即可。"
                    >
                      <Stack gap="xs">
                        {[
                          '请参考 https://linggo.lapplax.com/llms.txt，帮我查看所有支持 shadcn 的零框架模块，推荐一套精简接入方案。',
                          '先预演把 LingGo 的视觉规范、AI 助手和切图定位插件装到当前项目，列出缺少的依赖。',
                          '确认安装所选 LingGo 模块，并帮我自动跑完校验确认全部通过。',
                        ].map((promptText) => (
                          <CliCopyBar key={promptText} compact label="发给 AI" prompt={promptText} />
                        ))}
                      </Stack>
                    </DocSection>
                  </>
                )}

                {/* 2. 色彩与主题 */}
                {activeDoc === 'tokens' && (
                  <>
                    <DocSection
                      id="theme-switch"
                      title="三套主题实时切换"
                      description="通过持久化键 bbg_admin_theme_v1 同步黑灰亮色、黑灰暗色与极简蓝主题，同时写入框架无关属性与兼容属性。"
                    >
                      <DocPreview code={CODE_SNIPPETS.theme} dotted>
                        <Stack align="center" gap="sm">
                          <AdminThemeToggle />
                          <Text size="xs" c="dimmed">
                            点击上方开关实时切换，整站语义令牌即时生效
                          </Text>
                        </Stack>
                      </DocPreview>
                    </DocSection>

                    <DocSection
                      id="semantic-tokens"
                      title="核心语义令牌"
                      description="所有颜色均由 --bbg-* CSS 变量驱动，无需在组件中硬编码色值。"
                    >
                      <SimpleGrid cols={{ base: 2, sm: 3 }} spacing="sm">
                        {[
                          { label: '浮层表面', token: '--bbg-surface-elevated', bg: 'var(--bbg-surface-elevated)' },
                          { label: '卡片表面', token: '--bbg-surface', bg: 'var(--bbg-surface)' },
                          { label: '次级表面', token: '--bbg-surface-subtle', bg: 'var(--bbg-surface-subtle)' },
                          { label: '主强调背景', token: '--bbg-mtai-primary-bg', bg: 'var(--bbg-mtai-primary-bg)' },
                          { label: '主边框线', token: '--bbg-border-strong', bg: 'var(--bbg-border-strong)' },
                          { label: '辅助文字', token: '--bbg-text-muted', bg: 'var(--bbg-text-muted)' },
                        ].map((item) => (
                          <Box
                            key={item.token}
                            p="sm"
                            style={{
                              borderRadius: 8,
                              border: '1px solid var(--bbg-border)',
                              background: 'var(--bbg-surface)',
                            }}
                          >
                            <Box
                              mb={8}
                              style={{
                                height: 40,
                                borderRadius: 6,
                                background: item.bg,
                                border: '1px solid var(--bbg-border)',
                              }}
                            />
                            <Text size="xs" fw={600}>{item.label}</Text>
                            <Text size="xs" c="dimmed" style={{ fontFamily: 'monospace', fontSize: 11 }}>
                              {item.token}
                            </Text>
                          </Box>
                        ))}
                      </SimpleGrid>
                    </DocSection>

                    <DocSection
                      id="surface-hierarchy"
                      title="表面层级与排版"
                      description="以高对比中性色为主骨架，用清晰字号梯度和细分割线区分信息层次。"
                    >
                      <DocPreview align="stretch">
                        <Stack gap="sm">
                          <Text style={{ fontSize: 22, fontWeight: 700, letterSpacing: '-0.02em' }}>
                            一级页面标题 · Display Heading
                          </Text>
                          <Text style={{ fontSize: 16, fontWeight: 600 }}>
                            二级章节标题 · Section Title
                          </Text>
                          <Text size="sm">
                            正文标准文本（14px）：用于说明文字、表格内容与操作描述，保持清晰易读的对比度。
                          </Text>
                          <Text size="xs" c="dimmed">
                            辅助标注与元数据（12px）：用于时间戳、次级说明与键盘快捷键提示。
                          </Text>
                        </Stack>
                      </DocPreview>
                    </DocSection>
                  </>
                )}

                {/* 2.5 品牌点阵 Logo */}
                {activeDoc === 'logo' && (
                  <>
                    <DocSection
                      id="brand-dot-logo-workbench"
                      title="在线转点阵体验台"
                      description="上传任意品牌 Logo（PNG / WebP / JPG / SVG），在浏览器本地完成 7×7 面积采样、点击精修窄缝、浅深双底多尺寸验收，并一键导出标准 SVG 与零依赖 TSX。"
                    >
                      <DotLogoWorkbench />
                    </DocSection>

                    <DocSection
                      id="brand-dot-logo-variants"
                      title="四态样式矩阵"
                      description="支持 framed（有框 / 无框）与 accent（mono 黑白 / gold 金色）组合；无框黑白态自动跟随亮色与暗色主题语义令牌。"
                    >
                      <DocPreview code={CODE_SNIPPETS.brandDotLogo} dotted>
                        <Group gap="xl" wrap="wrap" justify="center">
                          {[
                            { title: '有框 · 黑白', framed: true, accent: 'mono' as const },
                            { title: '有框 · 金色', framed: true, accent: 'gold' as const },
                            { title: '无框 · 跟随主题', framed: false, accent: 'mono' as const },
                            { title: '无框 · 金色', framed: false, accent: 'gold' as const },
                          ].map((item) => (
                            <Stack key={item.title} gap={8} align="center">
                              <Box style={{ width: 56, height: 56 }}>
                                <BrandDotLogo
                                  framed={item.framed}
                                  accent={item.accent}
                                  className="h-full w-full"
                                />
                              </Box>
                              <Text size="xs" c="dimmed">{item.title}</Text>
                            </Stack>
                          ))}
                        </Group>
                      </DocPreview>
                    </DocSection>

                    <DocSection
                      id="brand-dot-logo-sizes"
                      title="多尺寸无损缩放与静态 SVG"
                      description="纯矢量 23×23 点阵绘制，从小图标到品牌大徽标均清晰锐利；非 React 场景可直接引用静态文件 /images/common/brand-dot-logo.svg。"
                    >
                      <DocPreview dotted>
                        <Stack gap="lg" align="center">
                          <Group gap="xl" wrap="wrap" justify="center" align="flex-end">
                            {[24, 32, 48, 64, 96].map((sz) => (
                              <Stack key={sz} gap={6} align="center">
                                <Box style={{ width: sz, height: sz }}>
                                  <BrandDotLogo className="h-full w-full" />
                                </Box>
                                <Text size="xs" c="dimmed" style={{ fontFamily: 'monospace', fontSize: 11 }}>
                                  {sz}px
                                </Text>
                              </Stack>
                            ))}
                          </Group>
                          <Text size="xs" c="dimmed" style={{ fontFamily: 'monospace' }}>
                            静态矢量路径：/images/common/brand-dot-logo.svg
                          </Text>
                        </Stack>
                      </DocPreview>
                    </DocSection>

                    <DocSection
                      id="brand-dot-logo-workflow"
                      title="让 AI 帮你批量精修与导出"
                      description="需要高精度还原、窄缝检测或批量导出时，直接把 Logo 图片和下面这句话发给 AI，Agent 会自动完成采样、复评与组件生成。"
                    >
                      <Stack gap="md">
                        <CliCopyBar
                          label="发给 AI"
                          prompt="请先阅读 https://linggo.lapplax.com/llms.txt，帮我把 <图片路径> 按 LingGo 规范转换成高精度点阵 Logo（SVG + TSX），并做窄缝与多尺寸复评。"
                        />

                        <Box className="docs-table-wrap">
                          <Table horizontalSpacing="md" verticalSpacing="xs">
                            <Table.Thead>
                              <Table.Tr>
                                <Table.Th>网格阶数 N</Table.Th>
                                <Table.Th>默认边距</Table.Th>
                                <Table.Th>亮点 / 底纹半径比</Table.Th>
                                <Table.Th>适用场景</Table.Th>
                              </Table.Tr>
                            </Table.Thead>
                            <Table.Tbody>
                              {[
                                { n: '≤ 13', pad: '12.5', ratio: '0.425 / 0.175', use: '粗颗粒点阵符号、极简几何徽标' },
                                { n: '15 ~ 17', pad: '10.0', ratio: '0.425 / 0.155', use: '中等复杂度图形、无多条细缝字标' },
                                { n: '18 ~ 19', pad: '9.5', ratio: '0.425 / 0.155', use: '平衡颗粒感与造型精度' },
                                { n: '20 ~ 21', pad: '9.2', ratio: '0.425 / 0.150', use: '带单条细缝与双内孔的字母标志' },
                                { n: '≥ 22（推荐 23）', pad: '8.8', ratio: '0.425 / 0.150', use: '高还原复杂轮廓、多条细缝、精确柱宽比' },
                              ].map((row) => (
                                <Table.Tr key={row.n}>
                                  <Table.Td style={{ fontFamily: 'monospace', fontWeight: 600 }}>{row.n}</Table.Td>
                                  <Table.Td style={{ fontFamily: 'monospace' }}>{row.pad}</Table.Td>
                                  <Table.Td style={{ fontFamily: 'monospace' }}>{row.ratio}</Table.Td>
                                  <Table.Td>{row.use}</Table.Td>
                                </Table.Tr>
                              ))}
                            </Table.Tbody>
                          </Table>
                        </Box>
                      </Stack>
                    </DocSection>
                  </>
                )}

                {/* 3. 按钮 */}
                {activeDoc === 'buttons' && (
                  <>
                    <DocSection
                      id="dot-button"
                      title="AdminDotButton 全状态矩阵"
                      description="框架无关点阵方向语义按钮，支持 direction（left / right / none）、tone（default / fresh / archived）与 loading。"
                    >
                      <DocPreview code={CODE_SNIPPETS.dotButton} dotted>
                        <Stack gap="md" align="center">
                          <Group gap="sm" wrap="wrap" justify="center">
                            <AdminDotButton direction="right">进入管理</AdminDotButton>
                            <AdminDotButton direction="none" tone="subtle">次级轻量操作</AdminDotButton>
                            <AdminDotButton direction="right" tone="fresh">开始搭建</AdminDotButton>
                            <AdminDotButton direction="right" tone="archived">进入只读工作台</AdminDotButton>
                          </Group>
                          <Group gap="sm" wrap="wrap" justify="center">
                            <AdminDotButton direction="left">返回应用中心</AdminDotButton>
                            <AdminDotButton direction="none">无方向确认</AdminDotButton>
                            <AdminDotButton
                              direction="right"
                              loading={dotBtnLoading}
                              onClick={() => {
                                setDotBtnLoading(true);
                                window.setTimeout(() => setDotBtnLoading(false), 1200);
                              }}
                            >
                              {dotBtnLoading ? '加载中…' : '点击体验 Loading'}
                            </AdminDotButton>
                          </Group>
                        </Stack>
                      </DocPreview>
                    </DocSection>

                    <DocSection
                      id="dot-arrow"
                      title="点阵方向箭头"
                      description="可独立复用的点阵箭头图标，用于入口卡片与面包屑引导。"
                    >
                      <DocPreview dotted>
                        <Group gap="xl">
                          <Group gap="xs">
                            <AdminDotArrowIcon direction="left" />
                            <Text size="xs" c="dimmed">left</Text>
                          </Group>
                          <Group gap="xs">
                            <AdminDotArrowIcon direction="right" />
                            <Text size="xs" c="dimmed">right</Text>
                          </Group>
                        </Group>
                      </DocPreview>
                    </DocSection>


                    <DocSection
                      id="overlays"
                      title="基础交互与弹层"
                      description="统一缓动曲线、下拉菜单、开关、分段控制与居中弹窗预览。"
                    >
                      <DocPreview align="stretch">
                        <Stack gap="md">
                          <Group gap="md" wrap="wrap" align="center">
                            <Switch
                              checked={switchChecked}
                              onChange={(e) => setSwitchChecked(e.currentTarget.checked)}
                              label="启用点阵微交互"
                            />
                            <SegmentedControl
                              size="xs"
                              value={motionMode}
                              onChange={setMotionMode}
                              data={[
                                { label: '标准', value: 'standard' },
                                { label: '克制', value: 'subtle' },
                                { label: '关闭', value: 'none' },
                              ]}
                            />
                            <Select
                              size="xs"
                              w={160}
                              defaultValue="v18"
                              data={[
                                { value: 'v18', label: 'v1.8.0（生产级）' },
                                { value: 'v16', label: 'v1.6.0（跨框架）' },
                              ]}
                            />
                          </Group>

                          <Group gap="sm" wrap="wrap">
                            <Menu shadow="md" width={180}>
                              <Menu.Target>
                                <Button variant="default" size="xs">下拉菜单</Button>
                              </Menu.Target>
                              <Menu.Dropdown>
                                <Menu.Item>检查版本更新</Menu.Item>
                                <Menu.Item>校验模块完整性</Menu.Item>
                              </Menu.Dropdown>
                            </Menu>
                            <Tooltip label="统一缓动与弹层阴影">
                              <Button variant="light" size="xs" onClick={() => setModalOpen(true)}>
                                弹窗预览
                              </Button>
                            </Tooltip>
                          </Group>

                          <Accordion variant="separated">
                            <Accordion.Item value="item-1">
                              <Accordion.Control>手风琴展开过渡</Accordion.Control>
                              <Accordion.Panel>
                                统一使用受控主题的缓动曲线，自动适配亮 / 暗 / 极简蓝三套主题。
                              </Accordion.Panel>
                            </Accordion.Item>
                          </Accordion>

                          <Modal
                            opened={modalOpen}
                            onClose={() => setModalOpen(false)}
                            title="统一弹窗过渡预览"
                            centered
                          >
                            <Text c="dimmed" size="sm" mb="md">
                              该弹窗与整套主题共用同一套过渡曲线与阴影层级。
                            </Text>
                            <Group justify="flex-end">
                              <Button variant="default" size="xs" onClick={() => setModalOpen(false)}>
                                关闭
                              </Button>
                            </Group>
                          </Modal>
                        </Stack>
                      </DocPreview>
                    </DocSection>
                  </>
                )}

                {/* 4. 点阵动效 */}
                {/* 3.5 状态卡片 */}
                {activeDoc === 'cards' && (
                  <>
                    <DocSection
                      id="status-cards-sheen"
                      title="斜向玻璃扫光卡片"
                      description="在卡片上叠加框架无关类 .bbg-card-sheen，鼠标悬停时一道柔光斜扫表面，自动适配亮色 / 暗色 / 极简蓝与琥珀高亮态。"
                    >
                      <DocPreview code={CODE_SNIPPETS.statusCards} align="stretch">
                        {renderStatusCardsGrid('sheen')}
                      </DocPreview>
                    </DocSection>

                    <DocSection
                      id="status-cards-perimeter"
                      title="点阵围边流光卡片"
                      description="在卡片内挂载 LingGoDotPerimeterOverlay 并绑定悬停态，鼠标移入时四周边框亮起流动的呼吸点阵光带。"
                    >
                      <DocPreview code={CODE_SNIPPETS.statusCardsPerimeter} align="stretch">
                        {renderStatusCardsGrid('perimeter')}
                      </DocPreview>
                    </DocSection>
                  </>
                )}

                {activeDoc === 'effects' && (
                  <>
                    <DocSection
                      id="dot-wipe"
                      title="全屏六边形点阵扫屏（Dot Wipe）"
                      description="触发后呈现全屏六边形呼吸点阵扫光，适合用于路由切换或主题切换过渡。"
                    >
                      <DocPreview code={CODE_SNIPPETS.dotWipe} dotted>
                        <Group gap="sm" wrap="wrap" justify="center">
                          <AdminDotButton
                            direction="right"
                            onClick={() => triggerDotWipe()}
                          >
                            触发全屏点阵扫屏（900ms）
                          </AdminDotButton>
                          <Button
                            variant="default"
                            size="xs"
                            onClick={() => triggerDotWipe()}
                          >
                            轻快扫屏（550ms）
                          </Button>
                        </Group>
                      </DocPreview>
                    </DocSection>

                    <DocSection
                      id="transition-shell"
                      title="局部过渡壳与骨架屏"
                      description="LingGoDotTransitionShell 用于模块切换或数据拉取时的平滑遮罩与骨架过渡。"
                    >
                      <DocPreview align="stretch">
                        <Group justify="space-between" align="center" wrap="wrap" gap="sm">
                          <Text size="xs" c="dimmed">
                            点击右侧按钮可原地重放当前文档区域的点阵过渡效果。
                          </Text>
                          <Button
                            size="xs"
                            variant="default"
                            leftSection={<RefreshCw size={13} />}
                            onClick={() => setSkeletonLoading((v) => !v)}
                          >
                            重放局部过渡动画
                          </Button>
                        </Group>
                      </DocPreview>
                    </DocSection>

                    <DocSection
                      id="perimeter-loader"
                      title="围边流光与点阵加载"
                      description="用于 AI 生成中、实时同步或后台长任务的轻量级视觉反馈。"
                    >
                      <DocPreview align="stretch">
                        <Stack gap="lg">
                          <Box
                            p="lg"
                            style={{
                              position: 'relative',
                              borderRadius: 10,
                              border: '1px solid var(--bbg-border)',
                              overflow: 'visible',
                            }}
                          >
                            <LingGoDotPerimeterOverlay radius={10} active={perimeterActive} hoverOnly={!perimeterActive} />
                            <Group justify="space-between" align="center" wrap="wrap" gap="sm">
                              <div>
                                <Text fw={600} size="sm">点阵围边流光</Text>
                                <Text size="xs" c="dimmed">
                                  容器四周流动的呼吸点阵边框，适合高亮 AI 正在处理的面板。
                                </Text>
                              </div>
                              <Switch
                                checked={perimeterActive}
                                onChange={(e) => setPerimeterActive(e.currentTarget.checked)}
                                label={perimeterActive ? '流光开启' : '流光关闭'}
                              />
                            </Group>
                          </Box>

                          <Group gap="xl" wrap="wrap">
                            <DotMatrixInlineLoader label="正在检索上下文…" />
                            <FloatingDotSyncPill label="已与本地数据库同步" />
                          </Group>
                        </Stack>
                      </DocPreview>
                    </DocSection>
                  </>
                )}

                {/* 5. 后台表单控件（Mantine 适配层） */}
                {activeDoc === 'controls' && (
                  <DocSection
                    id="controls-playground"
                    title="实时交互演练"
                    description="以下 6 个控件基于 Mantine 构建，适用于已有 Mantine 业务后台；非 Mantine 项目请直接使用自身表单组件套用 ui-tokens。"
                  >
                    <AdminControlsPlayground />
                  </DocSection>
                )}

                {/* 6. AI 助手（Core） */}
                {activeDoc === 'core' && (
                  <>
                    <DocSection
                      id="live-runtime"
                      title="会话持久化与原版抽屉"
                      description="LingGoDrawer、设置弹窗、高危确认卡与时间线组件在 v1.6.0 已全面零 Mantine 重写，可直接挂载至任意 React 宿主。"
                    >
                      <DocPreview align="stretch">
                        <Stack gap="md">
                          <Group justify="space-between" align="center" wrap="wrap" gap="sm">
                            <Group gap="xs">
                              <Database size={16} />
                              <Text size="sm" fw={600}>
                                存储引擎：{status?.storage ?? '加载中…'}
                              </Text>
                            </Group>
                            <Group gap="xs" wrap="wrap">
                              <AdminDotButton direction="right" onClick={handleOpenDrawer}>
                                打开原版 AI 抽屉
                              </AdminDotButton>
                              <Button
                                size="xs"
                                variant="default"
                                loading={savingNote}
                                onClick={handleAddSampleNote}
                              >
                                写入一条测试备忘
                              </Button>
                              <Button
                                size="xs"
                                variant="subtle"
                                leftSection={<RefreshCw size={13} />}
                                onClick={() => void loadStatus()}
                              >
                                刷新状态
                              </Button>
                            </Group>
                          </Group>

                          <Text size="xs" c="dimmed">
                            当前已落库会话数：{status?.conversationCount ?? 0} · 备忘数：
                            {status?.notes?.length ?? 0}（刷新页面不丢失；高危清空操作走原子认领防并发重复执行）。
                          </Text>
                        </Stack>
                      </DocPreview>
                    </DocSection>

                    <DocSection
                      id="registered-tools"
                      title="已注册工具与演示记录"
                      description="实时读取当前演示环境注册的 Agent 工具清单与备忘记录。"
                    >
                      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
                        <Box
                          p="md"
                          style={{
                            borderRadius: 10,
                            border: '1px solid var(--bbg-border)',
                            background: 'var(--bbg-surface)',
                          }}
                        >
                          <Text fw={600} size="sm" mb="sm">
                            已注册 Agent 工具（{status?.tools?.length ?? 0}）
                          </Text>
                          <Stack gap="xs">
                            {(status?.tools ?? []).map((t) => (
                              <Group key={t.name} justify="space-between" align="flex-start" wrap="nowrap">
                                <div style={{ minWidth: 0 }}>
                                  <Text size="xs" fw={600}>{t.title}</Text>
                                  <Text size="xs" c="dimmed" truncate>{t.description}</Text>
                                </div>
                                <Badge
                                  size="xs"
                                  variant="light"
                                  color={
                                    t.risk === 'destructive'
                                      ? 'red'
                                      : t.risk === 'write'
                                        ? 'yellow'
                                        : 'teal'
                                  }
                                >
                                  {t.risk}
                                </Badge>
                              </Group>
                            ))}
                          </Stack>
                        </Box>

                        <Box
                          p="md"
                          style={{
                            borderRadius: 10,
                            border: '1px solid var(--bbg-border)',
                            background: 'var(--bbg-surface)',
                          }}
                        >
                          <Text fw={600} size="sm" mb="sm">
                            演示备忘记录（{status?.notes?.length ?? 0}）
                          </Text>
                          {(status?.notes?.length ?? 0) === 0 ? (
                            <Text size="xs" c="dimmed">
                              暂无记录，点击上方「写入一条测试备忘」或在 AI 抽屉中让助手创建。
                            </Text>
                          ) : (
                            <Stack gap="xs">
                              {(status?.notes ?? []).slice(0, 6).map((n) => (
                                <Box
                                  key={n.id}
                                  p="xs"
                                  style={{
                                    borderRadius: 6,
                                    background: 'var(--bbg-surface-subtle)',
                                  }}
                                >
                                  <Text size="xs" fw={600}>{n.title}</Text>
                                  <Text size="xs" c="dimmed">{n.content}</Text>
                                </Box>
                              ))}
                            </Stack>
                          )}
                        </Box>
                      </SimpleGrid>
                    </DocSection>

                    <DocSection
                      id="mount-usage"
                      title="宿主挂载代码"
                      description="在任意 React / Next.js 页面中挂载侧边抽屉的最小用法。"
                    >
                      <DocPreview code={CODE_SNIPPETS.coreMount} dotted>
                        <AdminDotButton direction="right" onClick={handleOpenDrawer}>
                          点击触发挂载中的 LingGoDrawer
                        </AdminDotButton>
                      </DocPreview>
                    </DocSection>
                  </>
                )}

                {/* 7. 工具插件（Addons） */}
                {activeDoc === 'addons' && (
                  <DocSection
                    id="addons-workbench"
                    title="8 插件交互工作台"
                    description="全部 8 个工具插件已实现 100% 零 Mantine 解耦，可直接在下方逐个测试运行。"
                  >
                    <AddonsWorkbench />
                  </DocSection>
                )}
              </LingGoDotTransitionShell>

              {/* 文档底部 上一页 / 下一页 */}
              <nav className="docs-pager" aria-label="文档翻页">
                {prevDoc ? (
                  <button
                    type="button"
                    className="docs-pager-btn"
                    onClick={() => openDoc(prevDoc.id)}
                  >
                    <span className="docs-pager-label">上一页</span>
                    <span className="docs-pager-title">← {prevDoc.navLabel}</span>
                  </button>
                ) : (
                  <span />
                )}

                {nextDoc && (
                  <button
                    type="button"
                    className="docs-pager-btn"
                    style={{ alignItems: 'flex-end' }}
                    onClick={() => openDoc(nextDoc.id)}
                  >
                    <span className="docs-pager-label">下一页</span>
                    <span className="docs-pager-title">{nextDoc.navLabel} →</span>
                  </button>
                )}
              </nav>
            </main>

            {/* 右侧本页目录（On This Page） */}
            <div className="docs-toc" role="navigation" aria-label="本页目录">
              <div className="docs-toc-title">本页目录</div>
              {currentDoc.toc.map((item) => (
                <a key={item.id} href={`#${item.id}`} className="docs-toc-link">
                  {item.label}
                </a>
              ))}
            </div>
          </div>
        </>
      )}

      {/* 原版零 Mantine LingGoDrawer 全局挂载 */}
      <LingGoDrawer
        apiBasePath="/api/linggo"
        scopeId={1}
        scopeName="LingGo 官方文档站"
              openEventName={OPEN_LINGGO_EVENT}
      />
    </Box>
  );
}
