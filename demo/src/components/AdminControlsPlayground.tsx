'use client';

import { useState } from 'react';
import {
  Badge,
  Card,
  Code,
  Group,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Textarea,
  Title,
} from '@mantine/core';
import {
  DEFAULT_MULTI_LANG_LIST,
  DatePicker,
  DateRangePicker,
  GroupedSelect,
  MultiLangTabs,
  MultiTypeInput,
  TimezoneTip,
  formatLocalDateTime,
  validateMultiLangValues,
  type GroupedSelectOption,
  type GroupedSelectTab,
  type MultiLangValue,
  type TimezoneEntry,
} from '@/controls';

const SAMPLE_ZONES: TimezoneEntry[] = [
  { key: 'hk', label: '香港/台北', timezone: 'Asia/Hong_Kong' },
  { key: 'jp', label: '东京', timezone: 'Asia/Tokyo' },
  { key: 'utc', label: 'UTC', timezone: 'UTC' },
];

const SAMPLE_TABS: GroupedSelectTab[] = [
  { code: 'CN', name: '国服测试组' },
  { code: 'TW', name: '港台区' },
  { code: 'JP', name: '日本区' },
];

const SAMPLE_OPTIONS: GroupedSelectOption[] = [
  { value: '1001', label: '1001 - 凌霄一服', groupCode: 'CN' },
  { value: '1002', label: '1002 - 星河二服', groupCode: 'CN' },
  { value: '2001', label: '2001 - 苍穹一服', groupCode: 'TW' },
  { value: '2002', label: '2002 - 蓬莱二服', groupCode: 'TW' },
  { value: '3001', label: '3001 - 東京一区', groupCode: 'JP' },
  { value: '3002', label: '3002 - 大阪二区', groupCode: 'JP' },
];

const SEARCH_TYPE_OPTIONS = [
  { value: 'playerId', label: '玩家 ID' },
  { value: 'nickname', label: '角色名' },
  { value: 'account', label: '账号' },
];

