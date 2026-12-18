'use client';

import { useState } from 'react';
import {
  Badge,
  Button,
  Card,
  Code,
  FileInput,
  Group,
  Image,
  SimpleGrid,
  Stack,
  Text,
  Title,
} from '@mantine/core';
import {
  Crosshair,
  FileText,
  Image as ImageIcon,
  Network,
  Play,
  ScanSearch,
  ShieldCheck,
  Tv,
  Upload,
} from 'lucide-react';
import LiveViewportCard, { type LiveViewportPoint } from '@/components/LiveViewportCard';

interface AddonRunResult {
  ok: boolean;
  action: string;
  summary?: string;
  outputText?: string;
  inspectImageUrl?: string | null;
  message?: string;
  samples?: {
    designUrl: string;
    diffUrl: string;
    ctaSliceUrl: string;
    badgeSliceUrl: string;
  };
}

export default function AddonsWorkbench() {
  const [pickedCoord, setPickedCoord] = useState<LiveViewportPoint | null>(null);
  const [runningAction, setRunningAction] = useState<string | null>(null);
  const [addonResult, setAddonResult] = useState<AddonRunResult | null>(null);

  const [parseFile, setParseFile] = useState<File | null>(null);
  const [parsing, setParsing] = useState(false);
  const [parsedOutput, setParsedOutput] = useState<string>('');

  const runVisionAddon = async (action: string) => {
    setRunningAction(action);
    try {
      const res = await fetch('/api/demo/addon-run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const data = (await res.json()) as AddonRunResult;
      setAddonResult(data);
    } catch (err) {
      setAddonResult({
        ok: false,
        action,
        message: err instanceof Error ? err.message : '请求失败',
      });
    } finally {
      setRunningAction(null);
    }
  };

  const handleParseFile = async () => {
    if (!parseFile) return;
    setParsing(true);
    setParsedOutput('');
    try {
      const form = new FormData();
      form.append('file', parseFile);
      const res = await fetch('/api/linggo/parse-file', {
        method: 'POST',
        body: form,
      });
      const data = (await res.json()) as Record<string, unknown>;
      setParsedOutput(JSON.stringify(data, null, 2));
    } catch (err) {
      setParsedOutput(err instanceof Error ? err.message : '解析失败');
    } finally {
      setParsing(false);
    }
  };

  return (
    <Stack gap="lg">
      {/* 1. 实时直播视口插件 */}
      <LiveViewportCard
        title="实时直播视口插件（live-viewport）"
        streamUrl="/api/demo/live-stream"
        snapshotUrl="/api/demo/live-snapshot"
        logicalWidth={1920}
        logicalHeight={1080}
        storageKey="linggo_demo_live_viewport_v1"
        pickedCoord={pickedCoord}
        onPickCoord={(pt) => setPickedCoord(pt)}
        captionLeft="支持 SegmentedControl 切换实时/静态、防闪烁底图与 Lightbox 放大"
        captionRight={
          pickedCoord ? `已拾取逻辑坐标：(${pickedCoord.x}, ${pickedCoord.y})` : '点击画面任意位置拾取坐标'
        }
      />

      {/* 2. 在线真跑的后端插件：图像与文档 */}
      <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="md">
        <Card withBorder radius="md" p="lg">
          <Group justify="space-between" mb="xs">
            <Group gap="xs">
              <ImageIcon size={18} />
              <Title order={2}>视觉插件实操台（sharp + pixelmatch）</Title>
            </Group>
            <Badge color="teal" variant="light">
              服务端真跑
            </Badge>
          </Group>
          <Text c="dimmed" mb="md">
            一键生成标准测试样图，现场运行看图尺寸读取、精准裁图、逐像素对比与切图 1px 定位。
          </Text>
          <Group gap="xs" wrap="wrap" mb="md">
            <Button
              size="sm"
              variant="default"
              loading={runningAction === 'image_inspect'}
              leftSection={<ScanSearch size={14} />}
              onClick={() => void runVisionAddon('image_inspect')}
            >
              image_inspect
            </Button>
            <Button
              size="sm"
              variant="default"
              loading={runningAction === 'image_crop'}
              leftSection={<ImageIcon size={14} />}
              onClick={() => void runVisionAddon('image_crop')}
            >
              image_crop
            </Button>
            <Button
              size="sm"
              variant="default"
              loading={runningAction === 'image_pixel_diff'}
              leftSection={<Play size={14} />}
              onClick={() => void runVisionAddon('image_pixel_diff')}
            >
              image_pixel_diff
            </Button>
            <Button
              size="sm"
              color="blue"
              loading={runningAction === 'image_match_slices'}
              leftSection={<Crosshair size={14} />}
              onClick={() => void runVisionAddon('image_match_slices')}
            >
              image_match_slices
            </Button>
          </Group>

          {addonResult && (
            <Stack gap="xs">
              <Group justify="space-between">
                <Text fw={600}>
                  {addonResult.action} · {addonResult.ok ? '执行成功' : '执行失败'}
                </Text>
                {addonResult.summary && (
                  <Badge variant="light" color={addonResult.ok ? 'teal' : 'red'}>
                    {addonResult.summary}
                  </Badge>
                )}
              </Group>
              {addonResult.inspectImageUrl && (
                <Image
                  src={addonResult.inspectImageUrl}
                  alt={addonResult.action}
                  radius="sm"
                  mah={220}
                  fit="contain"
                  style={{ border: '1px solid var(--mantine-color-default-border)', background: '#111' }}
                />
              )}
              <Code block style={{ fontSize: 12, maxHeight: 220, overflow: 'auto' }}>
                {addonResult.outputText || addonResult.message || '(empty)'}
              </Code>
            </Stack>
          )}
        </Card>

        <Card withBorder radius="md" p="lg">
          <Group justify="space-between" mb="xs">
            <Group gap="xs">
              <FileText size={18} />
              <Title order={2}>文档解析插件（doc-parser）</Title>
            </Group>
            <Badge color="teal" variant="light">
              POST /api/linggo/parse-file
            </Badge>
          </Group>
          <Text c="dimmed" mb="md">
            默认零额外依赖支持 .txt / .md / .csv / .json 文本提取；按需安装 exceljs / mammoth / unpdf 后可扩展 .xlsx / .docx / .pdf。
          </Text>
          <Stack gap="sm">
            <FileInput
              label="选择待解析文件"
              placeholder="点击选择 .txt / .md / .csv / .json"
              leftSection={<Upload size={14} />}
              value={parseFile}
              onChange={setParseFile}
              accept=".txt,.md,.csv,.json"
            />
            <Group justify="flex-end">
              <Button
                color="blue"
                disabled={!parseFile}
                loading={parsing}
                onClick={() => void handleParseFile()}
              >
                调用接口解析文本
              </Button>
            </Group>
            {parsedOutput && (
              <Code block style={{ fontSize: 12, maxHeight: 220, overflow: 'auto' }}>
                {parsedOutput}
              </Code>
            )}
          </Stack>
        </Card>
      </SimpleGrid>

      {/* 3. 依赖本机硬件/权限/游戏环境的 3 个插件样例卡 */}
      <SimpleGrid cols={{ base: 1, md: 3 }} spacing="md">
        <Card withBorder radius="md" p="lg">
          <Group justify="space-between" mb="xs">
            <Group gap="xs">
              <Tv size={16} />
              <Title order={2} style={{ fontSize: 16 }}>
                vision-hybrid
              </Title>
            </Group>
            <Badge variant="light" color="gray">
              macOS 本地
            </Badge>
          </Group>
          <Text size="xs" c="dimmed" mb="sm">
            Apple Vision 本地简繁英 OCR（纯 CPU、热态约 300ms）+ 红点连通域 / RGB 占比 / 1px 模板混合定位。
          </Text>
          <Code block style={{ fontSize: 11 }}>
{`{
  "text": "开始战斗",
  "lang": "zh-Hans",
  "cx": 960,
  "cy": 842,
  "fallback": "match_template"
}`}
          </Code>
        </Card>

        <Card withBorder radius="md" p="lg">
          <Group justify="space-between" mb="xs">
            <Group gap="xs">
              <Network size={16} />
              <Title order={2} style={{ fontSize: 16 }}>
                net-observer
              </Title>
            </Group>
            <Badge variant="light" color="gray">
              BPF 只读抓包
            </Badge>
          </Group>
          <Text size="xs" c="dimmed" mb="sm">
            只读被动 TCP 抓包、/dev/bpf0 权限检测与点击回包校验，绝不修改、注入或重放任何网络包。
          </Text>
          <Code block style={{ fontSize: 11 }}>
{`{
  "action": "claim_mail",
  "c2s_msg_id": 1024,
  "s2c_ack_id": 1025,
  "rtt_ms": 48
}`}
          </Code>
        </Card>

        <Card withBorder radius="md" p="lg">
          <Group justify="space-between" mb="xs">
            <Group gap="xs">
              <ShieldCheck size={16} />
              <Title order={2} style={{ fontSize: 16 }}>
                game-qa-kit
              </Title>
            </Group>
            <Badge variant="light" color="gray">
              手游测试契约
            </Badge>
          </Group>
          <Text size="xs" c="dimmed" mb="sm">
            数据驱动状态机、GM 造数驱动接口、未决输入锁与四级用例（TIER_1~TIER_4）留证裁决契约。
          </Text>
          <Code block style={{ fontSize: 11 }}>
{`{
  "tier": "TIER_2",
  "verdict": "NEEDS_CLARIFY",
  "beforeShot": "step_04_before.png",
  "afterShot": "step_04_after.png"
}`}
          </Code>
        </Card>
      </SimpleGrid>
    </Stack>
  );
}
