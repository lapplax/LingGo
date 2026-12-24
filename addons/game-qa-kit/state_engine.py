#!/usr/bin/env python3
"""
数据驱动的通用手游状态机引擎 (LingGo Addon: game-qa-kit)
- 读取 profile.json 与 states.json（关键词规则配置）
- 强制复用 pending_<serial>.json 未决输入锁与点击前后双截屏留证
- 换游戏无需重写状态机逻辑，仅替换配置文件即可
"""

from __future__ import annotations

import json
import os
import subprocess
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any

_TAP_DONE_PREFIX = "__LINGGO_TAP_DONE__"


@dataclass
class OcrBox:
    text: str
    confidence: float
    cx: int
    cy: int


def load_json(path: Path) -> dict[str, Any]:
    with path.open("r", encoding="utf-8") as f:
        return json.load(f)


def match_keywords(boxes: list[OcrBox], keywords: list[str], *, min_conf: float = 0.25) -> OcrBox | None:
    lowered = [k.lower() for k in keywords]
    for box in boxes:
        if box.confidence < min_conf:
            continue
        t = box.text.lower()
        if any(k in t for k in lowered):
            return box
    return None


def classify_by_rules(
    boxes: list[OcrBox],
    rules: list[dict[str, Any]],
) -> dict[str, Any]:
    """
    按 states.json 中优先级顺序匹配页面状态。
    每条 rule 支持：
      - name: 状态名（如 LOGIN_REMINDER_POPUP / SERVER_SELECT / GM_PANEL / MAIN_CITY）
      - all_groups: 二维关键词数组，每个子数组至少命中 1 个关键词
      - any_keywords: 一维关键词数组，命中任意 1 个即成立
      - target_keywords: 可选，提取推荐点击目标坐标
    """
    for rule in rules:
        all_groups = rule.get("all_groups") or []
        any_kw = rule.get("any_keywords") or []

        groups_ok = all(match_keywords(boxes, grp) is not None for grp in all_groups) if all_groups else True
        any_ok = (match_keywords(boxes, any_kw) is not None) if any_kw else True
        if not (all_groups or any_kw):
            continue
        if groups_ok and any_ok:
            target_box = match_keywords(boxes, rule.get("target_keywords") or [])
            return {
                "state": rule["name"],
                "confidence": float(rule.get("confidence", 0.9)),
                "summary": rule.get("summary") or f"命中状态规则 {rule['name']}",
                "suggested_target": (
                    {"text": target_box.text, "x": target_box.cx, "y": target_box.cy}
                    if target_box
                    else None
                ),
            }

    return {
        "state": "UNKNOWN",
        "confidence": 0.0,
        "summary": "未命中已知状态规则",
        "suggested_target": None,
    }