export default function AdminControlsPlayground() {
  const now = new Date();
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
  const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);

  const [singleDate, setSingleDate] = useState<string>(formatLocalDateTime(now));
  const [rangeStart, setRangeStart] = useState<string>(formatLocalDateTime(startOfDay));
  const [rangeEnd, setRangeEnd] = useState<string>(formatLocalDateTime(endOfDay));
  const [singleGroupVal, setSingleGroupVal] = useState<string>('1001');
  const [multiGroupVal, setMultiGroupVal] = useState<string[]>(['1001', '2001']);
  const [searchValue, setSearchValue] = useState<Record<string, string> | undefined>({
    playerId: '88001234',
  });
  const [multiLangVal, setMultiLangVal] = useState<MultiLangValue>({
    CN: '欢迎来到 LingGo 全能力交互展厅。',
    TW: '歡迎來到 LingGo 全能力互動展廳。',
    EN: 'Welcome to the LingGo interactive showcase.',
    JP: '',
    KR: '',
  });

  const langValidationError = validateMultiLangValues(
    multiLangVal,
    DEFAULT_MULTI_LANG_LIST,
    '公告正文'
  );

  return (
    <Stack gap="lg">
      <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="md">
        <Card withBorder radius="md" p="lg">
          <Group justify="space-between" mb="xs">
            <Title order={2}>时间选择与多时区换算</Title>
            <Badge variant="light" color="blue">
              DatePicker / DateRangePicker
            </Badge>
          </Group>
          <Text c="dimmed" mb="md">
            零业务耦合，支持日历、时分秒微调、14 组常用预设区间及基于 Intl 的多时区实时换算。
          </Text>
          <Stack gap="md">
            <DatePicker
              label="单时间点选择器"
              value={singleDate}
              onChange={setSingleDate}
              zones={SAMPLE_ZONES}
              sourceTimezone="Asia/Hong_Kong"
              w="100%"
            />
            <DateRangePicker
              label="时间范围选择器（含 14 组预设）"
              startValue={rangeStart}
              endValue={rangeEnd}
              onChange={(s, e) => {
                setRangeStart(s);
                setRangeEnd(e);
              }}
              zones={SAMPLE_ZONES}
              sourceTimezone="Asia/Hong_Kong"
              w="100%"
            />
            <div>
              <Text size="xs" c="dimmed" mb={4}>
                独立多时区提示条（TimezoneTip）：
              </Text>
              <TimezoneTip
                value={[rangeStart, rangeEnd]}
                zones={SAMPLE_ZONES}
                sourceTimezone="Asia/Hong_Kong"
              />
            </div>
          </Stack>
        </Card>

        <Card withBorder radius="md" p="lg">
          <Group justify="space-between" mb="xs">
            <Title order={2}>分组选择器与组合查询框</Title>
            <Badge variant="light" color="blue">
              GroupedSelect / MultiTypeInput
            </Badge>
          </Group>
          <Text c="dimmed" mb="md">
            支持多分组标签页切换、搜索、全选本组、直填 ID 回车追加与已选角标计数。
          </Text>
          <Stack gap="md">
            <GroupedSelect
              label="单选分组选择器"
              placeholder="选择一个区服"
              tabs={SAMPLE_TABS}
              options={SAMPLE_OPTIONS}
              value={singleGroupVal}
              onChange={setSingleGroupVal}
              w="100%"
            />
            <GroupedSelect
              multiple
              label="多选分组选择器（支持直填 ID 回车）"
              placeholder="选择多个区服"
              tabs={SAMPLE_TABS}
              options={SAMPLE_OPTIONS}
              value={multiGroupVal}
              onChange={setMultiGroupVal}
              w="100%"
            />
            <MultiTypeInput
              label="分段切换 + 文本组合查询"
              options={SEARCH_TYPE_OPTIONS}
              value={searchValue}
              onChange={setSearchValue}
              w="100%"
            />
          </Stack>
        </Card>
      </SimpleGrid>

      <Card withBorder radius="md" p="lg">
        <Group justify="space-between" mb="xs" wrap="wrap" gap="xs">
          <Title order={2}>多语言标签页表单容器（MultiLangTabs）</Title>
          <Badge variant="light" color={langValidationError ? 'orange' : 'teal'}>
            {langValidationError ? `校验提示：${langValidationError}` : '全部语言已填写'}
          </Badge>
        </Group>
        <Text c="dimmed" mb="md">
          已填语言标签自动亮圆点，配合 validateMultiLangValues 可一键做必填校验。
        </Text>
        <MultiLangTabs
          value={multiLangVal}
          onChange={setMultiLangVal}
          renderField={(lang, fieldValue, onFieldChange) => (
            <Stack gap="xs" pt="sm">
              <TextInput
                label={`${lang.label}标题预览`}
                value={fieldValue ? `${lang.code} · 展厅示例` : ''}
                readOnly
                placeholder="填写下方正文后自动预览"
              />
              <Textarea
                label={`${lang.label}（${lang.code}）公告正文`}
                placeholder={`请输入${lang.label}内容…`}
                minRows={3}
                value={fieldValue}
                onChange={(e) => onFieldChange(e.currentTarget.value)}
              />
            </Stack>
          )}
        />
      </Card>

      <Card withBorder radius="md" p="lg">
        <Title order={2} mb="xs">
          实时返回值回显
        </Title>
        <Code block style={{ fontSize: 12 }}>
          {JSON.stringify(
            {
              singleDate,
              dateRange: [rangeStart, rangeEnd],
              singleGroupVal,
              multiGroupVal,
              searchValue: searchValue ?? null,
              multiLangFilled: Object.entries(multiLangVal)
                .filter(([, v]) => v.trim())
                .map(([k]) => k),
            },
            null,
            2
          )}
        </Code>
      </Card>
    </Stack>
  );
}
