#!/usr/bin/env python3
"""
四级分层用例执行与证据留痕契约 (LingGo Addon: game-qa-kit)
- 统一定义 TIER_1 (纯 UI) / TIER_2 (GM 造数) / TIER_3 (配表日志) / TIER_4 (环境协同)
- 强制遵守 NEEDS_CLARIFY 规范：不强行判 PASS/FAIL，必须保留截图证据与观察事实
"""

from __future__ import annotations

import json
import time
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any, Literal

CaseTier = Literal["TIER_1", "TIER_2", "TIER_3", "TIER_4"]
CaseVerdict = Literal["PASS", "FAIL", "NEEDS_CLARIFY", "SKIPPED"]


@dataclass
class CaseExecutionEvidence:
    case_code: str
    title: str
    tier: CaseTier
    verdict: CaseVerdict
    reason: str
    evidence_images: list[str] = field(default_factory=list)
    toast_burst_images: list[str] = field(default_factory=list)
    net_exchanges: list[dict[str, Any]] = field(default_factory=list)
    clarify_note: str | None = None
    executed_at: int = field(default_factory=lambda: int(time.time()))

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def evaluate_case_verdict(
    *,
    case_code: str,
    title: str,
    tier: CaseTier,
    needs_clarify: bool,
    passed: bool,
    reason: str,
    evidence_images: list[str],
    toast_burst_images: list[str] | None = None,
    net_exchanges: list[dict[str, Any]] | None = None,
    clarify_note: str | None = None,
) -> CaseExecutionEvidence:
    """统一裁决函数：遇到 needs_clarify 用例时强制保留证据并标记 NEEDS_CLARIFY。"""
    verdict: CaseVerdict = "NEEDS_CLARIFY" if needs_clarify else ("PASS" if passed else "FAIL")
    return CaseExecutionEvidence(
        case_code=case_code,
        title=title,
        tier=tier,
        verdict=verdict,
        reason=reason,
        evidence_images=evidence_images,
        toast_burst_images=toast_burst_images or [],
        net_exchanges=net_exchanges or [],
        clarify_note=clarify_note if needs_clarify else None,
    )


def write_execution_report(
    output_dir: Path,
    adapter: str,
    results: list[CaseExecutionEvidence],
    *,
    meta: dict[str, Any] | None = None,
) -> Path:
    output_dir.mkdir(parents=True, exist_ok=True)
    ts = int(time.time())
    summary = {
        "total": len(results),
        "pass": sum(1 for r in results if r.verdict == "PASS"),
        "fail": sum(1 for r in results if r.verdict == "FAIL"),
        "needs_clarify": sum(1 for r in results if r.verdict == "NEEDS_CLARIFY"),
        "skipped": sum(1 for r in results if r.verdict == "SKIPPED"),
    }
    payload = {
        "adapter": adapter,
        "timestamp": ts,
        "summary": summary,
        "meta": meta or {},
        "results": [r.to_dict() for r in results],
    }
    report_path = output_dir / f"qa_report_{adapter}_{ts}.json"
    report_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return report_path