class GuardedDeviceRunner:
    """带 pending_<serial>.json 锁与点击前后双截屏留证的通用 ADB 执行器。"""

    def __init__(self, profile: dict[str, Any], frames_dir: Path, evidence_dir: Path):
        dev = profile.get("device", {})
        self.adb_bin = str(dev.get("adb_bin", "/Applications/BlueStacks.app/Contents/MacOS/hd-adb"))
        self.serial = str(dev.get("serial", "emulator-5554"))
        res = dev.get("expected_resolution") or [1920, 1080]
        self.width, self.height = int(res[0]), int(res[1])
        self.safety = profile.get("safety", {})
        self.frames_dir = frames_dir
        self.evidence_dir = evidence_dir
        self.pending_path = frames_dir / f"pending_{self.serial}.json"
        self.latest_frame_path = frames_dir / f"latest_{self.serial}.png"
        self.frames_dir.mkdir(parents=True, exist_ok=True)
        self.evidence_dir.mkdir(parents=True, exist_ok=True)
        self._shell_proc: subprocess.Popen[str] | None = None

    def _adb(self, *args: str, binary: bool = False) -> subprocess.CompletedProcess[Any]:
        return subprocess.run([self.adb_bin, "-s", self.serial, *args], capture_output=True, text=not binary)

    def _close_shell(self) -> None:
        proc = self._shell_proc
        self._shell_proc = None
        if proc is None:
            return
        try:
            if proc.stdin is not None:
                proc.stdin.close()
        except OSError:
            pass
        try:
            if proc.poll() is None:
                proc.terminate()
                proc.wait(timeout=1.0)
        except Exception:
            try:
                proc.kill()
            except Exception:
                pass

    def close(self) -> None:
        self._close_shell()

    def __enter__(self) -> GuardedDeviceRunner:
        return self

    def __exit__(self, *args: Any) -> None:
        self.close()

    def _ensure_shell(self) -> subprocess.Popen[str] | None:
        if self._shell_proc is not None and self._shell_proc.poll() is None:
            return self._shell_proc
        self._close_shell()
        try:
            self._shell_proc = subprocess.Popen(
                [self.adb_bin, "-s", self.serial, "shell"],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                bufsize=1,
            )
            return self._shell_proc
        except OSError:
            self._shell_proc = None
            return None

    def _tap_via_shell(self, x: int, y: int) -> bool:
        proc = self._ensure_shell()
        if proc is None or proc.stdin is None or proc.stdout is None:
            return False
        try:
            proc.stdin.write(f"input tap {int(x)} {int(y)}; echo {_TAP_DONE_PREFIX}$?\n")
            proc.stdin.flush()
            while True:
                line = proc.stdout.readline()
                if not line:
                    self._close_shell()
                    return False
                stripped = line.strip()
                if stripped.startswith(_TAP_DONE_PREFIX):
                    rc_str = stripped[len(_TAP_DONE_PREFIX):]
                    if rc_str == "0":
                        return True
                    self._close_shell()
                    return False
        except OSError:
            self._close_shell()
            return False

    def capture(self, save_to: Path | None = None) -> Path:
        proc = self._adb("exec-out", "screencap", "-p", binary=True)
        if proc.returncode != 0 or not proc.stdout.startswith(b"\x89PNG"):
            raise RuntimeError(f"ADB screencap failed (rc={proc.returncode})")
        target = save_to or self.latest_frame_path
        target.write_bytes(proc.stdout)
        if target != self.latest_frame_path:
            tmp_latest = self.latest_frame_path.with_name(f".{self.latest_frame_path.name}.{os.getpid()}.tmp")
            try:
                tmp_latest.unlink(missing_ok=True)
                os.link(target, tmp_latest)
                os.replace(tmp_latest, self.latest_frame_path)
            except OSError:
                tmp_latest.unlink(missing_ok=True)
                self.latest_frame_path.write_bytes(proc.stdout)
        return target

    def safe_tap(self, x: int, y: int, reason: str, *, wait_after: float = 0.8) -> dict[str, Any]:
        if not bool(self.safety.get("allow_input", False)):
            raise RuntimeError("safety.allow_input=false，已拦截输入")
        if self.pending_path.exists():
            raise RuntimeError(f"存在未决输入锁: {self.pending_path}")
        if not (0 <= x <= self.width and 0 <= y <= self.height):
            raise ValueError(f"坐标越界: ({x}, {y}) not in {self.width}x{self.height}")

        ts = int(time.time() * 1000)
        before_path = self.evidence_dir / f"tap_before_{ts}.png"
        after_path = self.evidence_dir / f"tap_after_{ts}.png"
        self.pending_path.write_text(
            json.dumps({"x": x, "y": y, "reason": reason, "ts": time.time()}, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        try:
            self.capture(before_path)
            if not self._tap_via_shell(x, y):
                proc = self._adb("shell", "input", "tap", str(x), str(y))
                if proc.returncode != 0:
                    raise RuntimeError(f"ADB tap failed: {proc.stderr.strip()}")
            time.sleep(wait_after)
            self.capture(after_path)
            return {
                "ok": True,
                "x": x,
                "y": y,
                "reason": reason,
                "before_frame": str(before_path),
                "after_frame": str(after_path),
            }
        finally:
            if self.pending_path.exists():
                self.pending_path.unlink()
