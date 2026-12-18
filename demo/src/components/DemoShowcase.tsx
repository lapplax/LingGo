'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Badge,
  Box,
  Button,
  Card,
  Container,
  Group,
  SimpleGrid,
  Stack,
  Switch,
  Table,
  Tabs,
  Text,
  Title,
} from '@mantine/core';
import {
  Bot,
  Database,
  Palette,
  RefreshCw,
  Sliders,
  Sparkles,
  Wrench,
} from 'lucide-react';
import AdminThemeToggle from '@/components/admin/AdminThemeToggle';
import AdminControlsPlayground from '@/components/AdminControlsPlayground';
import AddonsWorkbench from '@/components/AddonsWorkbench';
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

const OPEN_LINGGO_EVENT = 'linggo-showcase:open';

export default function DemoShowcase() {
  const [activeTab, setActiveTab] = useState<string>('ui-shell');
  const [skeletonLoading, setSkeletonLoading] = useState(false);
  const [perimeterActive, setPerimeterActive] = useState(true);
  const [switchChecked, setSwitchChecked] = useState(true);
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

  return (
    <Box style={{ minHeight: '100vh', paddingBottom: 80 }}>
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
                    v1.4.3
                  </Badge>
                </Group>
                <Text size="xs" c="dimmed">
                  受控 UI 壳层 · 视觉动效 · 后台控件库 · 原版 AI 抽屉与 SQLite 持久化
                </Text>
              </div>
            </Group>

            <Group gap="sm">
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
        <Tabs
          value={activeTab}
          onChange={(v) => {
            if (v) setActiveTab(v);
          }}
        >
          <Tabs.List mb="lg">
            <Tabs.Tab value="ui-shell" leftSection={<Palette size={15} />}>
              视觉与受控壳层
            </Tabs.Tab>
            <Tabs.Tab value="effects" leftSection={<Sparkles size={15} />}>
              动效实验室
            </Tabs.Tab>
            <Tabs.Tab value="agent" leftSection={<Bot size={15} />}>
              AI 抽屉与 SQLite 落库
            </Tabs.Tab>
            <Tabs.Tab value="controls" leftSection={<Sliders size={15} />}>
              后台控件游乐场
            </Tabs.Tab>
            <Tabs.Tab value="addons" leftSection={<Wrench size={15} />}>
              插件实操台（9 合 1）
            </Tabs.Tab>
          </Tabs.List>

          {/* 1. 视觉与受控壳层 */}
          <Tabs.Panel value="ui-shell">
            <Stack gap="lg">
              <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
                <Card withBorder radius="md" p="lg">
                  <Group justify="space-between" mb="xs">
                    <Title order={2}>应用中心：已初始化应用</Title>
                    <Badge color="teal" variant="light">
                      运行中
                    </Badge>
                  </Group>
                  <Text c="dimmed" mb="md">
                    标准应用卡片样式，入口按钮采用受控类名 bbg-hub-enter-btn，点击顶栏开关可实时切换亮/暗与黑白/极简蓝主题。
                  </Text>
                  <Group justify="space-between" align="center">
                    <Switch
                      label="暗黑模式对比度开关验证"
                      checked={switchChecked}
                      onChange={(e) => setSwitchChecked(e.currentTarget.checked)}
                    />
                    <Button variant="light" className="bbg-hub-enter-btn">
                      进入工作台
                    </Button>
                  </Group>
                </Card>

                <Card withBorder radius="md" p="lg" className="bbg-hub-card-fresh">
                  <Group justify="space-between" mb="xs">
                    <Title order={2}>应用中心：待初始化应用</Title>
                    <Badge color="yellow" variant="light">
                      待初始化
                    </Badge>
                  </Group>
                  <Text c="dimmed" mb="md">
                    最新沉淀的待初始化卡片高亮样式（bbg-hub-card-fresh），琥珀色顶部实线+虚线边框与专属入口按钮，自动适配亮/暗/蓝三套主题。
                  </Text>
                  <Group justify="flex-end">
                    <Button variant="light" className="bbg-hub-enter-btn-fresh">
                      立即初始化
                    </Button>
                  </Group>
                </Card>
              </SimpleGrid>

              <Card withBorder radius="md" p="lg">
                <Title order={2} mb="sm">
                  中文后台字号阶梯与图标对比度
                </Title>
                <SimpleGrid cols={{ base: 1, md: 2 }} spacing="lg">
                  <Stack gap="xs">
                    <Text fw={600}>AdminThemeProvider 统一字号阶梯</Text>
                    <Text>正文 / 表格 / 表单 / 按钮统一保持 13px~14px，不再满屏压成 10px/11px。</Text>
                    <Text size="xs" c="dimmed">
                      辅助说明与次级标签兜底 12px，保证高密度后台同样清晰耐看。
                    </Text>
                  </Stack>

                  <Stack gap="xs">
                    <Text fw={600}>LingGoMark 图标反色对比度</Text>
                    <Group gap="sm">
                      <Button variant="default" leftSection={<LingGoMark className="h-4 w-4" />}>
                        默认浅底按钮
                      </Button>
                      <Button color="dark" variant="filled" leftSection={<LingGoMark className="h-4 w-4" tone="current" />}>
                        反色实心按钮（tone=current）
                      </Button>
                      <Button color="blue" variant="filled" leftSection={<LingGoMark className="h-4 w-4" tone="current" />}>
                        主题主按钮
                      </Button>
                    </Group>
                  </Stack>
                </SimpleGrid>
              </Card>
            </Stack>
          </Tabs.Panel>

          {/* 2. 动效实验室 */}
          <Tabs.Panel value="effects">
            <Stack gap="lg">
              <Card withBorder radius="md" p="lg">
                <Group justify="space-between" wrap="wrap" gap="sm">
                  <div>
                    <Title order={2}>全屏六边形点阵扫屏（Dot Wipe）</Title>
                    <Text c="dimmed">
                      框架无关全屏路由/模式切换动效，触发后呈现六边形呼吸点阵扫光。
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

                <LingGoDotTransitionShell transitionKey={skeletonLoading ? "skeleton-on" : "skeleton-off"} durationMs={1800} syncLabel="正在同步展厅实时数据…" showSyncPill={skeletonLoading}>
                  <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="md" mb="md">
                    <Card withBorder radius="md" p="md">
                      <Text size="xs" c="dimmed">
                        受控 UI 版本
                      </Text>
                      <Text fw={700} style={{ fontSize: 22 }}>
                        v1.4.3
                      </Text>
                    </Card>
                    <Card withBorder radius="md" p="md">
                      <Text size="xs" c="dimmed">
                        可选插件总数
                      </Text>
                      <Text fw={700} style={{ fontSize: 22 }}>
                        9 个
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
                        <Table.Td>ui-shell</Table.Td>
                        <Table.Td>主题、样式、亮暗滑块、点阵加载</Table.Td>
                        <Table.Td>
                          <Badge color="teal" variant="light">
                            已接入 1:1 校验
                          </Badge>
                        </Table.Td>
                      </Table.Tr>
                      <Table.Tr>
                        <Table.Td>effects</Table.Td>
                        <Table.Td>全屏扫光、DOM 动态骨架屏、围边流光</Table.Td>
                        <Table.Td>
                          <Badge color="teal" variant="light">
                            已就绪
                          </Badge>
                        </Table.Td>
                      </Table.Tr>
                    </Table.Tbody>
                  </Table>
                </LingGoDotTransitionShell>
              </Card>

              <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
                <Card withBorder radius="md" p="lg" style={{ position: 'relative', overflow: 'hidden' }}>
                  <LingGoDotPerimeterOverlay active={perimeterActive} />
                  <Group justify="space-between" mb="sm">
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
          </Tabs.Panel>

          {/* 3. AI 抽屉与 SQLite 落库 */}
          <Tabs.Panel value="agent">
            <Stack gap="lg">
              <Card withBorder radius="md" p="lg">
                <Group justify="space-between" mb="sm" wrap="wrap" gap="sm">
                  <Group gap="xs">
                    <Database size={18} />
                    <Title order={2}>SQLite 真实持久化与原版 Agent 工具清单</Title>
                  </Group>
                  <Group gap="xs">
                    <Button
                      variant="default"
                      leftSection={<RefreshCw size={14} />}
                      onClick={() => void loadStatus()}
                    >
                      刷新状态
                    </Button>
                    <Button
                      color="blue"
                      loading={savingNote}
                      onClick={() => void handleAddSampleNote()}
                    >
                      写入一条测试备忘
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
                          <div>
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
          </Tabs.Panel>

          {/* 4. D2：后台表单控件游乐场 */}
          <Tabs.Panel value="controls">
            <AdminControlsPlayground />
          </Tabs.Panel>

          {/* 5. D3：在线插件实操台与本机样例卡 */}
          <Tabs.Panel value="addons">
            <AddonsWorkbench />
          </Tabs.Panel>
        </Tabs>
      </Container>

      {/* 原版 LingGoDrawer 挂载 */}
      <LingGoDrawer
        apiBasePath="/api/linggo"
        scopeId={1}
        scopeName="LingGo 展示站"
        brandTitle="LingGo 灵构"
        wakeLabel="问灵构"
        headerSubtitle="SQLite 持久化 · 全插件演练"
        lastPath={`/#${activeTab}`}
        openEventName={OPEN_LINGGO_EVENT}
        pageContext={{
          showcaseTab: activeTab,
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
