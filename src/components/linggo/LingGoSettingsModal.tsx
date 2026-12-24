'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  LgAlert as Alert,
  LgBadge as Badge,
  LgButton as Button,
  LgIconButton as ActionIcon,
  LgModal,
  LgNumberInput as NumberInput,
  LgPasswordInput as PasswordInput,
  LgSegmented as SegmentedControl,
  LgSelect as Select,
  LgSwitch as Switch,
  LgTextInput as TextInput,
} from './LingGoPrimitives';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock,
  Coins,
  Cpu,
  Edit3,
  Palette,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import LingGoDotPerimeterOverlay from './LingGoDotPerimeterOverlay';
import LingGoMark from './LingGoMark';
import type {
  AgentConfigAdminView,
  AgentConfigStatus,
  LingGoCurrencyMode,
  LingGoFontSizeKey,
  LingGoSettingsTab,
  LingGoThemeKey,
  LingGoUsageByModel,
  LingGoUsageDailyPoint,
  LingGoUsageRecord,
  LingGoUsageSummary,
} from './types';

export type {
  LingGoSettingsTab as AgentSettingsTab,
  LingGoThemeKey as AgentSettingsThemeKey,
  LingGoFontSizeKey as AgentFontSizeKey,
  LingGoCurrencyMode as CurrencyMode,
};

const CURRENCY_STORAGE_KEY = 'linggo_agent_currency_v1';

interface ThemeOption {
  key: LingGoThemeKey;
  label: string;
  desc: string;
  swatchClass: string;
  mantineColor: 'blue' | 'teal' | 'yellow';
}

const THEME_OPTIONS: ThemeOption[] = [
  {
    key: 'mtai',
    label: '极简黑白（默认）',
    desc: '高对比极简黑白体系，清晰克制',
    swatchClass: 'bg-[#171716] ring-2 ring-neutral-300 dark:bg-[#f5f5f3] dark:ring-[#3a3a36]',
    mantineColor: 'blue',
  },
  {
    key: 'blue',
    label: '极简蓝',
    desc: '冷静克制的蓝灰系视觉体系',
    swatchClass: 'bg-blue-500',
    mantineColor: 'blue',
  },
  {
    key: 'teal',
    label: '墨玉绿（护眼）',
    desc: '柔和青绿色系，适合长时间连续对话',
    swatchClass: 'bg-teal-500',
    mantineColor: 'teal',
  },
  {
    key: 'gold',
    label: '暖阳鎏金',
    desc: '暖金色调高辨识度主题',
    swatchClass: 'bg-amber-400',
    mantineColor: 'yellow',
  },
];

function formatCompactTokens(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(2)}M`;
  if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(1)}k`;
  return String(tokens);
}

function formatDurationMs(ms: number): string {
  const sec = ms / 1000;
  if (sec < 60) return `${sec.toFixed(1)}s`;
  const mins = Math.floor(sec / 60);
  const rem = Math.round(sec % 60);
  return `${mins}m${String(rem).padStart(2, '0')}s`;
}

function formatCost(usd: number, mode: LingGoCurrencyMode, usdToCny: number): string {
  const val = mode === 'cny' ? usd * usdToCny : usd;
  const symbol = mode === 'cny' ? '¥' : '$';
  if (val === 0) return `${symbol}0.00`;
  if (val < 0.0001) return `<${symbol}0.0001`;
  if (val < 0.01) return `${symbol}${val.toFixed(4)}`;
  if (val < 1) return `${symbol}${val.toFixed(3)}`;
  return `${symbol}${val.toFixed(2)}`;
}

