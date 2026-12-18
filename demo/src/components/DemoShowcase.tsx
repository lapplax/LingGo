'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Badge,
  Box,
  Button,
  Card,
  Container,
  Accordion,
  Group,
  Menu,
  Modal,
  SegmentedControl,
  Select,
  SimpleGrid,
  Tooltip,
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
import AdminDotButton from '@/components/admin/AdminDotButton';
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
  const [bootKey, setBootKey] = useState<number>(0);
  const [activeTab, setActiveTab] = useState<string>('ui-shell');
  const [skeletonLoading, setSkeletonLoading] = useState(false);
  const [perimeterActive, setPerimeterActive] = useState(true);
  const [switchChecked, setSwitchChecked] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [motionMode, setMotionMode] = useState('standard');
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
                    v1.4.5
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

          <LingGoDotTransitionShell
            transitionKey={`${bootKey}:${activeTab}:${skeletonLoading ? "on" : "off"}`}
            durationMs={900}
            syncLabel="正在同步展厅内容…"
            showSyncPill
          >
          {/* 1. 视觉与受控壳层 */}
          <Tabs.Panel value="ui-shell">
            <Stack gap="md">
              <SimpleGrid cols={{ base: 1, md: 3 }} spacing="md">
                <Card withBorder radius="md" p="lg" style={{ display: 'flex', flexDirection: 'column' }}>
                  <Group justify="space-between" mb={6}>
                    <Title order={2}>已初始化应用</Title>
                    <Badge color="teal" variant="light">运行中</Badge>
                  </Group>
                  <Text c="dimmed" mb="lg" style={{ flex: 1 }}>标准卡片与正向点阵扫光入口。</Text>
                  <Group justify="flex-end">
                    <AdminDotButton direction="right">进入管理</AdminDotButton>
                  </Group>
                </Card>

                <Card withBorder radius="md" p="lg" className="bbg-hub-card-fresh" style={{ display: 'flex', flexDirection: 'column' }}>
                  <Group justify="space-between" mb={6}>
                    <Title order={2}>待初始化应用</Title>
                    <Badge color="yellow" variant="light">待初始化</Badge>
                  </Group>
                  <Text c="dimmed" mb="lg" style={{ flex: 1 }}>琥珀色顶部实线与虚线高亮卡片。</Text>
                  <Group justify="flex-end">
                    <AdminDotButton direction="right" tone="fresh">开始搭建</AdminDotButton>
                  </Group>
                </Card>

                <Card withBorder radius="md" p="lg" style={{ display: 'flex', flexDirection: 'column', opacity: 0.92 }}>
                  <Group justify="space-between" mb={6}>
                    <Title order={2}>已归档应用</Title>
                    <Badge color="gray" variant="light">只读</Badge>
                  </Group>
                  <Text c="dimmed" mb="lg" style={{ flex: 1 }}>只读弱化态卡片与入口按钮。</Text>
                  <Group justify="flex-end">
                    <AdminDotButton direction="right" tone="archived">进入只读工作台</AdminDotButton>
                  </Group>
                </Card>
              </SimpleGrid>

              <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
                <Card withBorder radius="md" p="lg">
                  <Group justify="space-between" mb={6}>
                    <Title order={2}>点阵方向按钮</Title>
                    <Badge color="blue" variant="light">框架无关</Badge>
                  </Group>
                  <Text c="dimmed" mb="md">左右两种扫光方向与 9 点阵 SVG 箭头（悬停与按压可对比效果）。</Text>
                  <Group gap="sm" align="center" wrap="wrap">
                    <AdminDotButton direction="left">返回</AdminDotButton>
                    <AdminDotButton direction="right">前进</AdminDotButton>
                    <AdminDotButton direction="right" size="sm">紧凑尺寸</AdminDotButton>
                  </Group>
                </Card>

                <Card withBorder radius="md" p="lg">
                  <Group justify="space-between" mb={6}>
                    <Title order={2}>Mantine 统一交互手感</Title>
                    <Badge variant="default">统一缓动</Badge>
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
                      <Select placeholder="下拉菜单" style={{ flex: 1, minWidth: 140 }} data={['亮色极简黑白', '暗色极简黑白', '亮色极简蓝', '暗色极简蓝']} />
                      <Menu shadow="md" width={160}>
                        <Menu.Target><Button variant="default">展开菜单</Button></Menu.Target>
                        <Menu.Dropdown>
                          <Menu.Item>同步受控壳层</Menu.Item>
                          <Menu.Item>校验锁文件哈希</Menu.Item>
                        </Menu.Dropdown>
                      </Menu>
                      <Tooltip label="统一缓动与弹层阴影">
                        <Button variant="light" onClick={() => setModalOpen(true)}>弹窗预览</Button>
                      </Tooltip>
                    </Group>
                    <Accordion variant="separated">
                      <Accordion.Item value="item-1">
                        <Accordion.Control>手风琴展开过渡</Accordion.Control>
                        <Accordion.Panel>统一使用受控主题的缓动曲线，自动适配亮 / 暗 / 蓝三套主题。</Accordion.Panel>
                      </Accordion.Item>
                    </Accordion>
                  </Stack>
                  <Modal opened={modalOpen} onClose={() => setModalOpen(false)} title="统一弹窗过渡预览" centered>
                    <Text c="dimmed" mb="md">该弹窗与原后台共用同一套过渡曲线与阴影层级。</Text>
                    <Group justify="flex-end"><Button variant="default" onClick={() => setModalOpen(false)}>关闭</Button></Group>
                  </Modal>
                </Card>
              </SimpleGrid>

              <Card withBorder radius="md" p="lg">
                <Group justify="space-between" align="center" wrap="wrap" gap="md">
                  <Stack gap={4}>
                    <Group gap="md" align="center" wrap="wrap">
                      <Text fw={600}>中文后台字号阶梯与对比度</Text>
                      <Switch label="对比度开关" checked={switchChecked} onChange={(e) => setSwitchChecked(e.currentTarget.checked)} />
                    </Group>
                    <Text size="xs" c="dimmed">正文与表单统一 13px~14px，辅助说明兜底 12px。</Text>
                  </Stack>
                  <Group gap="xs" wrap="wrap">
                    <Button variant="default" leftSection={<LingGoMark className="h-4 w-4" />}>默认浅底</Button>
                    <Button color="dark" variant="filled" leftSection={<LingGoMark className="h-4 w-4" tone="current" />}>反色实心</Button>
                    <Button color="blue" variant="filled" leftSection={<LingGoMark className="h-4 w-4" tone="current" />}>主题主按钮</Button>
                  </Group>
                </Group>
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

                  <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="md" mb="md">
                    <Card withBorder radius="md" p="md">
                      <Text size="xs" c="dimmed">
                        受控 UI 版本
                      </Text>
                      <Text fw={700} style={{ fontSize: 22 }}>
                        v1.4.5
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
          </LingGoDotTransitionShell>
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
