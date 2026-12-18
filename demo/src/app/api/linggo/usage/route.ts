import { NextRequest, NextResponse } from 'next/server';
import {
  DEFAULT_USD_TO_CNY,
  estimateCostUsd,
  resolveModelPricing,
  type AgentToolEvent,
} from '@/lib/linggo-core';
import type {
  LingGoUsageByModel,
  LingGoUsageDailyPoint,
  LingGoUsageRecord,
  LingGoUsageSummary,
} from '@/components/linggo/types';
import { readCustomPricingMap, writeCustomPricingMap } from '@/lib/linggo-adapter/config';
import { linggoStore } from '@/lib/linggo-adapter/store';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const daysRaw = request.nextUrl.searchParams.get('days') || '30';
  const scope = request.nextUrl.searchParams.get('scope') || 'all';
  const siteIdParam = Number(request.nextUrl.searchParams.get('siteId') || '1');
  const filterScopeId = scope === 'site' && Number.isFinite(siteIdParam) ? siteIdParam : undefined;

  let cutoff = 0;
  if (daysRaw !== 'all') {
    const daysNum = Number(daysRaw);
    const days = Number.isFinite(daysNum) && daysNum > 0 ? Math.min(daysNum, 365) : 30;
    cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  }

  const customPricing = readCustomPricingMap();
  const rows = linggoStore
    .listRunStatsMessages(filterScopeId)
    .filter((row) => row.createdAt.getTime() >= cutoff);

  let totalRuns = 0;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let totalTokens = 0;
  let totalDurationMs = 0;
  let totalSteps = 0;
  let totalToolCalls = 0;
  let estimatedCostUsd = 0;
  const conversationIds = new Set<number>();

  const byModelMap = new Map<
    string,
    {
      model: string;
      runs: number;
      inputTokens: number;
      outputTokens: number;
      totalTokens: number;
      durationMs: number;
      estimatedCostUsd: number;
      inputPer1M: number;
      outputPer1M: number;
      isCustomRate: boolean;
      isDefaultFallback: boolean;
    }
  >();

  const dailyMap = new Map<string, LingGoUsageDailyPoint>();
  const records: LingGoUsageRecord[] = [];

  const sortedRows = [...rows].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

  for (const row of sortedRows) {
    const s = row.runStats;
    const model = s.model || 'unknown';
    const inputTokens = s.inputTokens || 0;
    const outputTokens = s.outputTokens || 0;
    const msgTotalTokens = s.totalTokens || inputTokens + outputTokens;
    const durationMs = s.durationMs || 0;
    const steps = s.steps || 1;

    let toolCount = 0;
    if (row.toolEventsJson) {
      try {
        const events = JSON.parse(row.toolEventsJson) as AgentToolEvent[];
        if (Array.isArray(events)) toolCount = events.length;
      } catch {
        // ignore
      }
    }

    const rate = resolveModelPricing(model, customPricing);
    const costUsd = estimateCostUsd(inputTokens, outputTokens, rate);

    totalRuns += 1;
    conversationIds.add(row.conversationId);
    totalInputTokens += inputTokens;
    totalOutputTokens += outputTokens;
    totalTokens += msgTotalTokens;
    totalDurationMs += durationMs;
    totalSteps += steps;
    totalToolCalls += toolCount;
    estimatedCostUsd += costUsd;

    const existingModel = byModelMap.get(model);
    if (existingModel) {
      existingModel.runs += 1;
      existingModel.inputTokens += inputTokens;
      existingModel.outputTokens += outputTokens;
      existingModel.totalTokens += msgTotalTokens;
      existingModel.durationMs += durationMs;
      existingModel.estimatedCostUsd += costUsd;
    } else {
      byModelMap.set(model, {
        model,
        runs: 1,
        inputTokens,
        outputTokens,
        totalTokens: msgTotalTokens,
        durationMs,
        estimatedCostUsd: costUsd,
        inputPer1M: rate.inputPer1M,
        outputPer1M: rate.outputPer1M,
        isCustomRate: rate.isCustom,
        isDefaultFallback: rate.isDefaultFallback,
      });
    }

    const dateKey = row.createdAt.toISOString().slice(0, 10);
    const existingDay = dailyMap.get(dateKey);
    if (existingDay) {
      existingDay.runs += 1;
      existingDay.inputTokens += inputTokens;
      existingDay.outputTokens += outputTokens;
      existingDay.totalTokens += msgTotalTokens;
      existingDay.estimatedCostUsd += costUsd;
    } else {
      dailyMap.set(dateKey, {
        date: dateKey,
        runs: 1,
        inputTokens,
        outputTokens,
        totalTokens: msgTotalTokens,
        estimatedCostUsd: costUsd,
      });
    }

    if (records.length < 100) {
      records.push({
        id: row.id,
        conversationId: row.conversationId,
        conversationTitle: row.conversationTitle,
        siteId: row.scopeId,
        siteName: `工作区 #${row.scopeId}`,
        model,
        inputTokens,
        outputTokens,
        totalTokens: msgTotalTokens,
        durationMs,
        steps,
        toolCount,
        estimatedCostUsd: costUsd,
        createdAt: row.createdAt.toISOString(),
        preview: row.content.slice(0, 120),
      });
    }
  }

  const summary: LingGoUsageSummary = {
    totalRuns,
    totalConversations: conversationIds.size,
    totalInputTokens,
    totalOutputTokens,
    totalTokens,
    totalDurationMs,
    avgDurationMs: totalRuns > 0 ? Math.round(totalDurationMs / totalRuns) : 0,
    totalSteps,
    totalToolCalls,
    estimatedCostUsd,
    usdToCny: DEFAULT_USD_TO_CNY,
  };

  const byModel: LingGoUsageByModel[] = Array.from(byModelMap.values())
    .map((m) => ({
      model: m.model,
      runs: m.runs,
      inputTokens: m.inputTokens,
      outputTokens: m.outputTokens,
      totalTokens: m.totalTokens,
      avgDurationMs: m.runs > 0 ? Math.round(m.durationMs / m.runs) : 0,
      estimatedCostUsd: m.estimatedCostUsd,
      inputPer1M: m.inputPer1M,
      outputPer1M: m.outputPer1M,
      isCustomRate: m.isCustomRate,
      isDefaultFallback: m.isDefaultFallback,
    }))
    .sort((a, b) => b.estimatedCostUsd - a.estimatedCostUsd);

  const daily: LingGoUsageDailyPoint[] = Array.from(dailyMap.values()).sort((a, b) =>
    a.date.localeCompare(b.date)
  );

  return NextResponse.json({
    ok: true,
    summary,
    byModel,
    daily,
    records,
  });
}

export async function PUT(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as {
    model?: string;
    inputPer1M?: number | null;
    outputPer1M?: number | null;
  };
  const model = (body.model || '').trim();
  if (!model) {
    return NextResponse.json({ ok: false, message: '缺少有效的模型名称' }, { status: 400 });
  }

  const map = readCustomPricingMap();
  if (body.inputPer1M === null || body.outputPer1M === null) {
    delete map[model];
  } else {
    const inputPer1M = Number(body.inputPer1M);
    const outputPer1M = Number(body.outputPer1M);
    if (!Number.isFinite(inputPer1M) || !Number.isFinite(outputPer1M) || inputPer1M < 0 || outputPer1M < 0) {
      return NextResponse.json({ ok: false, message: '单价必须为非负数字' }, { status: 400 });
    }
    map[model] = { inputPer1M, outputPer1M };
  }

  writeCustomPricingMap(map);
  return NextResponse.json({ ok: true, customPricing: map });
}