function formatDateTimeShort(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${mm}-${dd} ${hh}:${mi}`;
}

export interface LingGoSettingsModalProps {
  opened: boolean;
  initialTab?: LingGoSettingsTab;
  onClose: () => void;
  apiBasePath?: string;
  activeSiteId?: number;
  activeSiteName?: string;
  showScopeFilter?: boolean;
  agentThemeKey: LingGoThemeKey;
  onChangeTheme: (key: LingGoThemeKey) => void;
  agentFontSize: LingGoFontSizeKey;
  onChangeFontSize: (size: LingGoFontSizeKey) => void;
  drawerWidth: number;
  onResetDrawerWidth: () => void;
  onConfigSaved: (status: AgentConfigStatus) => void;
  onSelectConversation?: (conversationId: number) => void;
}

export default function LingGoSettingsModal({
  opened,
  initialTab = 'model',
  onClose,
  apiBasePath = '/api/linggo',
  activeSiteId = 1,
  activeSiteName,
  showScopeFilter = true,
  agentThemeKey,
  onChangeTheme,
  agentFontSize,
  onChangeFontSize,
  drawerWidth,
  onResetDrawerWidth,
  onConfigSaved,
  onSelectConversation,
}: LingGoSettingsModalProps) {
  const baseApi = apiBasePath.replace(/\/+$/, '');
  const [activeTab, setActiveTab] = useState<LingGoSettingsTab>(initialTab);
  const [currencyMode, setCurrencyMode] = useState<LingGoCurrencyMode>('cny');

  const [configAdminView, setConfigAdminView] = useState<AgentConfigAdminView | null>(null);
  const [configLoading, setConfigLoading] = useState(false);
  const [configSaving, setConfigSaving] = useState(false);
  const [configTesting, setConfigTesting] = useState(false);
  const [configBaseUrl, setConfigBaseUrl] = useState('');
  const [configApiKey, setConfigApiKey] = useState('');
  const [configModel, setConfigModel] = useState('');
  const [configVisionEnabled, setConfigVisionEnabled] = useState(true);
  const [gatewayManagedByDeployment, setGatewayManagedByDeployment] = useState(false);
  const [configError, setConfigError] = useState<string | null>(null);
  const [configSavedNotice, setConfigSavedNotice] = useState<string | null>(null);
  const [configTestResult, setConfigTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [configVersion, setConfigVersion] = useState<number | undefined>(undefined);
  const [approvedConnections, setApprovedConnections] = useState<
    Array<{ id: string; label: string; allowedModels: string[] }> | null
  >(null);
  const [selectedConnectionId, setSelectedConnectionId] = useState('');

  const [usageDays, setUsageDays] = useState<'7' | '30' | 'all'>('30');
  const [usageScope, setUsageScope] = useState<'self' | 'workspace'>('self');
  const [usageLoading, setUsageLoading] = useState(false);
  const [usageError, setUsageError] = useState<string | null>(null);
  const [usageSummary, setUsageSummary] = useState<LingGoUsageSummary | null>(null);
  const [usageByModel, setUsageByModel] = useState<LingGoUsageByModel[]>([]);
  const [usageDaily, setUsageDaily] = useState<LingGoUsageDailyPoint[]>([]);
  const [usageRecords, setUsageRecords] = useState<LingGoUsageRecord[]>([]);
  const [pricingVersion, setPricingVersion] = useState<number | undefined>(undefined);

  const [editingPriceModel, setEditingPriceModel] = useState<string | null>(null);
  const [editInputPrice, setEditInputPrice] = useState<number | string>(0);
  const [editOutputPrice, setEditOutputPrice] = useState<number | string>(0);
  const [savingPrice, setSavingPrice] = useState(false);

  const [recordSearch, setRecordSearch] = useState('');
  const [recordModelFilter, setRecordModelFilter] = useState<string>('ALL');

  useEffect(() => {
    try {
      const saved =
        window.localStorage.getItem(CURRENCY_STORAGE_KEY) ||
        window.localStorage.getItem('bbg_admin_agent_currency_v1');
      if (saved === 'cny' || saved === 'usd') setCurrencyMode(saved);
    } catch {
      // ignore
    }
  }, []);

  const handleChangeCurrency = (next: LingGoCurrencyMode) => {
    setCurrencyMode(next);
    try {
      window.localStorage.setItem(CURRENCY_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (opened) {
      setActiveTab(initialTab);
    }
  }, [opened, initialTab]);

  const loadConfig = useCallback(async () => {
    setConfigError(null);
    setConfigTestResult(null);
    setConfigSavedNotice(null);
    setConfigApiKey('');
    setConfigLoading(true);
    try {
      const res = await fetch(`${baseApi}/config?siteId=${activeSiteId}`, { cache: 'no-store' });
      const json = (await res.json()) as {
        ok?: boolean;
        version?: number;
        config?:
          | (AgentConfigAdminView & { connectionId?: string })
          | { connectionId?: string; model?: string; visionEnabled?: boolean }
          | null;
        approvedConnections?: Array<{ id: string; label: string; allowedModels: string[] }>;
        gatewayManagedByDeployment?: boolean;
        message?: string;
      };
      if (!res.ok || !json.ok) {
        setConfigError(json.message || '加载 AI 配置失败');
        return;
      }

      setConfigVersion(typeof json.version === 'number' ? json.version : undefined);

      if (Array.isArray(json.approvedConnections)) {
        setApprovedConnections(json.approvedConnections);
        const connId =
          json.config?.connectionId || json.approvedConnections[0]?.id || '';
        const matchedConn = json.approvedConnections.find((c) => c.id === connId);
        const nextModel =
          json.config?.model || matchedConn?.allowedModels[0] || '';
        const nextVision = json.config?.visionEnabled ?? false;
        setSelectedConnectionId(connId);
        setConfigModel(nextModel);
        setConfigVisionEnabled(nextVision);
        setGatewayManagedByDeployment(true);
        setConfigAdminView({
          configured: Boolean(connId && nextModel),
          missing: connId && nextModel ? [] : ['model'],
          apiBaseUrl: matchedConn?.label ?? '',
          hasApiKey: true,
          apiKeyMasked: '受控连接密钥',
          model: nextModel,
          visionEnabled: nextVision,
          source: json.config ? 'database' : 'none',
        });
        return;
      }

      if (!json.config) {
        setConfigError(json.message || '加载 AI 配置失败');
        return;
      }
      setApprovedConnections(null);
      const legacyConfig = json.config as AgentConfigAdminView;
      setGatewayManagedByDeployment(Boolean(json.gatewayManagedByDeployment));
      setConfigAdminView(legacyConfig);
      setConfigBaseUrl(legacyConfig.apiBaseUrl || '');
      setConfigModel(legacyConfig.model || '');
      setConfigVisionEnabled(legacyConfig.visionEnabled);
    } catch {
      setConfigError('网络请求失败，无法加载 AI 配置。');
    } finally {
      setConfigLoading(false);
    }
  }, [baseApi, activeSiteId]);

  const loadUsage = useCallback(async () => {
    setUsageLoading(true);
    setUsageError(null);
    try {
      const params = new URLSearchParams({
        days: usageDays,
        view: usageScope,
        siteId: String(activeSiteId),
      });
      const res = await fetch(`${baseApi}/usage?${params.toString()}`, {
        cache: 'no-store',
      });
      const json = (await res.json()) as {
        ok?: boolean;
        message?: string;
        dashboard?: {
          summary?: LingGoUsageSummary | null;
          byModel?: LingGoUsageByModel[];
          daily?: LingGoUsageDailyPoint[];
          records?: LingGoUsageRecord[];
          pricingVersion?: number;
        };
        summary?: LingGoUsageSummary | unknown[];
        byModel?: LingGoUsageByModel[];
        daily?: LingGoUsageDailyPoint[];
        records?: LingGoUsageRecord[];
      };
      if (!res.ok || !json.ok) {
        setUsageError(json.message || '加载用量数据失败');
        return;
      }
      const dash = json.dashboard;
      if (dash) {
        setUsageSummary(dash.summary ?? null);
        setUsageByModel(Array.isArray(dash.byModel) ? dash.byModel : []);
        setUsageDaily(Array.isArray(dash.daily) ? dash.daily : []);
        setUsageRecords(Array.isArray(dash.records) ? dash.records : []);
        setPricingVersion(
          typeof dash.pricingVersion === 'number' ? dash.pricingVersion : undefined
        );
      } else {
        const legacySummary =
          json.summary && !Array.isArray(json.summary) ? json.summary : null;
        setUsageSummary(legacySummary);
        setUsageByModel(Array.isArray(json.byModel) ? json.byModel : []);
        setUsageDaily(Array.isArray(json.daily) ? json.daily : []);
        setUsageRecords(Array.isArray(json.records) ? json.records : []);
      }
    } catch {
      setUsageError('网络请求失败，无法获取用量统计。');
    } finally {
      setUsageLoading(false);
    }
  }, [baseApi, usageDays, usageScope, activeSiteId]);

  useEffect(() => {
    if (!opened) return;
    void loadConfig();
  }, [opened, loadConfig]);

  useEffect(() => {
    if (!opened) return;
    if (activeTab === 'billing' || activeTab === 'history') {
      void loadUsage();
    }
  }, [opened, activeTab, loadUsage]);

  const handleTestConfig = async () => {
    setConfigTesting(true);
    setConfigError(null);
    setConfigTestResult(null);
    try {
      const bodyPayload = approvedConnections
        ? {
            connectionId: selectedConnectionId,
            model: configModel.trim(),
          }
        : {
            ...(!gatewayManagedByDeployment ? { apiBaseUrl: configBaseUrl.trim() } : {}),
            ...(!gatewayManagedByDeployment && configApiKey.trim()
              ? { apiKey: configApiKey.trim() }
              : {}),
            model: configModel.trim(),
          };
      const res = await fetch(`${baseApi}/config?siteId=${activeSiteId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload),
      });
      const json = (await res.json()) as { ok?: boolean; message?: string };
      setConfigTestResult({
        ok: Boolean(res.ok && json.ok),
        message: json.message || (res.ok && json.ok ? '连接成功' : '连接失败'),
      });
    } catch {
      setConfigTestResult({ ok: false, message: '网络请求失败，未能完成连通性测试。' });
    } finally {
      setConfigTesting(false);
    }
  };

  const handleSaveConfig = async () => {
    setConfigSaving(true);
    setConfigError(null);
    setConfigSavedNotice(null);
    try {
      const bodyPayload = approvedConnections
        ? {
            connectionId: selectedConnectionId,
            model: configModel.trim(),
            visionEnabled: configVisionEnabled,
            ...(configVersion !== undefined ? { version: configVersion } : {}),
          }
        : {
            ...(!gatewayManagedByDeployment ? { apiBaseUrl: configBaseUrl.trim() } : {}),
            ...(!gatewayManagedByDeployment && configApiKey.trim()
              ? { apiKey: configApiKey.trim() }
              : {}),
            model: configModel.trim(),
            visionEnabled: configVisionEnabled,
          };
      const res = await fetch(`${baseApi}/config?siteId=${activeSiteId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        version?: number;
        config?: (AgentConfigAdminView & { connectionId?: string }) | null;
        message?: string;
      };
      if (!res.ok || !json.ok || !json.config) {
        setConfigError(json.message || '保存模型配置失败');
        return;
      }
      if (typeof json.version === 'number') {
        setConfigVersion(json.version);
      }
      if (approvedConnections) {
        const nextView: AgentConfigAdminView = {
          configured: Boolean(selectedConnectionId && configModel.trim()),
          missing: selectedConnectionId && configModel.trim() ? [] : ['model'],
          apiBaseUrl:
            approvedConnections.find((c) => c.id === selectedConnectionId)?.label ?? '',
          hasApiKey: true,
          apiKeyMasked: '受控连接密钥',
          model: configModel.trim(),
          visionEnabled: configVisionEnabled,
          source: 'database',
        };
        setConfigAdminView(nextView);
        onConfigSaved({
          configured: nextView.configured,
          missing: nextView.missing,
          model: nextView.model || null,
          visionEnabled: nextView.visionEnabled,
          source: 'database',
        });
      } else {
        const legacySaved = json.config as AgentConfigAdminView;
        setConfigAdminView(legacySaved);
        onConfigSaved({
          configured: legacySaved.configured,
          missing: legacySaved.missing,
          model: legacySaved.model || null,
          visionEnabled: legacySaved.visionEnabled,
          source: legacySaved.source,
        });
      }
      setConfigApiKey('');
      setConfigSavedNotice('配置已保存并立即生效。');
    } catch {
      setConfigError('网络请求失败，无法保存配置。');
    } finally {
      setConfigSaving(false);
    }
  };

  const handleSaveModelPricing = async (model: string, resetToDefault = false) => {
    setSavingPrice(true);
    try {
      const inputVal = resetToDefault ? null : Number(editInputPrice);
      const outputVal = resetToDefault ? null : Number(editOutputPrice);
      if (
        !resetToDefault &&
        (!Number.isFinite(inputVal) || !Number.isFinite(outputVal) || (inputVal ?? 0) < 0 || (outputVal ?? 0) < 0)
      ) {
        return;
      }
      const res = await fetch(`${baseApi}/usage?siteId=${activeSiteId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          inputPer1M: inputVal,
          outputPer1M: outputVal,
          ...(pricingVersion !== undefined ? { version: pricingVersion } : {}),
        }),
      });
      if (res.ok) {
        setEditingPriceModel(null);
        await loadUsage();
      }
    } finally {
      setSavingPrice(false);
    }
  };

  const filteredRecords = useMemo(() => {
    const q = recordSearch.trim().toLowerCase();
    return usageRecords.filter((rec) => {
      if (recordModelFilter !== 'ALL' && rec.model !== recordModelFilter) return false;
      if (!q) return true;
      const statusText = [
        rec.interrupted ? '中断 中途中断 异常 出错' : '',
        rec.hasError || (rec.errorCount ?? 0) > 0 ? '报错 出错 异常 失败' : '',
      ].join(' ');
      return (
        (rec.userPrompt && rec.userPrompt.toLowerCase().includes(q)) ||
        rec.conversationTitle.toLowerCase().includes(q) ||
        rec.model.toLowerCase().includes(q) ||
        rec.siteName.toLowerCase().includes(q) ||
        rec.preview.toLowerCase().includes(q) ||
        statusText.includes(q)
      );
    });
  }, [usageRecords, recordSearch, recordModelFilter]);

  const modelFilterOptions = useMemo(() => {
    const unique = Array.from(new Set(usageRecords.map((r) => r.model)));
    return [
      { value: 'ALL', label: '全部模型' },
      ...unique.map((m) => ({ value: m, label: m })),
    ];
  }, [usageRecords]);

  const maxDailyTokens = useMemo(() => {
    let max = 0;
    for (const pt of usageDaily) {
      if (pt.totalTokens > max) max = pt.totalTokens;
    }
    return max;
  }, [usageDaily]);

  const usdToCny = usageSummary?.usdToCny ?? 7.25;
  const activeAccentColor =
    THEME_OPTIONS.find((t) => t.key === agentThemeKey)?.mantineColor ?? 'blue';

  const navItems: Array<{
    key: LingGoSettingsTab;
    label: string;
    subtitle: string;
    icon: React.ReactNode;
  }> = [
    {
      key: 'model',
      label: '模型配置',
      subtitle: '接口网关、密钥与默认推理模型',
      icon: <Cpu className="h-4 w-4 shrink-0" />,
    },
    {
      key: 'billing',
      label: '费用与用量',
      subtitle: 'Token 消耗趋势、预估费用与模型单价',
      icon: <Coins className="h-4 w-4 shrink-0" />,
    },
    {
      key: 'history',
      label: '使用记录',
      subtitle: '逐次对话调用明细与耗时审计',
      icon: <ReceiptText className="h-4 w-4 shrink-0" />,
    },
    {
      key: 'preferences',
      label: '外观与偏好',
      subtitle: '主题配色、全局字体、币种与侧栏尺寸',
      icon: <Palette className="h-4 w-4 shrink-0" />,
    },
  ];

  const currentNavMeta = navItems.find((item) => item.key === activeTab) ?? navItems[0];

  return (
    <LgModal opened={opened} onClose={onClose} maxWidth={880} zIndex={400} bare>
      <div className={`bbg-linggo-font-scope bbg-linggo-font-${agentFontSize} relative w-full max-w-full rounded-xl`}>
        <LingGoDotPerimeterOverlay radius={12} glint={false} />
        <div className="flex h-[620px] max-h-[85vh] w-full flex-col overflow-hidden rounded-xl bg-[var(--bbg-skel-card-bg,#ffffff)] text-neutral-900 sm:flex-row dark:bg-[#161615] dark:text-neutral-100">
        <aside className="flex shrink-0 flex-col border-b border-[var(--bbg-skel-card-border,#e5e5e5)] bg-[var(--bbg-skel-sub-bg,#faf9f5)] sm:w-[196px] sm:border-b-0 sm:border-r dark:border-[#2a2a28] dark:bg-[#111110]">
          <div className="flex items-center justify-between px-4 py-3.5">
            <div className="flex items-center gap-2">
              <LingGoMark
                framed
                className={`h-7 w-7 shrink-0 ${
                  agentThemeKey === 'blue'
                    ? 'text-blue-400'
                    : agentThemeKey === 'gold'
                      ? 'text-[#ffd31a]'
                      : agentThemeKey === 'teal'
                        ? 'text-teal-400'
                        : 'text-[#f5f5f3]'
                }`}
              />
              <div className="min-w-0">
                <div className="text-[13px] font-bold leading-tight">LingGo 设置</div>
                <div className="text-[10px] text-neutral-400 dark:text-neutral-500">
                  灵构助手控制台
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭设置"
              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-neutral-500 transition-colors hover:bg-neutral-200/80 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-white/12 dark:hover:text-white sm:hidden"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <nav className="bbg-thin-scroll flex gap-1 overflow-x-auto px-2.5 pb-2.5 sm:flex-1 sm:flex-col sm:overflow-visible sm:px-2.5 sm:py-1">
            {navItems.map((item) => {
              const active = activeTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setActiveTab(item.key)}
                  className={`relative flex shrink-0 cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors ${
                    active
                      ? 'bg-[var(--bbg-skel-accent-bg)] text-[var(--bbg-skel-accent)]'
                      : 'text-neutral-600 hover:bg-neutral-200/60 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-white/[0.06] dark:hover:text-neutral-200'
                  }`}
                >
                  <LingGoDotPerimeterOverlay radius={8} hoverOnly />
                  <span className={active ? 'text-[var(--bbg-skel-accent)]' : 'opacity-75'}>
                    {item.icon}
                  </span>
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="hidden border-t border-[var(--bbg-skel-card-border,#e5e5e5)] px-3.5 py-3 sm:block dark:border-[#2a2a28]">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-neutral-700 dark:text-neutral-300">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${
                  configAdminView?.configured ? 'bg-emerald-500' : 'bg-amber-400'
                }`}
              />
              <span className="truncate font-mono">
                {configAdminView?.model || '未配置模型'}
              </span>
            </div>
            <div className="mt-1 text-[10px] text-neutral-400 dark:text-neutral-500">
              {configAdminView?.source === 'database'
                ? '来源：数据库配置'
                : configAdminView?.source === 'env'
                  ? '来源：环境变量'
                  : configAdminView?.source === 'mixed'
                    ? '来源：数据库 + 环境变量'
                    : '请在右侧完成配置'}
            </div>
          </div>
        </aside>

        <section className="flex min-w-0 flex-1 flex-col">
          <header className="flex shrink-0 items-center justify-between border-b border-[var(--bbg-skel-card-border,#e5e5e5)] px-5 py-3.5 dark:border-[#2a2a28]">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                  {currentNavMeta.label}
                </h2>
                {activeTab === 'model' && configAdminView && (
                  <Badge
                    color={
                      configAdminView.source === 'database'
                        ? 'teal'
                        : configAdminView.source === 'env'
                          ? 'blue'
                          : configAdminView.source === 'mixed'
                            ? 'yellow'
                            : 'gray'
                    }
                  >
                    {configAdminView.source === 'database'
                      ? '数据库配置'
                      : configAdminView.source === 'env'
                        ? '环境变量'
                        : configAdminView.source === 'mixed'
                          ? '混合来源'
                          : '未配置'}
                  </Badge>
                )}
              </div>
              <p className="mt-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
                {currentNavMeta.subtitle}
              </p>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="关闭设置"
              className="hidden h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-neutral-500 transition-colors hover:bg-neutral-200/80 hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-white/12 dark:hover:text-white sm:inline-flex"
            >
              <X className="h-4 w-4" />
            </button>
          </header>

          <div className="bbg-thin-scroll flex-1 overflow-y-auto px-5 py-4">
            {activeTab === 'model' && (
              <div className="flex flex-col gap-3">
                {configLoading ? (
                  <div className="flex items-center justify-center gap-2 py-16 text-xs text-neutral-500 dark:text-neutral-400">
                    <Sparkles className="h-4 w-4 animate-pulse text-[var(--bbg-skel-accent)]" />
                    <span>正在读取当前配置…</span>
                  </div>
                ) : (
                  <>
                    {configError && (
                      <Alert
                        color="red"
                        icon={<AlertTriangle className="h-4 w-4" />}
                      >
                        <span className="text-xs">{configError}</span>
                      </Alert>
                    )}
                    {configSavedNotice && (
                      <Alert
                        color="teal"
                        icon={<CheckCircle2 className="h-4 w-4" />}
                      >
                        <span className="text-xs">{configSavedNotice}</span>
                      </Alert>
                    )}
                    {configTestResult && (
                      <Alert
                        color={configTestResult.ok ? 'teal' : 'red'}
                        icon={
                          configTestResult.ok ? (
                            <CheckCircle2 className="h-4 w-4" />
                          ) : (
                            <AlertTriangle className="h-4 w-4" />
                          )
                        }
                      >
                        <span className="text-xs">{configTestResult.message}</span>
                      </Alert>
                    )}

                    {approvedConnections ? (
                      <>
                        <div className="space-y-1">
                          <div className="text-xs font-medium text-[var(--bbg-text,#171716)]">
                            已批准网关连接 <span className="text-red-500">*</span>
                          </div>
                          <div className="text-[11px] text-[var(--bbg-text-muted,#73736e)]">
                            生产模式仅允许选择当前工作区已授权的连接，密钥由服务端托管
                          </div>
                          <Select
                            className="w-full"
                            value={selectedConnectionId}
                            onChange={(nextConnId) => {
                              setSelectedConnectionId(nextConnId);
                              const conn = approvedConnections.find((c) => c.id === nextConnId);
                              if (conn && !conn.allowedModels.includes(configModel)) {
                                setConfigModel(conn.allowedModels[0] || '');
                              }
                            }}
                            data={approvedConnections.map((c) => ({
                              value: c.id,
                              label: c.label,
                            }))}
                          />
                        </div>

                        <div className="space-y-1">
                          <div className="text-xs font-medium text-[var(--bbg-text,#171716)]">
                            默认模型名称 <span className="text-red-500">*</span>
                          </div>
                          <div className="text-[11px] text-[var(--bbg-text-muted,#73736e)]">
                            仅可从该连接授权的模型白名单中选择
                          </div>
                          <Select
                            className="w-full"
                            value={configModel}
                            onChange={setConfigModel}
                            data={(
                              approvedConnections.find((c) => c.id === selectedConnectionId)
                                ?.allowedModels ?? (configModel ? [configModel] : [])
                            ).map((m) => ({ value: m, label: m }))}
                          />
                        </div>
                      </>
                    ) : (
                      <>
                        <TextInput
                          label="API Base URL"
                          description={gatewayManagedByDeployment ? "由部署配置管理，后台只读" : "兼容 OpenAI /v1/responses 的网关地址"}
                          readOnly={gatewayManagedByDeployment}
                          placeholder="https://ai.example.com/v1"
                          required
                          value={configBaseUrl}
                          onChange={setConfigBaseUrl}
                          wrapInput={(children) => (
                            <div className="relative">
                              {children}
                              <LingGoDotPerimeterOverlay radius={8} hoverOnly />
                            </div>
                          )}
                        />

                        <PasswordInput
                          label="API Key"
                          disabled={gatewayManagedByDeployment}
                          description={
                            gatewayManagedByDeployment ? "由部署 Secret 注入，后台不可修改" : configAdminView?.hasApiKey
                              ? `当前已配置（${configAdminView.apiKeyMasked}），留空则保留原密钥`
                              : '将私有保存于数据库，不会暴露给前台'
                          }
                          placeholder={
                            configAdminView?.hasApiKey
                              ? '留空保持原有 API Key 不变'
                              : '请输入 API Key'
                          }
                          value={configApiKey}
                          onChange={setConfigApiKey}
                          wrapInput={(children) => (
                            <div className="relative">
                              {children}
                              <LingGoDotPerimeterOverlay radius={8} hoverOnly />
                            </div>
                          )}
                        />

                        <TextInput
                          label="默认模型名称"
                          description="需支持 /v1/responses 与 Tool Calling"
                          placeholder="例如 deepseek-v4.1-flash / gpt-5 / claude-sonnet-4-5"
                          required
                          value={configModel}
                          onChange={setConfigModel}
                          wrapInput={(children) => (
                            <div className="relative">
                              {children}
                              <LingGoDotPerimeterOverlay radius={8} hoverOnly />
                            </div>
                          )}
                        />
                      </>
                    )}

                    <div className="relative rounded-xl border border-[var(--bbg-skel-card-border)] bg-[var(--bbg-skel-sub-bg)] p-3">
                      <LingGoDotPerimeterOverlay radius={12} hoverOnly />
                      <Switch
                        label="启用多模态识图"
                        description="开启后可直接理解对话中上传或粘贴的截图与图片"
                        checked={configVisionEnabled}
                        onChange={setConfigVisionEnabled}
                      />
                    </div>

                    <div className="mt-3 flex items-center justify-between gap-2">
                      <span className="relative inline-flex">
                        <Button
                              variant="default"
                          loading={configTesting}
                          disabled={
                            configSaving ||
                            !configModel.trim() ||
                            (approvedConnections
                              ? !selectedConnectionId
                              : !configBaseUrl.trim())
                          }
                          onClick={() => void handleTestConfig()}
                        >
                          测试连通性
                        </Button>
                        <LingGoDotPerimeterOverlay
                          radius={6}
                          hoverOnly
                          disabled={
                            configSaving ||
                            !configModel.trim() ||
                            (approvedConnections
                              ? !selectedConnectionId
                              : !configBaseUrl.trim())
                          }
                        />
                      </span>
                      <span className="relative inline-flex">
                        <Button
                              color={activeAccentColor}
                          loading={configSaving}
                          disabled={
                            configTesting ||
                            !configModel.trim() ||
                            (approvedConnections
                              ? !selectedConnectionId
                              : !configBaseUrl.trim() ||
                                (!configAdminView?.hasApiKey && !configApiKey.trim()))
                          }
                          onClick={() => void handleSaveConfig()}
                        >
                          保存并生效
                        </Button>
                        <LingGoDotPerimeterOverlay
                          radius={6}
                          hoverOnly
                          disabled={
                            configTesting ||
                            !configModel.trim() ||
                            (approvedConnections
                              ? !selectedConnectionId
                              : !configBaseUrl.trim() ||
                                (!configAdminView?.hasApiKey && !configApiKey.trim()))
                          }
                        />
                      </span>
                    </div>
                  </>
                )}
              </div>
            )}

            {activeTab === 'billing' && (
              <div className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <SegmentedControl
                      value={usageDays}
                      onChange={(v) => setUsageDays(v as '7' | '30' | 'all')}
                      data={[
                        { label: '近 7 天', value: '7' },
                        { label: '近 30 天', value: '30' },
                        { label: '全部', value: 'all' },
                      ]}
                    />
                    {showScopeFilter && (
                      <SegmentedControl
                          value={usageScope}
                        onChange={(v) => setUsageScope(v as 'self' | 'workspace')}
                        data={[
                          { label: '个人明细', value: 'self' },
                          {
                            label: activeSiteName ? `${activeSiteName} 汇总` : '工作区汇总',
                            value: 'workspace',
                          },
                        ]}
                      />
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <SegmentedControl
                      value={currencyMode}
                      onChange={(v) => handleChangeCurrency(v as LingGoCurrencyMode)}
                      data={[
                        { label: '¥ CNY', value: 'cny' },
                        { label: '$ USD', value: 'usd' },
                      ]}
                    />
                    <ActionIcon title="刷新统计"
                        size="sm"
                        variant="default"
                        loading={usageLoading}
                        onClick={() => void loadUsage()}
                        aria-label="刷新统计"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                      </ActionIcon>
                  </div>
                </div>

                {usageError && (
                  <Alert
                    color="red"
                    icon={<AlertTriangle className="h-4 w-4" />}
                  >
                    <span className="text-xs">{usageError}</span>
                  </Alert>
                )}

                {usageLoading && !usageSummary ? (
                  <div className="flex items-center justify-center gap-2 py-16 text-xs text-neutral-500 dark:text-neutral-400">
                    <Sparkles className="h-4 w-4 animate-pulse text-[var(--bbg-skel-accent)]" />
                    <span>正在汇总 Token 与费用账单…</span>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                      <div className="relative rounded-xl border border-[var(--bbg-skel-card-border)] bg-[var(--bbg-skel-sub-bg)] p-3">
                        <LingGoDotPerimeterOverlay radius={12} hoverOnly />
                        <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                          预估总费用
                        </div>
                        <div className="mt-1 font-mono text-lg font-bold tabular-nums text-[var(--bbg-skel-accent)]">
                          {formatCost(
                            usageSummary?.estimatedCostUsd ?? 0,
                            currencyMode,
                            usdToCny
                          )}
                        </div>
                        <div className="mt-0.5 font-mono text-[10px] tabular-nums text-neutral-400 dark:text-neutral-500">
                          约{' '}
                          {formatCost(
                            usageSummary?.estimatedCostUsd ?? 0,
                            currencyMode === 'cny' ? 'usd' : 'cny',
                            usdToCny
                          )}
                        </div>
                      </div>

                      <div className="relative rounded-xl border border-[var(--bbg-skel-card-border)] bg-[var(--bbg-skel-sub-bg)] p-3">
                        <LingGoDotPerimeterOverlay radius={12} hoverOnly />
                        <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                          总 Token 消耗
                        </div>
                        <div className="mt-1 font-mono text-lg font-bold tabular-nums text-neutral-900 dark:text-neutral-100">
                          {formatCompactTokens(usageSummary?.totalTokens ?? 0)}
                        </div>
                        <div className="mt-0.5 text-[10px] text-neutral-400 dark:text-neutral-500">
                          输入 {formatCompactTokens(usageSummary?.totalInputTokens ?? 0)} · 输出{' '}
                          {formatCompactTokens(usageSummary?.totalOutputTokens ?? 0)}
                        </div>
                      </div>

                      <div className="relative rounded-xl border border-[var(--bbg-skel-card-border)] bg-[var(--bbg-skel-sub-bg)] p-3">
                        <LingGoDotPerimeterOverlay radius={12} hoverOnly />
                        <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                          调用轮次
                        </div>
                        <div className="mt-1 font-mono text-lg font-bold tabular-nums text-neutral-900 dark:text-neutral-100">
                          {usageSummary?.totalRuns ?? 0} 次
                        </div>
                        <div className="mt-0.5 text-[10px] text-neutral-400 dark:text-neutral-500">
                          平均耗时 {formatDurationMs(usageSummary?.avgDurationMs ?? 0)}
                        </div>
                      </div>

                      <div className="relative rounded-xl border border-[var(--bbg-skel-card-border)] bg-[var(--bbg-skel-sub-bg)] p-3">
                        <LingGoDotPerimeterOverlay radius={12} hoverOnly />
                        <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                          工具与会话
                        </div>
                        <div className="mt-1 font-mono text-lg font-bold tabular-nums text-neutral-900 dark:text-neutral-100">
                          {usageSummary?.totalToolCalls ?? 0} 次工具
                        </div>
                        <div className="mt-0.5 text-[10px] text-neutral-400 dark:text-neutral-500">
                          覆盖 {usageSummary?.totalConversations ?? 0} 个会话
                        </div>
                      </div>
                    </div>

                    <div className="relative rounded-xl border border-[var(--bbg-skel-card-border)] bg-[var(--bbg-skel-sub-bg)] p-3.5">
                      <LingGoDotPerimeterOverlay radius={12} hoverOnly />
                      <div className="mb-3 flex items-center justify-between">
                        <span className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                          每日 Token 消耗趋势
                        </span>
                        <span className="text-[10px] text-neutral-400 dark:text-neutral-500">
                          悬停柱体查看当日明细
                        </span>
                      </div>

                      {usageDaily.length === 0 || maxDailyTokens === 0 ? (
                        <div className="py-8 text-center text-xs text-neutral-400 dark:text-neutral-500">
                          当前时间范围内暂无消耗记录
                        </div>
                      ) : (
                        <div>
                          <div className="bbg-tj-empty-slot flex h-28 items-end gap-1 rounded-lg px-2 pt-2">
                            {usageDaily.map((pt) => {
                              const pct =
                                maxDailyTokens > 0
                                  ? Math.max(
                                      pt.totalTokens > 0 ? 6 : 2,
                                      Math.round((pt.totalTokens / maxDailyTokens) * 100)
                                    )
                                  : 2;
                              return (
                                <div
                                  key={pt.date}
                                  className="flex h-full flex-1 cursor-default items-end"
                                >
                                  {pt.totalTokens > 0 ? (
                                    <div title={`${pt.date} · ${pt.runs} 次 · ${formatCompactTokens(
                                        pt.totalTokens
                                      )} tokens · ${formatCost(
                                        pt.estimatedCostUsd,
                                        currencyMode,
                                        usdToCny
                                      )}`} style={{ height: `${pct}%` }}
                                        className="w-full rounded-t-sm bg-[var(--bbg-skel-accent)] opacity-85 transition-all hover:opacity-100" />
                                  ) : (
                                    <div
                                      style={{ height: `${pct}%` }}
                                      className="w-full rounded-t-sm bg-neutral-200/70 dark:bg-white/[0.08]"
                                    />
                                  )}
                                </div>
                              );
                            })}
                          </div>
                          <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-neutral-400 dark:text-neutral-500">
                            <span>{usageDaily[0]?.date.slice(5)}</span>
                            <span>
                              {usageDaily[Math.floor(usageDaily.length / 2)]?.date.slice(5)}
                            </span>
                            <span>{usageDaily[usageDaily.length - 1]?.date.slice(5)}</span>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="relative rounded-xl border border-[var(--bbg-skel-card-border)] bg-[var(--bbg-skel-sub-bg)] p-3.5">
                      <LingGoDotPerimeterOverlay radius={12} hoverOnly glint={false} />
                      <div className="mb-2.5 flex items-center justify-between">
                        <span className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                          按模型费用明细
                        </span>
                        <span className="text-[10px] text-neutral-400 dark:text-neutral-500">
                          费率单位：USD / 1M Tokens（支持自定义校准）
                        </span>
                      </div>

                      {usageByModel.length === 0 ? (
                        <div className="py-6 text-center text-xs text-neutral-400 dark:text-neutral-500">
                          暂无模型消耗数据
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {usageByModel.map((item) => {
                            const isEditing = editingPriceModel === item.model;
                            return (
                              <div
                                key={item.model}
                                className="relative rounded-lg border border-dashed border-[var(--bbg-skel-card-border)] bg-[var(--bbg-skel-card-bg)] px-3 py-2.5"
                              >
                                <LingGoDotPerimeterOverlay radius={8} hoverOnly />
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex min-w-0 items-center gap-2">
                                    <span className="truncate font-mono text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                                      {item.model}
                                    </span>
                                    <Badge size="xs" variant="light" color="blue">
                                      {item.runs} 次
                                    </Badge>
                                    {item.isCustomRate && (
                                      <Badge size="xs" variant="light" color="teal">
                                        自定义单价
                                      </Badge>
                                    )}
                                    {item.isDefaultFallback && (
                                      <Badge size="xs" variant="light" color="gray">
                                        默认估算
                                      </Badge>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <span className="font-mono text-xs font-semibold tabular-nums text-[var(--bbg-skel-accent)]">
                                      {formatCost(
                                        item.estimatedCostUsd,
                                        currencyMode,
                                        usdToCny
                                      )}
                                    </span>
                                    <ActionIcon title="自定义该模型单价"
                                                          variant="subtle"
                                        onClick={() => {
                                          if (isEditing) {
                                            setEditingPriceModel(null);
                                          } else {
                                            setEditingPriceModel(item.model);
                                            setEditInputPrice(item.inputPer1M);
                                            setEditOutputPrice(item.outputPer1M);
                                          }
                                        }}
                                        aria-label="自定义单价"
                                      >
                                        <Edit3 className="h-3 w-3" />
                                      </ActionIcon>
                                  </div>
                                </div>

                                <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-500 dark:text-neutral-400">
                                  <span>
                                    输入 {formatCompactTokens(item.inputTokens)} · 输出{' '}
                                    {formatCompactTokens(item.outputTokens)} · 共{' '}
                                    {formatCompactTokens(item.totalTokens)}
                                  </span>
                                  <span className="font-mono text-[10px] text-neutral-400 dark:text-neutral-500">
                                    ${item.inputPer1M} / ${item.outputPer1M} per 1M
                                  </span>
                                </div>

                                {isEditing && (
                                  <div className="mt-2.5 flex flex-wrap items-end gap-2 border-t border-[var(--bbg-skel-card-border)] pt-2.5">
                                    <NumberInput
                                                      label="输入单价 ($/1M)"
                                      className="w-32"
                                      min={0}
                                      step={0.05}
                                      value={editInputPrice}
                                      onChange={setEditInputPrice}
                                    />
                                    <NumberInput
                                                      label="输出单价 ($/1M)"
                                      className="w-32"
                                      min={0}
                                      step={0.1}
                                      value={editOutputPrice}
                                      onChange={setEditOutputPrice}
                                    />
                                    <div className="flex items-center gap-1.5">
                                      <Button
                                        size="compact-xs"
                                        color={activeAccentColor}
                                        loading={savingPrice}
                                        leftSection={<Check className="h-3 w-3" />}
                                        onClick={() => void handleSaveModelPricing(item.model)}
                                      >
                                        保存
                                      </Button>
                                      {item.isCustomRate && (
                                        <Button
                                          size="compact-xs"
                                          variant="default"
                                          disabled={savingPrice}
                                          onClick={() =>
                                            void handleSaveModelPricing(item.model, true)
                                          }
                                        >
                                          恢复默认
                                        </Button>
                                      )}
                                      <Button
                                        size="compact-xs"
                                        variant="subtle"
                                        onClick={() => setEditingPriceModel(null)}
                                      >
                                        取消
                                      </Button>
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}

            {activeTab === 'history' && (
              <div className="flex min-w-0 flex-col gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <TextInput
                    className="min-w-[180px] flex-1"
                    placeholder="搜索用户输入、会话标题、模型或回复摘要…"
                    leftSection={<Search className="h-3.5 w-3.5 text-neutral-400" />}
                    value={recordSearch}
                    onChange={setRecordSearch}
                  />
                  <Select
                    className="w-44"
                    data={modelFilterOptions}
                    value={recordModelFilter}
                    onChange={(v) => setRecordModelFilter(v || 'ALL')}
                  />
                  {showScopeFilter && (
                    <SegmentedControl
                      value={usageScope}
                      onChange={(v) => setUsageScope(v as 'self' | 'workspace')}
                      data={[
                        { label: '个人明细', value: 'self' },
                        {
                          label: activeSiteName ? `${activeSiteName} 汇总` : '工作区汇总',
                          value: 'workspace',
                        },
                      ]}
                    />
                  )}
                  <ActionIcon title="刷新记录"
                      size="sm"
                      variant="default"
                      loading={usageLoading}
                      onClick={() => void loadUsage()}
                      aria-label="刷新记录"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                    </ActionIcon>
                </div>

                {usageLoading && usageRecords.length === 0 ? (
                  <div className="flex items-center justify-center gap-2 py-16 text-xs text-neutral-500 dark:text-neutral-400">
                    <Sparkles className="h-4 w-4 animate-pulse text-[var(--bbg-skel-accent)]" />
                    <span>正在加载使用记录…</span>
                  </div>
                ) : filteredRecords.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[var(--bbg-skel-card-border)] py-12 text-center text-xs text-neutral-400 dark:text-neutral-500">
                    暂无匹配的调用记录
                  </div>
                ) : (
                  <div className="min-w-0 space-y-2">
                    <div className="flex items-center justify-between px-0.5 text-[11px] text-neutral-400 dark:text-neutral-500">
                      <span>显示最近 {filteredRecords.length} 条记录（最多 100 条）</span>
                      <span>点击当前会话可直接跳转</span>
                    </div>
                    {filteredRecords.map((rec) => {
                      const canJump =
                        Boolean(onSelectConversation) &&
                        String(rec.siteId) === String(activeSiteId);
                      const displayTitle = rec.userPrompt || rec.conversationTitle;
                      const titleHint =
                        rec.userPrompt && rec.userPrompt !== rec.conversationTitle
                          ? `所属会话：${rec.conversationTitle}`
                          : undefined;
                      const isInterrupted = Boolean(rec.interrupted);
                      const hasError = Boolean(rec.hasError || (rec.errorCount ?? 0) > 0);
                      const cardToneClass = isInterrupted
                        ? 'border-red-500/45 bg-red-500/[0.06] dark:border-red-500/40 dark:bg-red-500/[0.09]'
                        : hasError
                          ? 'border-amber-500/45 bg-amber-500/[0.06] dark:border-amber-500/40 dark:bg-amber-500/[0.09]'
                          : 'border-[var(--bbg-skel-card-border)] bg-[var(--bbg-skel-sub-bg)]';
                      const costToneClass = isInterrupted
                        ? 'text-red-600 dark:text-red-400'
                        : hasError
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-[var(--bbg-skel-accent)]';
                      const previewToneClass = isInterrupted
                        ? 'text-red-600/90 dark:text-red-300/90'
                        : hasError
                          ? 'text-amber-700/90 dark:text-amber-300/90'
                          : 'text-neutral-500 dark:text-neutral-400';
                      return (
                        <div
                          key={rec.id}
                          className={`relative min-w-0 rounded-xl border px-3.5 py-2.5 transition-colors ${cardToneClass}`}
                        >
                          <LingGoDotPerimeterOverlay radius={12} hoverOnly />
                          <div className="min-w-0">
                            {canJump ? (
                              <button
                                type="button"
                                title={titleHint || displayTitle}
                                onClick={() => {
                                  onSelectConversation?.(rec.conversationId);
                                  onClose();
                                }}
                                className="inline-flex max-w-full cursor-pointer items-center gap-1 text-left text-xs font-semibold text-neutral-900 hover:text-[var(--bbg-skel-accent)] dark:text-neutral-100"
                              >
                                <span className="truncate">{displayTitle}</span>
                                <ArrowUpRight className="h-3 w-3 shrink-0 opacity-65" />
                              </button>
                            ) : (
                              <div
                                title={titleHint || displayTitle}
                                className="truncate text-xs font-semibold text-neutral-900 dark:text-neutral-100"
                              >
                                {displayTitle}
                              </div>
                            )}
                          </div>

                          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                              {isInterrupted && (
                                <Badge
                                                        color="red"
                                  className="shrink-0"
                                  leftSection={<AlertTriangle className="h-2.5 w-2.5" />}
                                >
                                  中途中断
                                </Badge>
                              )}
                              {hasError && (
                                <Badge
                                                        color={isInterrupted ? 'red' : 'orange'}
                                  className="shrink-0"
                                  leftSection={<AlertTriangle className="h-2.5 w-2.5" />}
                                >
                                  {rec.errorCount && rec.errorCount > 0
                                    ? `报错 ${rec.errorCount} 次`
                                    : '执行出错'}
                                </Badge>
                              )}
                              {showScopeFilter && (
                                <Badge size="xs" variant="light" color="gray" className="shrink-0">
                                  {rec.siteName}
                                </Badge>
                              )}
                              <Badge size="xs" variant="light" color="blue" className="shrink-0">
                                {rec.model}
                              </Badge>
                            </div>
                            <div className="flex shrink-0 items-center gap-2.5">
                              <span className={`font-mono text-xs font-semibold tabular-nums ${costToneClass}`}>
                                {formatCost(rec.estimatedCostUsd, currencyMode, usdToCny)}
                              </span>
                              <span className="font-mono text-[10px] text-neutral-400 dark:text-neutral-500">
                                {formatDateTimeShort(rec.createdAt)}
                              </span>
                            </div>
                          </div>

                          <div className={`mt-1 truncate text-[11px] ${previewToneClass}`}>
                            {rec.preview}
                          </div>

                          <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[10.5px] text-neutral-400 dark:text-neutral-500">
                            <span className="font-mono">
                              Token：{formatCompactTokens(rec.inputTokens)} 入 /{' '}
                              {formatCompactTokens(rec.outputTokens)} 出（共{' '}
                              {formatCompactTokens(rec.totalTokens)}）
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <Clock className="h-3 w-3" />
                              {formatDurationMs(rec.durationMs)}
                            </span>
                            {rec.steps > 1 && <span>{rec.steps} 步推理</span>}
                            {rec.toolCount > 0 && (
                              <span className="inline-flex items-center gap-1">
                                <Wrench className="h-3 w-3" />
                                {rec.toolCount} 次工具
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'preferences' && (
              <div className="flex flex-col gap-4">
                <div>
                  <div className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                    助手界面配色
                  </div>
                  <div className="mt-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
                    即时切换灵构侧栏的气泡、图标与强调色
                  </div>
                  <div className="mt-2.5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {THEME_OPTIONS.map((item) => {
                      const active = agentThemeKey === item.key;
                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => onChangeTheme(item.key)}
                          className={`relative flex cursor-pointer flex-col items-start rounded-xl border p-3 text-left transition-all ${
                            active
                              ? 'border-[var(--bbg-skel-accent-border)] bg-[var(--bbg-skel-accent-bg)]'
                              : 'border-[var(--bbg-skel-card-border)] bg-[var(--bbg-skel-sub-bg)]'
                          }`}
                        >
                          <LingGoDotPerimeterOverlay radius={12} hoverOnly />
                          <div className="flex w-full items-center justify-between">
                            <span className={`h-3.5 w-3.5 rounded-full ${item.swatchClass}`} />
                            {active && (
                              <Badge size="xs" variant="light" color={item.mantineColor}>
                                使用中
                              </Badge>
                            )}
                          </div>
                          <div className="mt-2 text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                            {item.label}
                          </div>
                          <div className="mt-0.5 text-[10.5px] leading-relaxed text-neutral-500 dark:text-neutral-400">
                            {item.desc}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="relative rounded-xl border border-[var(--bbg-skel-card-border)] bg-[var(--bbg-skel-sub-bg)] p-3.5">
                  <LingGoDotPerimeterOverlay radius={12} hoverOnly />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                        全局字体大小
                      </div>
                      <div className="mt-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
                        同步调整灵构对话、侧栏、输入框与设置面板的字号
                      </div>
                    </div>
                    <SegmentedControl
                      value={agentFontSize}
                      onChange={(v) => onChangeFontSize(v as LingGoFontSizeKey)}
                      data={[
                        { label: '紧凑', value: 'sm' },
                        { label: '标准', value: 'md' },
                        { label: '偏大', value: 'lg' },
                        { label: '大号', value: 'xl' },
                      ]}
                    />
                  </div>
                </div>

                <div className="relative rounded-xl border border-[var(--bbg-skel-card-border)] bg-[var(--bbg-skel-sub-bg)] p-3.5">
                  <LingGoDotPerimeterOverlay radius={12} hoverOnly />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                        费用默认显示币种
                      </div>
                      <div className="mt-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
                        按 1 USD ≈ {usdToCny} CNY 实时换算显示预估费用
                      </div>
                    </div>
                    <SegmentedControl
                      value={currencyMode}
                      onChange={(v) => handleChangeCurrency(v as LingGoCurrencyMode)}
                      data={[
                        { label: '人民币 (¥)', value: 'cny' },
                        { label: '美元 ($)', value: 'usd' },
                      ]}
                    />
                  </div>
                </div>

                <div className="relative rounded-xl border border-[var(--bbg-skel-card-border)] bg-[var(--bbg-skel-sub-bg)] p-3.5">
                  <LingGoDotPerimeterOverlay radius={12} hoverOnly />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                        侧栏宽度
                      </div>
                      <div className="mt-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
                        当前宽度 <span className="font-mono font-semibold">{drawerWidth}px</span>
                        （可直接拖动左侧边缘自由缩放）
                      </div>
                    </div>
                    <Button
                      size="compact-xs"
                      variant="default"
                      leftSection={<RotateCcw className="h-3 w-3" />}
                      onClick={onResetDrawerWidth}
                    >
                      恢复默认宽度
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
        </div>
      </div>
    </LgModal>
  );
}
