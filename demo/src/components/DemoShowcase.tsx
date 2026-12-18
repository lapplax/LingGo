'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Accordion,
  Badge,
  Box,
  Button,
  Card,
  Container,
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
  Title,
  Tooltip,
  UnstyledButton,
} from '@mantine/core';
import {
  Bot,
  Compass,
  Database,
  MousePointerClick,
  Palette,
  RefreshCw,
  Sliders,
  Sparkles,
  Wrench,
} from 'lucide-react';
import AddonsWorkbench from '@/components/AddonsWorkbench';
import AdminControlsPlayground from '@/components/AdminControlsPlayground';
import CliCopyBar from '@/components/CliCopyBar';
import AdminDotArrowIcon from '@/components/admin/AdminDotArrowIcon';
import AdminDotButton from '@/components/admin/AdminDotButton';
import AdminThemeToggle from '@/components/admin/AdminThemeToggle';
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

type SectionId =
  | 'overview'
  | 'ui-base'
  | 'buttons'
  | 'controls'
  | 'effects'
  | 'core'
  | 'addons';

interface NavSection {
  id: SectionId;
  label: string;
  badge?: string;
  icon: typeof Compass;
  cliLabel: string;
  cliCommand: string;
}

const NAV_SECTIONS: NavSection[] = [
  {
    id: 'overview',
    label: '概览',
    badge: 'v1.5.0',
    icon: Compass,
    cliLabel: 'registry',
    cliCommand: 'node scripts/linggo.mjs list',
  },
  {
    id: 'ui-base',
    label: '基础规范',
    badge: 'ui-base',
    icon: Palette,
    cliLabel: 'ui-base',
    cliCommand: 'node scripts/linggo.mjs add ui-base --target <项目>',
  },
  {
    id: 'buttons',
    label: '按钮与交互',
    badge: 'ui-base',
    icon: MousePointerClick,
    cliLabel: 'ui-base',
    cliCommand: 'node scripts/linggo.mjs add ui-base --target <项目>',
  },
  {
    id: 'controls',
    label: '表单控件',
    badge: '6 控件',
    icon: Sliders,
    cliLabel: 'ui-controls',
    cliCommand: 'node scripts/linggo.mjs add ui-controls --target <项目>',
  },
  {
    id: 'effects',
    label: '动效',
    badge: 'dot-wipe',
    icon: Sparkles,
    cliLabel: 'dot-wipe',
    cliCommand: 'node scripts/linggo.mjs add dot-wipe --target <项目>',
  },
  {
    id: 'core',
    label: 'AI 助手（Core）',
    badge: 'core',
    icon: Bot,
    cliLabel: 'core-starter',
    cliCommand: 'node scripts/linggo.mjs add core-starter --target <项目>',
  },
  {
    id: 'addons',
    label: '工具插件（Addons）',
    badge: '8 插件',
    icon: Wrench,
    cliLabel: 'addon-*',
    cliCommand: 'node scripts/linggo.mjs add addon-image-tools addon-vision-locate --target <项目>',
  },
];

const OPEN_LINGGO_EVENT = 'linggo-showcase:open';

export default function DemoShowcase() {
  const [bootKey, setBootKey] = useState<number>(0);
  const [activeSection, setActiveSection] = useState<SectionId>('overview');
  const [skeletonLoading, setSkeletonLoading] = useState(false);
  const [perimeterActive, setPerimeterActive] = useState(true);
  const [switchChecked, setSwitchChecked] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [motionMode, setMotionMode] = useState('standard');
  const [dotBtnLoading, setDotBtnLoading] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => setBootKey(1), 40);
    return () => window.clearTimeout(t);
  }, []);

  const [status, setStatus] = useState<DemoStatusResponse | null>(null);
  const [savingNote, setSavingNote] = useState(false);

  const loadStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/demo/status', { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as DemoStatusResponse;
        setStatus(data);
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
          title: `展厅落库验证 #${(status?.notes.length ?? 0) + 1}`,
          content: `通过 SQLite 持久化写入（${new Date().toLocaleTimeString('zh-CN')}）`,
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

  const currentMeta = NAV_SECTIONS.find((s) => s.id === activeSection) ?? NAV_SECTIONS[0];

  return (
    <Box style={{ minHeight: '100vh', paddingBottom: 80, overflowX: 'clip' }}>
      {/* 顶栏 */}
      <Box
        component="header"
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 40,
          borderBottom: '1px solid var(--mantine-color-default-border)',
          backdropFilter: 'blur(10px)',
          background: 'color-mix(in srgb, var(--mantine-color-body) 88%, transparent)',
        }}
      >
        <Container size="xl" py="sm">
          <Group justify="space-between" wrap="wrap" gap="sm">
            <Group gap="sm">
              <LingGoMark className="h-[26px] w-[26px]" />
              <div>
                <Group gap="xs">
                  <Title order={2} style={{ fontSize: 18, lineHeight: 1.2 }}>
                    LingGo 全能力交互展厅
                  </Title>
                  <Badge variant="light" color="blue">
                    v1.5.0
                  </Badge>
                </Group>
                <Text size="xs" c="dimmed">
                  三层目录（UI / Core / Addons）· 统一 Registry 分发 · 原版 SQLite 抽屉实跑
                </Text>
              </div>
            </Group>

            <Group gap="sm" wrap="wrap">
              <AdminThemeToggle />
              <Button
                color="blue"
                variant="filled"
                leftSection={<LingGoMark className="h-4 w-4" tone="current" />}
                onClick={handleOpenDrawer}
              >
                打开灵构助手
              </Button>
            </Group>
          </Group>
        </Container>
      </Box>

      <Container size="xl" pt="lg">
        {/* 中窄屏（< 992px）：顶部横向可滚动导航条 */}
        <Box
          hiddenFrom="md"
          mb="md"
          style={{
            display: 'flex',
            gap: 8,
            overflowX: 'auto',
            paddingBottom: 6,
            maxWidth: '100%',
            WebkitOverflowScrolling: 'touch',
          }}
        >
          {NAV_SECTIONS.map((sec) => {
            const Icon = sec.icon;
            const active = sec.id === activeSection;
            return (
              <UnstyledButton
                key={sec.id}
                onClick={() => setActiveSection(sec.id)}
                style={{
                  flexShrink: 0,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '7px 12px',
                  borderRadius: 999,
                  fontSize: 13,
                  fontWeight: active ? 600 : 500,
                  border: active
                    ? '1px solid var(--mantine-color-blue-filled)'
                    : '1px solid var(--mantine-color-default-border)',
                  background: active
                    ? 'var(--mantine-color-blue-light)'
                    : 'var(--mantine-color-body)',
                  color: active ? 'var(--mantine-color-blue-light-color)' : 'inherit',
                  whiteSpace: 'nowrap',
                }}
              >
                <Icon size={14} />
                <span>{sec.label}</span>
              </UnstyledButton>
            );
          })}
        </Box>

        {/* 主体布局：桌面端左侧固定导航 + 右侧单主题画廊 */}
        <Box
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 24,
            minWidth: 0,
          }}
        >
          {/* 左侧目录导航（>= 992px） */}
          <Box
            component="nav"
            aria-label="展厅目录导航"
            visibleFrom="md"
            style={{
              width: 236,
              flexShrink: 0,
              position: 'sticky',
              top: 84,
              alignSelf: 'flex-start',
            }}
          >
            <Card withBorder radius="md" p="xs">
              <Stack gap={4}>
                <Text size="xs" fw={600} c="dimmed" px={10} py={6}>
                  模块目录（7 个主题）
                </Text>
                {NAV_SECTIONS.map((sec) => {
                  const Icon = sec.icon;
                  const active = sec.id === activeSection;
                  return (
                    <UnstyledButton
                      key={sec.id}
                      onClick={() => setActiveSection(sec.id)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        width: '100%',
                        padding: '9px 10px',
                        borderRadius: 8,
                        fontSize: 13.5,
                        fontWeight: active ? 600 : 500,
                        background: active ? 'var(--mantine-color-blue-light)' : 'transparent',
                        color: active ? 'var(--mantine-color-blue-light-color)' : 'inherit',
                        transition: 'background-color 140ms ease',
                      }}
                    >
                      <Group gap={8} wrap="nowrap" style={{ minWidth: 0 }}>
                        <Icon size={15} style={{ flexShrink: 0 }} />
                        <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {sec.label}
                        </span>
                      </Group>
                      {sec.badge && (
                        <Badge
                          size="xs"
                          variant={active ? 'filled' : 'light'}
                          color={active ? 'blue' : 'gray'}
                          style={{ flexShrink: 0 }}
                        >
                          {sec.badge}
                        </Badge>
                      )}
                    </UnstyledButton>
                  );
                })}
              </Stack>
            </Card>
          </Box>

          {/* 右侧单主题画廊 */}
          <Box style={{ flex: 1, minWidth: 0 }}>
            <Stack gap="md">
              {/* 顶部统一 CLI 接入命令条 */}
              <CliCopyBar label={currentMeta.cliLabel} command={currentMeta.cliCommand} />

              <LingGoDotTransitionShell
                transitionKey={`${bootKey}:${activeSection}:${skeletonLoading ? 'on' : 'off'}`}
                durationMs={900}
                syncLabel="正在同步展厅内容…"
                showSyncPill
              >
                {/* 1. 概览 */}
                {activeSection === 'overview' && (
                  <Stack gap="lg">
                    <Card withBorder radius="md" p="lg">
                      <Stack gap="sm">
                        <Group justify="space-between" wrap="wrap" gap="xs">
                          <Title order={2}>LingGo v1.5.0：三层源码目录 + 统一 Registry 分发</Title>
                          <Badge color="blue" variant="light">
                            16 个可分发 Item · 零重复源
                          </Badge>
                        </Group>
                        <Text c="dimmed">
                          面向 Next.js / React 后台的源码复制分发套件：目录回答「它是什么」（UI / Core / Addons / Templates），根目录
                          <code> registry.json </code>
                          声明依赖图与受控归属边界，单一 CLI 负责安装、同步、校验与回流，同时 100% 兼容存量
                          <code> linggo-ui.lock.json </code>
                          宿主项目。
                        </Text>

                        <SimpleGrid cols={{ base: 1, md: 3 }} spacing="md" pt="xs">
                          <Card withBorder radius="md" p="md">
                            <Group justify="space-between" mb={6}>
                              <Text fw={600}>UI（ui/）</Text>
                              <Badge size="xs" color="teal" variant="light">managed</Badge>
                            </Group>
                            <Text size="xs" c="dimmed">
                              视觉令牌、亮/暗/极简蓝主题、点阵按钮与箭头、全屏点阵扫光（dot-wipe 唯一源）及 6 个通用后台表单控件（ui-controls）。
                            </Text>
                          </Card>
                          <Card withBorder radius="md" p="md">
                            <Group justify="space-between" mb={6}>
                              <Text fw={600}>Core（src/lib + components/linggo）</Text>
                              <Badge size="xs" color="blue" variant="light">managed</Badge>
                            </Group>
                            <Text size="xs" c="dimmed">
                              Agent 多轮工具运行时、流式 NDJSON、高危确认闭环、Token 计费压缩、专属抽屉与设置弹窗。
                            </Text>
                          </Card>
                          <Card withBorder radius="md" p="md">
                            <Group justify="space-between" mb={6}>
                              <Text fw={600}>Addons（addons/）</Text>
                              <Badge size="xs" color="gray" variant="light">8 个可选插件</Badge>
                            </Group>
                            <Text size="xs" c="dimmed">
                              实时直播视口、文档解析、图像裁切、像素对比、切图定位、本地 OCR、BPF 抓包与手游 QA 契约，按需独立安装。
                            </Text>
                          </Card>
                        </SimpleGrid>
                      </Stack>
                    </Card>

                    {/* CLI 速查表 */}
                    <Card withBorder radius="md" p="lg">
                      <Group justify="space-between" mb="sm" wrap="wrap" gap="xs">
                        <Title order={2}>单一 CLI 速查（scripts/linggo.mjs）</Title>
                        <Badge variant="default">双锁共存 · SHA-256 防覆盖</Badge>
                      </Group>
                      <Table.ScrollContainer minWidth={520}>
                        <Table withTableBorder withColumnBorders>
                          <Table.Thead>
                            <Table.Tr>
                              <Table.Th>子命令</Table.Th>
                              <Table.Th>核心作用</Table.Th>
                            </Table.Tr>
                          </Table.Thead>
                          <Table.Tbody>
                            <Table.Tr>
                              <Table.Td><code>list [--json]</code></Table.Td>
                              <Table.Td>查看全部 16 个可分发 Item、类型与拓扑依赖</Table.Td>
                            </Table.Tr>
                            <Table.Tr>
                              <Table.Td><code>add &lt;item...&gt; --target &lt;dir&gt;</code></Table.Td>
                              <Table.Td>拓扑展开依赖并安装至目标项目，自动体检缺失 npm 依赖</Table.Td>
                            </Table.Tr>
                            <Table.Tr>
                              <Table.Td><code>sync --target &lt;dir&gt; [--force]</code></Table.Td>
                              <Table.Td>升级受控文件（跳过 owned），本地修改默认拦停并整目录备份</Table.Td>
                            </Table.Tr>
                            <Table.Tr>
                              <Table.Td><code>diff --target &lt;dir&gt;</code></Table.Td>
                              <Table.Td>只读比对宿主与上游版本差异及目录废弃孤儿文件</Table.Td>
                            </Table.Tr>
                            <Table.Tr>
                              <Table.Td><code>push-back --target &lt;dir&gt; [--apply]</code></Table.Td>
                              <Table.Td>将宿主通用改进按唯一源精确回流至本仓库（默认预览）</Table.Td>
                            </Table.Tr>
                            <Table.Tr>
                              <Table.Td><code>verify --target &lt;dir&gt;</code></Table.Td>
                              <Table.Td>校验锁文件哈希、样式与布局接入、原版抽屉及持久化规范</Table.Td>
                            </Table.Tr>
                          </Table.Tbody>
                        </Table>
                      </Table.ScrollContainer>
                    </Card>

                    {/* 真实「应用中心」三态卡片预览 */}
                    <Stack gap="xs">
                      <Text fw={600}>真实「应用中心」三态卡片规范（ui-base）</Text>
                      <SimpleGrid cols={{ base: 1, md: 3 }} spacing="md">
                        <Card withBorder radius="md" p="lg" style={{ display: 'flex', flexDirection: 'column' }}>
                          <Group justify="space-between" mb={6}>
                            <Title order={2}>已初始化应用</Title>
                            <Badge color="teal" variant="light">运行中</Badge>
                          </Group>
                          <Text c="dimmed" mb="lg" style={{ flex: 1 }}>标准卡片与正向点阵扫光入口。</Text>
                          <Group justify="flex-end">
                            <AdminDotButton direction="right" onClick={() => setActiveSection('ui-base')}>
                              进入管理
                            </AdminDotButton>
                          </Group>
                        </Card>

                        <Card
                          withBorder
                          radius="md"
                          p="lg"
                          className="bbg-hub-card-fresh"
                          style={{ display: 'flex', flexDirection: 'column' }}
                        >
                          <Group justify="space-between" mb={6}>
                            <Title order={2}>待初始化应用</Title>
                            <Badge color="yellow" variant="light">待初始化</Badge>
                          </Group>
                          <Text c="dimmed" mb="lg" style={{ flex: 1 }}>琥珀色顶部实线与虚线高亮卡片。</Text>
                          <Group justify="flex-end">
                            <AdminDotButton
                              direction="right"
                              tone="fresh"
                              onClick={() => setActiveSection('controls')}
                            >
                              开始搭建
                            </AdminDotButton>
                          </Group>
                        </Card>

                        <Card
                          withBorder
                          radius="md"
                          p="lg"
                          style={{ display: 'flex', flexDirection: 'column', opacity: 0.92 }}
                        >
                          <Group justify="space-between" mb={6}>
                            <Title order={2}>已归档应用</Title>
                            <Badge color="gray" variant="light">只读</Badge>
                          </Group>
                          <Text c="dimmed" mb="lg" style={{ flex: 1 }}>只读弱化态卡片与入口按钮。</Text>
                          <Group justify="flex-end">
                            <AdminDotButton
                              direction="right"
                              tone="archived"
                              onClick={() => setActiveSection('buttons')}
                            >
                              进入只读工作台
                            </AdminDotButton>
                          </Group>
                        </Card>
                      </SimpleGrid>
                    </Stack>
                  </Stack>
                )}

                {/* 2. 基础规范（ui-base） */}
                {activeSection === 'ui-base' && (
                  <Stack gap="lg">
                    <Card withBorder radius="md" p="lg">
                      <Group justify="space-between" align="center" wrap="wrap" gap="md">
                        <Stack gap={4}>
                          <Title order={2}>亮 / 暗 / 极简蓝三套主题切换（AdminThemeProvider）</Title>
                          <Text c="dimmed">
                            通过持久化存储键 <code>bbg_admin_theme_v1</code> 统一同步 Mantine 色板与自定义 CSS 令牌，所有受控组件与展厅页面零闪屏切换。
                          </Text>
                        </Stack>
                        <AdminThemeToggle />
                      </Group>
                    </Card>

                    <Card withBorder radius="md" p="lg">
                      <Stack gap="md">
                        <Group justify="space-between" align="center" wrap="wrap" gap="sm">
                          <div>
                            <Title order={2}>中文后台字号阶梯与对比度规范</Title>
                            <Text size="xs" c="dimmed">
                              标题 h2 统一 20px，正文/表单/表格统一 13px~14px，辅助说明兜底 12px。
                            </Text>
                          </div>
                          <Switch
                            label="高对比度开关预览"
                            checked={switchChecked}
                            onChange={(e) => setSwitchChecked(e.currentTarget.checked)}
                          />
                        </Group>

                        <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="md">
                          <Card withBorder radius="sm" p="md">
                            <Text size="xs" c="dimmed" mb={4}>区块标题 · h2</Text>
                            <Title order={2}>20px / 600 字重</Title>
                          </Card>
                          <Card withBorder radius="sm" p="md">
                            <Text size="xs" c="dimmed" mb={4}>正文与表单输入</Text>
                            <Text fw={500}>13.5px~14px · 清晰易读</Text>
                          </Card>
                          <Card withBorder radius="sm" p="md">
                            <Text size="xs" c="dimmed" mb={4}>辅助提示与角标兜底</Text>
                            <Text size="xs">12px · 次要信息与时间戳</Text>
                          </Card>
                        </SimpleGrid>
                      </Stack>
                    </Card>

                    <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
                      <Card withBorder radius="md" p="lg">
                        <Stack gap="sm">
                          <Group justify="space-between" wrap="wrap" gap="xs">
                            <Title order={2}>品牌标识 LingGoMark 对比度</Title>
                            <Badge variant="light" color="blue">tone=&quot;current&quot;</Badge>
                          </Group>
                          <Text c="dimmed">
                            在浅底按钮、反色实心按钮与主题蓝主按钮下自动继承或切换清晰的前景色。
                          </Text>
                          <Group gap="xs" wrap="wrap">
                            <Button variant="default" leftSection={<LingGoMark className="h-4 w-4" />}>
                              默认浅底
                            </Button>
                            <Button
                              color="dark"
                              variant="filled"
                              leftSection={<LingGoMark className="h-4 w-4" tone="current" />}
                            >
                              反色实心
                            </Button>
                            <Button
                              color="blue"
                              variant="filled"
                              leftSection={<LingGoMark className="h-4 w-4" tone="current" />}
                            >
                              主题主按钮
                            </Button>
                          </Group>
                        </Stack>
                      </Card>

                      <Card withBorder radius="md" p="lg">
                        <Stack gap="sm">
                          <Group justify="space-between" wrap="wrap" gap="xs">
                            <Title order={2}>9 点阵 SVG 方向箭头</Title>
                            <Badge variant="light" color="teal">AdminDotArrowIcon</Badge>
                          </Group>
                          <Text c="dimmed">
                            由 9 个点阵圆点组成，支持 left / right 水平镜像与 22ms 错峰波浪前冲（悬停下方按钮可观察波浪动效）。
                          </Text>
                          <Group gap="md" align="center" wrap="wrap">
                            <Box
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 10,
                                padding: '8px 14px',
                                borderRadius: 8,
                                border: '1px solid var(--mantine-color-default-border)',
                              }}
                            >
                              <AdminDotArrowIcon direction="left" />
                              <Text size="sm">direction=&quot;left&quot;</Text>
                            </Box>
                            <Box
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 10,
                                padding: '8px 14px',
                                borderRadius: 8,
                                border: '1px solid var(--mantine-color-default-border)',
                              }}
                            >
                              <Text size="sm">direction=&quot;right&quot;</Text>
                              <AdminDotArrowIcon direction="right" />
                            </Box>
                          </Group>
                        </Stack>
                      </Card>
                    </SimpleGrid>
                  </Stack>
                )}

                {/* 3. 按钮与交互（ui-base） */}
                {activeSection === 'buttons' && (
                  <Stack gap="lg">
                    <Card withBorder radius="md" p="lg">
                      <Stack gap="md">
                        <Group justify="space-between" wrap="wrap" gap="sm">
                          <div>
                            <Title order={2}>AdminDotButton 全状态矩阵</Title>
                            <Text c="dimmed">
                              框架无关点阵方向语义按钮：支持 direction（left / right / none）、tone（default / fresh / archived）、size（sm / md）、disabled 与 loading。
                            </Text>
                          </div>
                          <Switch
                            label={dotBtnLoading ? '演示加载态（loading=true）' : '切换加载态演示'}
                            checked={dotBtnLoading}
                            onChange={(e) => setDotBtnLoading(e.currentTarget.checked)}
                          />
                        </Group>

                        <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
                          <Card withBorder radius="sm" p="md">
                            <Text fw={600} mb="sm">方向矩阵（direction）</Text>
                            <Group gap="sm" wrap="wrap">
                              <AdminDotButton direction="left" loading={dotBtnLoading}>
                                返回列表
                              </AdminDotButton>
                              <AdminDotButton direction="right" loading={dotBtnLoading}>
                                进入管理
                              </AdminDotButton>
                              <AdminDotButton direction="none" loading={dotBtnLoading}>
                                无箭头操作
                              </AdminDotButton>
                            </Group>
                          </Card>

                          <Card withBorder radius="sm" p="md">
                            <Text fw={600} mb="sm">语义色调（tone）</Text>
                            <Group gap="sm" wrap="wrap">
                              <AdminDotButton direction="right" tone="default" loading={dotBtnLoading}>
                                default
                              </AdminDotButton>
                              <AdminDotButton direction="right" tone="fresh" loading={dotBtnLoading}>
                                fresh 待初始化
                              </AdminDotButton>
                              <AdminDotButton direction="right" tone="archived" loading={dotBtnLoading}>
                                archived 只读
                              </AdminDotButton>
                            </Group>
                          </Card>

                          <Card withBorder radius="sm" p="md">
                            <Text fw={600} mb="sm">尺寸对比（size）</Text>
                            <Group gap="sm" align="center" wrap="wrap">
                              <AdminDotButton direction="right" size="sm">
                                size=&quot;sm&quot; (32px)
                              </AdminDotButton>
                              <AdminDotButton direction="right" size="md">
                                size=&quot;md&quot; (36px)
                              </AdminDotButton>
                            </Group>
                          </Card>

                          <Card withBorder radius="sm" p="md">
                            <Text fw={600} mb="sm">禁用与加载态（disabled / loading）</Text>
                            <Group gap="sm" align="center" wrap="wrap">
                              <AdminDotButton direction="right" disabled>
                                disabled 禁用
                              </AdminDotButton>
                              <AdminDotButton direction="right" loading>
                                loading 锁定
                              </AdminDotButton>
                            </Group>
                          </Card>
                        </SimpleGrid>
                      </Stack>
                    </Card>

                    <Card withBorder radius="md" p="lg">
                      <Group justify="space-between" mb="sm" wrap="wrap" gap="xs">
                        <Title order={2}>Mantine v9 统一交互手感对照</Title>
                        <Badge variant="default">统一缓动曲线</Badge>
                      </Group>
                      <Stack gap="sm">
                        <SegmentedControl
                          fullWidth
                          value={motionMode}
                          onChange={setMotionMode}
                          data={[
                            { label: '标准模式', value: 'standard' },
                            { label: '高频操作', value: 'dense' },
                            { label: '只读预览', value: 'readonly' },
                          ]}
                        />
                        <Group gap="xs" wrap="wrap">
                          <Select
                            placeholder="下拉菜单"
                            style={{ flex: 1, minWidth: 160 }}
                            data={['亮色极简黑白', '暗色极简黑白', '亮色极简蓝', '暗色极简蓝']}
                          />
                          <Menu shadow="md" width={180}>
                            <Menu.Target>
                              <Button variant="default">展开菜单</Button>
                            </Menu.Target>
                            <Menu.Dropdown>
                              <Menu.Item>同步受控壳层</Menu.Item>
                              <Menu.Item>校验锁文件哈希</Menu.Item>
                            </Menu.Dropdown>
                          </Menu>
                          <Tooltip label="统一缓动与弹层阴影">
                            <Button variant="light" onClick={() => setModalOpen(true)}>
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
                      </Stack>
                      <Modal
                        opened={modalOpen}
                        onClose={() => setModalOpen(false)}
                        title="统一弹窗过渡预览"
                        centered
                      >
                        <Text c="dimmed" mb="md">
                          该弹窗与原后台共用同一套过渡曲线与阴影层级。
                        </Text>
                        <Group justify="flex-end">
                          <Button variant="default" onClick={() => setModalOpen(false)}>
                            关闭
                          </Button>
                        </Group>
                      </Modal>
                    </Card>
                  </Stack>
                )}

                {/* 4. 表单控件（ui-controls） */}
                {activeSection === 'controls' && <AdminControlsPlayground />}

                {/* 5. 动效（dot-wipe / ui-base / core） */}
                {activeSection === 'effects' && (
                  <Stack gap="lg">
                    <Card withBorder radius="md" p="lg">
                      <Group justify="space-between" wrap="wrap" gap="sm">
                        <div>
                          <Title order={2}>全屏六边形点阵扫屏（Dot Wipe）</Title>
                          <Text c="dimmed">
                            唯一源 <code>ui/effects/LingGoDotWipeOverlay.tsx</code>，触发后呈现六边形呼吸点阵扫光。
                          </Text>
                        </div>
                        <Button color="blue" onClick={() => triggerDotWipe()}>
                          一键触发全屏扫光
                        </Button>
                      </Group>
                    </Card>

                    <Card withBorder radius="md" p="lg">
                      <Group justify="space-between" mb="md" wrap="wrap" gap="sm">
                        <div>
                          <Title order={2}>DOM 驱动动态骨架屏（1:1 对应真实结构）</Title>
                          <Text c="dimmed">
                            打开开关后，过渡壳层会自动测量下方真实 DOM 的坐标与圆角，生成完全贴合的点阵骨架屏。
                          </Text>
                        </div>
                        <Switch
                          label={skeletonLoading ? '正在展示动态骨架屏' : '切换为动态骨架屏'}
                          checked={skeletonLoading}
                          onChange={(e) => setSkeletonLoading(e.currentTarget.checked)}
                        />
                      </Group>

                      <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="md" mb="md">
                        <Card withBorder radius="md" p="md">
                          <Text size="xs" c="dimmed">
                            统一分发版本
                          </Text>
                          <Text fw={700} style={{ fontSize: 22 }}>
                            v1.5.0
                          </Text>
                        </Card>
                        <Card withBorder radius="md" p="md">
                          <Text size="xs" c="dimmed">
                            可选工具插件数
                          </Text>
                          <Text fw={700} style={{ fontSize: 22 }}>
                            8 个
                          </Text>
                        </Card>
                        <Card withBorder radius="md" p="md">
                          <Text size="xs" c="dimmed">
                            持久化引擎
                          </Text>
                          <Text fw={700} style={{ fontSize: 22 }}>
                            SQLite
                          </Text>
                        </Card>
                      </SimpleGrid>

                      <Table.ScrollContainer minWidth={460}>
                        <Table withTableBorder withColumnBorders>
                          <Table.Thead>
                            <Table.Tr>
                              <Table.Th>模块</Table.Th>
                              <Table.Th>定位</Table.Th>
                              <Table.Th>状态</Table.Th>
                            </Table.Tr>
                          </Table.Thead>
                          <Table.Tbody>
                            <Table.Tr>
                              <Table.Td>ui-base</Table.Td>
                              <Table.Td>主题、样式、亮暗滑块、点阵加载与方向按钮</Table.Td>
                              <Table.Td>
                                <Badge color="teal" variant="light">
                                  已接入 1:1 校验
                                </Badge>
                              </Table.Td>
                            </Table.Tr>
                            <Table.Tr>
                              <Table.Td>dot-wipe / effects</Table.Td>
                              <Table.Td>全屏扫光、DOM 动态骨架屏、围边流光</Table.Td>
                              <Table.Td>
                                <Badge color="teal" variant="light">
                                  唯一源就绪
                                </Badge>
                              </Table.Td>
                            </Table.Tr>
                          </Table.Tbody>
                        </Table>
                      </Table.ScrollContainer>
                    </Card>

                    <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
                      <Card withBorder radius="md" p="lg" style={{ position: 'relative', overflow: 'hidden' }}>
                        <LingGoDotPerimeterOverlay active={perimeterActive} />
                        <Group justify="space-between" mb="sm" wrap="wrap" gap="xs">
                          <Title order={2}>点阵围边流光</Title>
                          <Switch
                            label={perimeterActive ? '运行中' : '已暂停'}
                            checked={perimeterActive}
                            onChange={(e) => setPerimeterActive(e.currentTarget.checked)}
                          />
                        </Group>
                        <Text c="dimmed">
                          用于 AI 执行态、实时同步卡片或运行中画布的边缘呼吸点阵光效。
                        </Text>
                      </Card>

                      <Card withBorder radius="md" p="lg">
                        <Title order={2} mb="sm">
                          内联点阵加载与悬浮同步胶囊
                        </Title>
                        <Stack gap="md">
                          <DotMatrixInlineLoader label="内联局部加载态演示…" />
                          <Box style={{ position: 'relative', height: 52 }}>
                            <FloatingDotSyncPill label="正在同步下游状态…" />
                          </Box>
                        </Stack>
                      </Card>
                    </SimpleGrid>
                  </Stack>
                )}

                {/* 6. AI 助手（Core） */}
                {activeSection === 'core' && (
                  <Stack gap="lg">
                    <Card withBorder radius="md" p="lg">
                      <Group justify="space-between" mb="sm" wrap="wrap" gap="sm">
                        <Group gap="xs">
                          <Database size={18} />
                          <Title order={2}>SQLite 真实持久化与原版 LingGoDrawer</Title>
                        </Group>
                        <Group gap="xs" wrap="wrap">
                          <Button
                            variant="default"
                            leftSection={<RefreshCw size={14} />}
                            onClick={() => void loadStatus()}
                          >
                            刷新状态
                          </Button>
                          <Button
                            variant="light"
                            color="blue"
                            loading={savingNote}
                            onClick={() => void handleAddSampleNote()}
                          >
                            写入一条测试备忘
                          </Button>
                          <Button
                            color="blue"
                            leftSection={<LingGoMark className="h-4 w-4" tone="current" />}
                            onClick={handleOpenDrawer}
                          >
                            打开抽屉对话
                          </Button>
                        </Group>
                      </Group>

                      <Text c="dimmed" mb="md">
                        存储引擎：{status?.storage ?? '加载中…'} · 当前已落库会话数：
                        {status?.conversationCount ?? 0} · 备忘数：{status?.notes.length ?? 0}（刷新页面数据不丢失；高危清空工具走 SQLite 原子认领防并发重复执行）。
                      </Text>

                      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
                        <Card withBorder radius="md" p="md">
                          <Text fw={600} mb="xs">
                            已注册 Agent 工具（{status?.tools.length ?? 0} 个）
                          </Text>
                          <Stack gap="xs">
                            {(status?.tools ?? []).map((t) => (
                              <Group key={t.name} justify="space-between" wrap="nowrap" align="flex-start">
                                <div style={{ minWidth: 0 }}>
                                  <Text fw={500}>{t.title}</Text>
                                  <Text size="xs" c="dimmed">
                                    {t.name} — {t.description}
                                  </Text>
                                </div>
                                <Badge
                                  color={
                                    t.risk === 'destructive'
                                      ? 'red'
                                      : t.risk === 'write'
                                        ? 'orange'
                                        : 'gray'
                                  }
                                  variant="light"
                                  style={{ flexShrink: 0 }}
                                >
                                  {t.risk}
                                </Badge>
                              </Group>
                            ))}
                          </Stack>
                        </Card>

                        <Card withBorder radius="md" p="md">
                          <Text fw={600} mb="xs">
                            SQLite 展厅备忘（最近 20 条）
                          </Text>
                          {(status?.notes ?? []).length === 0 ? (
                            <Text size="xs" c="dimmed">
                              暂无备忘。点击上方按钮写入，或在右下角灵构助手中让 AI 调用 showcase_save_note 写入。
                            </Text>
                          ) : (
                            <Stack gap="xs">
                              {(status?.notes ?? []).map((n) => (
                                <Card key={n.id} withBorder radius="sm" p="xs">
                                  <Group justify="space-between">
                                    <Text fw={500}>{n.title}</Text>
                                    <Text size="xs" c="dimmed">
                                      #{n.id}
                                    </Text>
                                  </Group>
                                  <Text size="xs" c="dimmed">
                                    {n.content}
                                  </Text>
                                </Card>
                              ))}
                            </Stack>
                          )}
                        </Card>
                      </SimpleGrid>
                    </Card>
                  </Stack>
                )}

                {/* 7. 工具插件（Addons） */}
                {activeSection === 'addons' && <AddonsWorkbench />}
              </LingGoDotTransitionShell>
            </Stack>
          </Box>
        </Box>
      </Container>

      {/* 原版 LingGoDrawer 挂载 */}
      <LingGoDrawer
        apiBasePath="/api/linggo"
        scopeId={1}
        scopeName="LingGo 展示站"
        brandTitle="LingGo 灵构"
        wakeLabel="问灵构"
        headerSubtitle="SQLite 持久化 · 全插件演练"
        lastPath={`/#${activeSection}`}
        openEventName={OPEN_LINGGO_EVENT}
        pageContext={{
          showcaseTab: activeSection,
          noteCount: status?.notes.length ?? 0,
          skeletonLoading,
        }}
        onDoneSideEffect={() => {
          void loadStatus();
        }}
      />
    </Box>
  );
}
