#!/usr/bin/env python3
"""
LingGo 点阵 Logo 确定性制作工具（sample / eval / emit）

用法示例：
  python3 scripts/dot-logo-tool.py sample ui/assets/logo-mark.png --grids 15,19,21,23 --out-dir /tmp/dot-sample
  python3 scripts/dot-logo-tool.py eval ui/assets/logo-mark.png /tmp/dot-sample/grid_23.txt --out /tmp/eval.png
  python3 scripts/dot-logo-tool.py emit /tmp/dot-sample/grid_23.txt --svg out.svg --tsx OutLogo.tsx --name BrandDotLogo
"""

from __future__ import annotations

import argparse
import json
import math
import os
import re
import sys
from pathlib import Path
from typing import Any


def parse_int_list(raw: str) -> list[int]:
    vals: list[int] = []
    for part in raw.split(","):
        part = part.strip()
        if not part:
            continue
        v = int(part)
        if v < 5 or v > 64:
            raise ValueError(f"网格阶数 N 必须在 5..64 之间，收到: {v}")
        vals.append(v)
    if not vals:
        raise ValueError("--grids 不能为空")
    return vals


def parse_crop(raw: str | None) -> tuple[int, int, int, int] | None:
    if not raw:
        return None
    parts = [int(p.strip()) for p in raw.split(",")]
    if len(parts) != 4:
        raise ValueError(f"--crop 格式应为 x0,y0,x1,y1，收到: {raw}")
    x0, y0, x1, y1 = parts
    if x1 <= x0 or y1 <= y0:
        raise ValueError(f"--crop 无效边界: {parts}")
    return x0, y0, x1, y1


def default_pad_for_n(n: int) -> float:
    if n <= 13:
        return 12.5
    if n <= 17:
        return 10.0
    if n <= 19:
        return 9.5
    if n <= 21:
        return 9.2
    return 8.8


def default_unlit_ratio_for_n(n: int) -> float:
    if n <= 15:
        return 0.175
    if n <= 19:
        return 0.155
    return 0.15


def resolve_geometry(
    n: int,
    pad: float | None = None,
    lit_ratio: float = 0.425,
    unlit_ratio: float | None = None,
) -> dict[str, float]:
    actual_pad = default_pad_for_n(n) if pad is None else float(pad)
    actual_unlit_ratio = (
        default_unlit_ratio_for_n(n) if unlit_ratio is None else float(unlit_ratio)
    )
    step = (100.0 - 2.0 * actual_pad) / (n - 1)
    r_lit = round(step * lit_ratio, 2)
    r_unlit = round(step * actual_unlit_ratio, 2)
    return {
        "n": n,
        "pad": actual_pad,
        "step": step,
        "lit_ratio": lit_ratio,
        "unlit_ratio": actual_unlit_ratio,
        "r_lit": r_lit,
        "r_unlit": r_unlit,
    }


def load_matrix(path: Path) -> list[str]:
    if not path.exists():
        raise FileNotFoundError(f"找不到矩阵文件: {path}")
    text = path.read_text(encoding="utf-8")

    # 支持直接从包含 DOT_MATRIX / B_MATRIX 字符串数组的 .tsx 文件中提取矩阵
    if path.suffix.lower() in {".tsx", ".ts", ".jsx", ".js"}:
        quoted = re.findall(r'"([.#]{5,})"', text)
        if not quoted:
            raise ValueError(f"未能从 TSX/TS 文件中提取到由 '.' 和 '#' 组成的矩阵行: {path}")
        rows = quoted
    else:
        rows = []
        for raw_line in text.splitlines():
            line = raw_line.strip()
            if not line or line.startswith("//") or line.startswith(";"):
                continue
            rows.append(line)

    if not rows:
        raise ValueError(f"矩阵为空: {path}")
    n = len(rows)
    if n < 5:
        raise ValueError(f"矩阵行数过少 ({n})，至少需要 5 行")
    for idx, row in enumerate(rows):
        if len(row) != n:
            raise ValueError(
                f"矩阵必须为 N×N 方阵（总行数 {n}，第 {idx + 1} 行长度为 {len(row)}）"
            )
        bad = set(row) - {".", "#"}
        if bad:
            raise ValueError(
                f"第 {idx + 1} 行包含非法字符 {sorted(bad)}，仅允许 '.' 与 '#'"
            )
    return rows


def matrix_bbox_and_counts(rows: list[str]) -> dict[str, Any]:
    n = len(rows)
    lit_coords = [
        (gx, gy)
        for gy, row in enumerate(rows)
        for gx, ch in enumerate(row)
        if ch == "#"
    ]
    if not lit_coords:
        raise ValueError("矩阵中没有亮起像素 '#'")
    xs = [c[0] for c in lit_coords]
    ys = [c[1] for c in lit_coords]
    x0, x1 = min(xs), max(xs)
    y0, y1 = min(ys), max(ys)
    w = x1 - x0 + 1
    h = y1 - y0 + 1
    return {
        "n": n,
        "lit_count": len(lit_coords),
        "unlit_count": n * n - len(lit_coords),
        "bbox": {"x0": x0, "y0": y0, "x1": x1, "y1": y1, "w": w, "h": h},
        "aspect": round(w / h, 4),
        "margins": {
            "left": x0,
            "right": n - 1 - x1,
            "top": y0,
            "bottom": n - 1 - y1,
        },
    }


def fmt_num(val: float) -> str:
    s = f"{round(val, 2)}"
    if "." in s:
        s = s.rstrip("0")
        if s.endswith("."):
            s += "0"
    return s


def build_svg(
    rows: list[str],
    geom: dict[str, float],
    lit_color: str,
    unlit_color: str,
) -> str:
    n = len(rows)
    pad = geom["pad"]
    step = geom["step"]
    r_lit = fmt_num(geom["r_lit"])
    r_unlit = fmt_num(geom["r_unlit"])

    unlit_circles: list[str] = []
    lit_circles: list[str] = []
    for gy, row in enumerate(rows):
        cy = fmt_num(pad + gy * step)
        for gx, ch in enumerate(row):
            cx = fmt_num(pad + gx * step)
            if ch == "#":
                lit_circles.append(f'    <circle cx="{cx}" cy="{cy}" r="{r_lit}" />')
            else:
                unlit_circles.append(f'    <circle cx="{cx}" cy="{cy}" r="{r_unlit}" />')

    lines = [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100" fill="none">',
        '  <rect x="3.125" y="3.125" width="93.75" height="93.75" rx="21.875" fill="#141413" stroke="#2e2e2b" stroke-width="4.6875" />',
        "",
        f"  <!-- {n}x{n} 微暗底纹点阵 -->",
        f'  <g fill="{unlit_color}">',
        *unlit_circles,
        "  </g>",
        "",
        f"  <!-- {n}x{n} 品牌主体亮白点阵 -->",
        f'  <g fill="{lit_color}">',
        *lit_circles,
        "  </g>",
        "</svg>",
        "",
    ]
    return "\n".join(lines)


def build_tsx(
    rows: list[str],
    geom: dict[str, float],
    name: str,
    label: str,
    lit_color: str,
    unlit_color: str,
    gold_color: str,
    default_class: str,
) -> str:
    if not re.match(r"^[A-Z][A-Za-z0-9]*$", name):
        raise ValueError(f"--name 必须是合法的 PascalCase React 组件名，收到: {name}")
    n = len(rows)
    matrix_lines = "\n".join(f'  "{row}",' for row in rows)
    props_name = f"{name}Props"
    label_escaped = label.replace('"', '\\"')
    default_class_escaped = default_class.replace('"', '\\"')

    return f'''"use client";

import React from "react";

/**
 * {n}×{n} 极简黑白点阵品牌标识组件（由 scripts/dot-logo-tool.py 生成）
 * - 对齐 LingGoMark 视觉语言：#141413 深炭底、#2e2e2b 描边、{lit_color} 亮白点、{unlit_color} 微暗底纹点
 * - 零 Mantine 依赖，支持 framed / unframed 浅深自适应与 accent 切换
 */
const B_MATRIX: readonly string[] = [
{matrix_lines}
];

const N = B_MATRIX.length;
const INNER_PAD = {geom["pad"]};
const GRID_STEP = (100 - INNER_PAD * 2) / (N - 1); // {geom["step"]:.5f}
const R_LIT = {geom["r_lit"]}; // step * {geom["lit_ratio"]}
const R_UNLIT = {geom["r_unlit"]}; // step * {geom["unlit_ratio"]}

interface DotCoord {{
  cx: number;
  cy: number;
}}

const LIT_DOTS: readonly DotCoord[] = [];
const UNLIT_DOTS: readonly DotCoord[] = [];

{{
  const lit: DotCoord[] = [];
  const unlit: DotCoord[] = [];

  for (let gy = 0; gy < N; gy += 1) {{
    const cy = Math.round((INNER_PAD + gy * GRID_STEP) * 100) / 100;
    const row = B_MATRIX[gy];
    for (let gx = 0; gx < row.length; gx += 1) {{
      const cx = Math.round((INNER_PAD + gx * GRID_STEP) * 100) / 100;
      if (row[gx] === "#") {{
        lit.push({{ cx, cy }});
      }} else {{
        unlit.push({{ cx, cy }});
      }}
    }}
  }}

  (LIT_DOTS as DotCoord[]).push(...lit);
  (UNLIT_DOTS as DotCoord[]).push(...unlit);
}}

export interface {props_name} {{
  className?: string;
  framed?: boolean;
  accent?: "mono" | "gold";
  label?: string;
}}

export default function {name}({{
  className = "{default_class_escaped}",
  framed = true,
  accent = "mono",
  label = "{label_escaped}",
}}: {props_name}) {{
  const isGold = accent === "gold";
  const litFill = isGold ? "{gold_color}" : "var(--bbg-text, #171716)";
  const unlitFill =
    isGold && framed ? "{unlit_color}" : "var(--bbg-border, #d4d4d1)";
  const frameFill = isGold ? "#141413" : "var(--bbg-surface, #ffffff)";
  const frameStroke = isGold ? "#2e2e2b" : "var(--bbg-border, #e5e5e2)";

  return (
    <svg
      viewBox="0 0 100 100"
      fill="none"
      role="img"
      aria-label={{label}}
      className={{className}}
    >
      {{framed && (
        <rect
          x="3.125"
          y="3.125"
          width="93.75"
          height="93.75"
          rx="21.875"
          fill={{frameFill}}
          stroke={{frameStroke}}
          strokeWidth="4.6875"
        />
      )}}

      <g fill={{unlitFill}}>
        {{UNLIT_DOTS.map((dot, idx) => (
          <circle key={{idx}} cx={{dot.cx}} cy={{dot.cy}} r={{R_UNLIT}} />
        ))}}
      </g>

      <g fill={{litFill}}>
        {{LIT_DOTS.map((dot, idx) => (
          <circle key={{idx}} cx={{dot.cx}} cy={{dot.cy}} r={{R_LIT}} />
        ))}}
      </g>
    </svg>
  );
}}
'''


def _require_imaging():
    try:
        import numpy as np
        from PIL import Image, ImageDraw
    except ImportError as exc:
        raise RuntimeError(
            f"sample/eval 子命令需要 Pillow 和 numpy（当前缺失: {exc}）"
        ) from exc
    return np, Image, ImageDraw


def extract_foreground(
    src_path: Path,
    mode: str,
    alpha_threshold: int,
    lum_threshold: int | None,
    crop: tuple[int, int, int, int] | None,
):
    np, Image, _ = _require_imaging()
    if not src_path.exists():
        raise FileNotFoundError(f"找不到输入图片: {src_path}")
    if src_path.suffix.lower() == ".svg":
        raise ValueError(
            f"暂不支持直接读取 SVG 文件（{src_path.name}），请先栅格化为高分辨率 PNG（建议 ≥ 256×256）后再运行 sample/eval"
        )

    im = Image.open(src_path).convert("RGBA")
    arr = np.array(im)
    h, w, _ = arr.shape
    r, g, b, a = arr[:, :, 0], arr[:, :, 1], arr[:, :, 2], arr[:, :, 3]
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    is_opaque = a > alpha_threshold

    if mode == "dark":
        lt = 110 if lum_threshold is None else lum_threshold
        mask = is_opaque & (lum < lt)
    elif mode == "light":
        lt = 145 if lum_threshold is None else lum_threshold
        mask = is_opaque & (lum > lt)
    elif mode == "alpha":
        mask = is_opaque
    else:
        raise ValueError(f"不支持的 --mode: {mode}")

    if crop is not None:
        cx0, cy0, cx1, cy1 = crop
        crop_mask = np.zeros_like(mask, dtype=bool)
        crop_mask[max(0, cy0) : min(h, cy1 + 1), max(0, cx0) : min(w, cx1 + 1)] = True
        mask = mask & crop_mask

    ys, xs = np.where(mask)
    if len(xs) == 0 or len(ys) == 0:
        raise ValueError(
            f"未能提取到任何前景像素（mode={mode}, alpha_threshold={alpha_threshold}, lum_threshold={lum_threshold}）"
        )

    x0, x1 = int(xs.min()), int(xs.max())
    y0, y1 = int(ys.min()), int(ys.max())
    tight = mask[y0 : y1 + 1, x0 : x1 + 1]
    return im, mask, tight, (x0, y0, x1, y1)


def detect_slit_hints(tight_mask) -> dict[str, list[dict[str, Any]]]:
    """扫描横向/纵向投影中的窄低谷，辅助人工识别 1-3px 级细缝位置。"""
    np, _, _ = _require_imaging()
    h, w = tight_mask.shape

    def scan_axis(profile, length: int) -> list[dict[str, Any]]:
        hints: list[dict[str, Any]] = []
        # 局部均值明显低于两侧邻居的低谷视为潜在细缝
        vals = profile.astype(float)
        i = 1
        while i < length - 1:
            left_max = float(vals[max(0, i - 3) : i].max())
            right_max = float(vals[i + 1 : min(length, i + 4)].max())
            # 当前列/行密度不超过 0.55 且明显低于两侧笔画峰值
            if vals[i] <= 0.55 and min(left_max, right_max) - vals[i] >= 0.25:
                start = i
                while (
                    i + 1 < length - 1
                    and vals[i + 1] <= 0.55
                    and min(left_max, float(vals[i + 2 : min(length, i + 5)].max())) - vals[i + 1] >= 0.20
                ):
                    i += 1
                end = i
                width_px = end - start + 1
                if width_px <= max(4, round(length * 0.12)):
                    center = (start + end) / 2.0
                    hints.append(
                        {
                            "start_px": start,
                            "end_px": end,
                            "width_px": width_px,
                            "rel": round(center / max(length - 1, 1), 3),
                            "min_density": round(float(vals[start : end + 1].min()), 3),
                        }
                    )
            i += 1
        return hints

    col_density = tight_mask.mean(axis=0)
    row_density = tight_mask.mean(axis=1)
    return {
        "vertical_slits": scan_axis(col_density, w),
        "horizontal_slits": scan_axis(row_density, h),
    }


def eval_matrix_against_mask(rows: list[str], orig_tight) -> dict[str, Any]:
    np, Image, _ = _require_imaging()
    info = matrix_bbox_and_counts(rows)
    m = np.array([[c == "#" for c in row] for row in rows], dtype=bool)
    b = info["bbox"]
    mb = m[b["y0"] : b["y1"] + 1, b["x0"] : b["x1"] + 1]

    def to_canvas(mask_arr, target_h: int = 200):
        mh, mw = mask_arr.shape
        tw = max(1, round(mw * target_h / mh))
        canvas_w = max(240, tw + 40)
        canvas_h = max(240, target_h + 40)
        resized = (
            np.array(
                Image.fromarray((mask_arr.astype(np.uint8) * 255)).resize(
                    (tw, target_h), Image.Resampling.NEAREST
                )
            )
            > 127
        )
        canvas = np.zeros((canvas_h, canvas_w), dtype=bool)
        cy0 = (canvas_h - target_h) // 2
        cx0 = (canvas_w - tw) // 2
        canvas[cy0 : cy0 + target_h, cx0 : cx0 + tw] = resized
        return canvas

    co = to_canvas(orig_tight)
    cm = to_canvas(mb)
    if co.shape != cm.shape:
        w = max(co.shape[1], cm.shape[1])
        h = max(co.shape[0], cm.shape[0])

        def pad_center(c):
            out = np.zeros((h, w), dtype=bool)
            y0 = (h - c.shape[0]) // 2
            x0 = (w - c.shape[1]) // 2
            out[y0 : y0 + c.shape[0], x0 : x0 + c.shape[1]] = c
            return out

        co = pad_center(co)
        cm = pad_center(cm)

    best_iou = 0.0
    best_dice = 0.0
    best_dx = 0
    for dx in range(-14, 15):
        shifted = np.roll(cm, dx, axis=1)
        inter = int(np.logical_and(co, shifted).sum())
        union = int(np.logical_or(co, shifted).sum())
        iou = inter / union if union > 0 else 0.0
        denom = int(co.sum() + shifted.sum())
        dice = (2.0 * inter / denom) if denom > 0 else 0.0
        if iou > best_iou:
            best_iou = iou
            best_dice = dice
            best_dx = dx

    oh, ow = orig_tight.shape
    orig_aspect = round(ow / oh, 4)
    return {
        **info,
        "orig_bbox": {"w": int(ow), "h": int(oh), "aspect": orig_aspect},
        "aspect_delta": round(abs(info["aspect"] - orig_aspect), 4),
        "iou": round(best_iou * 100.0, 1),
        "dice": round(best_dice * 100.0, 1),
        "best_dx": best_dx,
    }


def sample_grid(
    full_mask,
    bbox: tuple[int, int, int, int],
    n: int,
    margin_cells: float,
    threshold: float,
    preserve_slits: bool = True,
) -> list[str]:
    np, _, _ = _require_imaging()
    h, w = full_mask.shape
    x0, y0, x1, y1 = bbox
    bw = x1 - x0 + 1.0
    bh = y1 - y0 + 1.0

    usable = n - 2.0 * margin_cells
    if usable <= 1.0:
        raise ValueError(f"--margin ({margin_cells}) 相对于网格 {n} 过大")

    scale = max(bw, bh) / usable
    b_cols = bw / scale
    b_rows = bh / scale
    x_start = (n - 1) / 2.0 - (b_cols - 1) / 2.0
    y_start = (n - 1) / 2.0 - (b_rows - 1) / 2.0

    v_slit = np.zeros((h, w), dtype=bool)
    h_slit = np.zeros((h, w), dtype=bool)
    best_dx = 0.0
    best_dy = 0.0

    if preserve_slits:
        max_gap = max(2, int(round(scale * 1.15)))
        min_len = max(3, int(math.ceil(scale * 1.5)))
        v_raw = np.zeros((h, w), dtype=bool)
        h_raw = np.zeros((h, w), dtype=bool)
        for y in range(y0, y1 + 1):
            x = x0
            while x <= x1:
                if not full_mask[y, x]:
                    xs = x
                    while x <= x1 and not full_mask[y, x]:
                        x += 1
                    xe = x - 1
                    if xs > x0 and xe < x1 and full_mask[y, xs - 1] and full_mask[y, xe + 1] and (xe - xs + 1) <= max_gap:
                        v_raw[y, xs : xe + 1] = True
                else:
                    x += 1
        for x in range(x0, x1 + 1):
            y = y0
            while y <= y1:
                if not full_mask[y, x]:
                    ys = y
                    while y <= y1 and not full_mask[y, x]:
                        y += 1
                    ye = y - 1
                    if ys > y0 and ye < y1 and full_mask[ys - 1, x] and full_mask[ye + 1, x] and (ye - ys + 1) <= max_gap:
                        h_raw[ys : ye + 1, x] = True
                else:
                    y += 1
        for x in range(x0, x1 + 1):
            y = y0
            while y <= y1:
                if v_raw[y, x]:
                    ys = y
                    while y <= y1 and v_raw[y, x]:
                        y += 1
                    if (y - ys) >= min_len:
                        v_slit[ys:y, x] = True
                else:
                    y += 1
        for y in range(y0, y1 + 1):
            x = x0
            while x <= x1:
                if h_raw[y, x]:
                    xs = x
                    while x <= x1 and h_raw[y, x]:
                        x += 1
                    if (x - xs) >= min_len:
                        h_slit[y, xs:x] = True
                else:
                    x += 1

        shifts = [(-0.25 + 0.125 * i) * scale for i in range(5)]
        best_score_x = -1e9
        for dx in shifts:
            sc = 0.0
            for gy in range(n):
                iyc = int(round(y0 + (gy - y_start) * scale))
                if not (0 <= iyc < h):
                    continue
                for gx in range(n):
                    ixc = int(round(x0 + (gx - x_start) * scale + dx))
                    if 0 <= ixc < w and v_slit[iyc, ixc]:
                        sc += 1.0
            sc -= abs(dx / scale) * 0.5
            if sc > best_score_x:
                best_score_x, best_dx = sc, dx

        best_score_y = -1e9
        for dy in shifts:
            sc = 0.0
            for gy in range(n):
                iyc = int(round(y0 + (gy - y_start) * scale + dy))
                if not (0 <= iyc < h):
                    continue
                for gx in range(n):
                    ixc = int(round(x0 + (gx - x_start) * scale + best_dx))
                    if 0 <= ixc < w and h_slit[iyc, ixc]:
                        sc += 1.0
            sc -= abs(dy / scale) * 0.5
            if sc > best_score_y:
                best_score_y, best_dy = sc, dy

    # 二维高斯中心加权 7x7 采样核（sigma=0.28）：优先采样圆点中心，抑制相邻笔画边缘渗入小弯勾空腔
    gauss_sigma = 0.28
    gauss_w = [
        [
            math.exp(-((kx / 6.0 - 0.5) ** 2 + (ky / 6.0 - 0.5) ** 2) / (2.0 * gauss_sigma * gauss_sigma))
            for kx in range(7)
        ]
        for ky in range(7)
    ]
    gauss_sum = sum(sum(row_w) for row_w in gauss_w)

    rows: list[str] = []
    for gy in range(n):
        chars: list[str] = []
        sy_center = y0 + (gy - y_start) * scale + best_dy
        sy_vals = np.linspace(sy_center - 0.45 * scale, sy_center + 0.45 * scale, 7)
        for gx in range(n):
            sx_center = x0 + (gx - x_start) * scale + best_dx
            sx_vals = np.linspace(sx_center - 0.45 * scale, sx_center + 0.45 * scale, 7)
            w_hits = 0.0
            v_slit_rows = 0
            v_bg_rows = 0
            h_slit_cols = [False] * 7
            h_bg_cols = [False] * 7
            for ky, sy in enumerate(sy_vals):
                iy = int(round(sy))
                row_has_vslit = False
                row_has_bg = False
                for kx, sx in enumerate(sx_vals):
                    ix = int(round(sx))
                    if 0 <= iy < h and 0 <= ix < w:
                        if full_mask[iy, ix]:
                            w_hits += gauss_w[ky][kx]
                        elif preserve_slits:
                            if 1 <= kx <= 5:
                                row_has_bg = True
                            if 1 <= ky <= 5:
                                h_bg_cols[kx] = True
                        if preserve_slits:
                            if 1 <= kx <= 5 and v_slit[iy, ix]:
                                row_has_vslit = True
                            if 1 <= ky <= 5 and h_slit[iy, ix]:
                                h_slit_cols[kx] = True
                if row_has_vslit:
                    v_slit_rows += 1
                if row_has_bg:
                    v_bg_rows += 1
            on = (w_hits / gauss_sum) >= threshold
            if preserve_slits and on:
                if (v_slit_rows >= 2 and v_bg_rows >= 5) or (
                    sum(1 for v in h_slit_cols if v) >= 2 and sum(1 for v in h_bg_cols if v) >= 5
                ):
                    on = False
            chars.append("#" if on else ".")
        rows.append("".join(chars))
    return rows


def render_linggo_mark(size_px: int):
    _, Image, ImageDraw = _require_imaging()
    ss = max(size_px * 8, 512)
    img = Image.new("RGBA", (ss, ss), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    s = ss / 32.0
    draw.rounded_rectangle(
        [1 * s, 1 * s, 31 * s, 31 * s],
        radius=7 * s,
        fill=(20, 20, 19, 255),
        outline=(46, 46, 43, 255),
        width=max(2, round(1.5 * s)),
    )
    for cx, cy in [
        (6.8, 6.8),
        (25.2, 6.8),
        (11.4, 11.4),
        (16, 11.4),
        (20.6, 11.4),
        (25.2, 11.4),
        (11.4, 16),
        (25.2, 16),
        (11.4, 20.6),
        (16, 20.6),
        (20.6, 20.6),
        (25.2, 20.6),
        (6.8, 25.2),
        (25.2, 25.2),
    ]:
        r = 0.85 * s
        draw.ellipse(
            [cx * s - r, cy * s - r, cx * s + r, cy * s + r], fill=(58, 58, 54, 255)
        )
    for cx, cy, rr in [
        (21, 6.8, 2.1),
        (16, 6.8, 2.1),
        (11, 6.8, 2.1),
        (6.8, 11.2, 2.1),
        (6.8, 16, 2.1),
        (6.8, 20.8, 2.1),
        (11, 25.2, 2.1),
        (16, 25.2, 2.1),
        (21, 25.2, 2.1),
        (17.6, 16, 2.75),
    ]:
        r = rr * s
        draw.ellipse(
            [cx * s - r, cy * s - r, cx * s + r, cy * s + r], fill=(245, 245, 243, 255)
        )
    return img.resize((size_px, size_px), Image.Resampling.LANCZOS)


def render_dot_icon(
    rows: list[str],
    geom: dict[str, float],
    size_px: int,
    lit_rgb: tuple[int, int, int] = (245, 245, 243),
    unlit_rgb: tuple[int, int, int] = (48, 48, 45),
):
    _, Image, ImageDraw = _require_imaging()
    n = len(rows)
    ss = max(size_px * 8, 512)
    img = Image.new("RGBA", (ss, ss), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    s = ss / 100.0
    draw.rounded_rectangle(
        [3.125 * s, 3.125 * s, 96.875 * s, 96.875 * s],
        radius=21.875 * s,
        fill=(20, 20, 19, 255),
        outline=(46, 46, 43, 255),
        width=max(2, round(4.6875 * s)),
    )
    pad = geom["pad"]
    step = geom["step"]
    rl = geom["r_lit"] * s
    ru = geom["r_unlit"] * s
    for gy, row in enumerate(rows):
        cy = (pad + gy * step) * s
        for gx, ch in enumerate(row):
            cx = (pad + gx * step) * s
            if ch == "#":
                draw.ellipse(
                    [cx - rl, cy - rl, cx + rl, cy + rl], fill=(*lit_rgb, 255)
                )
            else:
                draw.ellipse(
                    [cx - ru, cy - ru, cx + ru, cy + ru], fill=(*unlit_rgb, 255)
                )
    return img.resize((size_px, size_px), Image.Resampling.LANCZOS)


def render_preview_sheet(
    src_im,
    entries: list[tuple[str, list[str], dict[str, float]]],
    out_path: Path,
) -> None:
    _, Image, ImageDraw = _require_imaging()
    sizes = [128, 64, 40, 36]
    row_h = 168
    sheet_h = 170 + len(entries) * row_h
    sheet = Image.new("RGBA", (1560, sheet_h), (242, 242, 239, 255))
    sdraw = ImageDraw.Draw(sheet)

    sdraw.text((20, 46), "LingGoMark (Light)\n+ Original (Dark)", fill=(20, 20, 20, 255))
    for idx_sz, sz in enumerate(sizes):
        x0 = 260 + idx_sz * 165
        mark = render_linggo_mark(sz)
        sdraw.rectangle(
            [x0 - 8, 14, x0 + sz + 8, 14 + sz + 8],
            fill=(250, 250, 249, 255),
            outline=(220, 220, 216, 255),
        )
        sheet.alpha_composite(mark, (x0, 18))

        x1 = x0 + 640
        orig_resized = src_im.resize((sz, sz), Image.Resampling.LANCZOS)
        sdraw.rectangle(
            [x1 - 8, 14, x1 + sz + 8, 14 + sz + 8],
            fill=(20, 20, 19, 255),
        )
        sheet.alpha_composite(orig_resized, (x1, 18))

    for r_idx, (label, rows, geom) in enumerate(entries):
        y0 = 175 + r_idx * row_h
        sdraw.text((20, y0 + 36), label, fill=(20, 20, 20, 255))
        for idx_sz, sz in enumerate(sizes):
            x0 = 260 + idx_sz * 165
            icon = render_dot_icon(rows, geom, sz)
            sdraw.rectangle(
                [x0 - 8, y0 - 8, x0 + sz + 8, y0 + sz + 8],
                fill=(250, 250, 249, 255),
                outline=(220, 220, 216, 255),
            )
            sheet.alpha_composite(icon, (x0, y0))

            x1 = x0 + 640
            sdraw.rectangle(
                [x1 - 8, y0 - 8, x1 + sz + 8, y0 + sz + 8],
                fill=(16, 16, 15, 255),
            )
            sheet.alpha_composite(icon, (x1, y0))

    out_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path)


def cmd_sample(args: argparse.Namespace) -> dict[str, Any]:
    src_path = Path(args.input).resolve()
    out_dir = Path(args.out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    grids = parse_int_list(args.grids)
    crop = parse_crop(args.crop)
    src_im, full_mask, tight_mask, bbox = extract_foreground(
        src_path, args.mode, args.alpha_threshold, args.lum_threshold, crop
    )
    slits = detect_slit_hints(tight_mask)

    results: list[dict[str, Any]] = []
    preview_entries: list[tuple[str, list[str], dict[str, float]]] = []

    for n in grids:
        rows = sample_grid(full_mask, bbox, n, args.margin, args.threshold, preserve_slits=not args.no_preserve_slits)
        metrics = eval_matrix_against_mask(rows, tight_mask)
        geom = resolve_geometry(n, args.pad, args.lit_ratio, args.unlit_ratio)

        matrix_path = out_dir / f"grid_{n}.txt"
        matrix_path.write_text("\n".join(rows) + "\n", encoding="utf-8")

        label = f"{n}x{n}\nIoU {metrics['iou']}%\nDice {metrics['dice']}%"
        preview_entries.append((label, rows, geom))
        results.append(
            {
                "n": n,
                "matrix_file": str(matrix_path),
                "metrics": metrics,
                "geometry": geom,
            }
        )

    preview_path = out_dir / "preview_sample.png"
    render_preview_sheet(src_im, preview_entries, preview_path)

    return {
        "command": "sample",
        "input": str(src_path),
        "mode": args.mode,
        "source_size": {"w": src_im.width, "h": src_im.height},
        "source_bbox": {
            "x0": bbox[0],
            "y0": bbox[1],
            "x1": bbox[2],
            "y1": bbox[3],
            "w": bbox[2] - bbox[0] + 1,
            "h": bbox[3] - bbox[1] + 1,
            "aspect": round((bbox[2] - bbox[0] + 1) / (bbox[3] - bbox[1] + 1), 4),
        },
        "slit_hints": slits,
        "grids": results,
        "preview": str(preview_path),
    }


def cmd_eval(args: argparse.Namespace) -> dict[str, Any]:
    src_path = Path(args.input).resolve()
    matrix_path = Path(args.matrix).resolve()
    crop = parse_crop(args.crop)

    src_im, _, tight_mask, bbox = extract_foreground(
        src_path, args.mode, args.alpha_threshold, args.lum_threshold, crop
    )
    rows = load_matrix(matrix_path)
    metrics = eval_matrix_against_mask(rows, tight_mask)
    geom = resolve_geometry(len(rows), args.pad, args.lit_ratio, args.unlit_ratio)

    preview_out: str | None = None
    if args.out:
        out_path = Path(args.out).resolve()
        label = (
            f"{len(rows)}x{len(rows)} Eval\n"
            f"IoU {metrics['iou']}%\n"
            f"Dice {metrics['dice']}%\n"
            f"bbox {metrics['bbox']['w']}x{metrics['bbox']['h']}"
        )
        render_preview_sheet(src_im, [(label, rows, geom)], out_path)
        preview_out = str(out_path)

    return {
        "command": "eval",
        "input": str(src_path),
        "matrix": str(matrix_path),
        "source_bbox": {
            "x0": bbox[0],
            "y0": bbox[1],
            "x1": bbox[2],
            "y1": bbox[3],
            "w": bbox[2] - bbox[0] + 1,
            "h": bbox[3] - bbox[1] + 1,
        },
        "metrics": metrics,
        "geometry": geom,
        "preview": preview_out,
    }


def cmd_emit(args: argparse.Namespace) -> dict[str, Any]:
    if not args.svg and not args.tsx:
        raise ValueError("emit 至少需要指定 --svg 或 --tsx 之一")

    matrix_path = Path(args.matrix).resolve()
    rows = load_matrix(matrix_path)
    info = matrix_bbox_and_counts(rows)
    geom = resolve_geometry(len(rows), args.pad, args.lit_ratio, args.unlit_ratio)

    written: dict[str, str] = {}
    if args.svg:
        svg_path = Path(args.svg).resolve()
        svg_path.parent.mkdir(parents=True, exist_ok=True)
        svg_content = build_svg(rows, geom, args.lit_color, args.unlit_color)
        svg_path.write_text(svg_content, encoding="utf-8")
        written["svg"] = str(svg_path)

    if args.tsx:
        tsx_path = Path(args.tsx).resolve()
        tsx_path.parent.mkdir(parents=True, exist_ok=True)
        tsx_content = build_tsx(
            rows=rows,
            geom=geom,
            name=args.name,
            label=args.label,
            lit_color=args.lit_color,
            unlit_color=args.unlit_color,
            gold_color=args.gold_color,
            default_class=args.default_class,
        )
        tsx_path.write_text(tsx_content, encoding="utf-8")
        written["tsx"] = str(tsx_path)

    return {
        "command": "emit",
        "matrix": str(matrix_path),
        "info": info,
        "geometry": geom,
        "written": written,
    }


def print_human(payload: dict[str, Any]) -> None:
    cmd = payload["command"]
    if cmd == "sample":
        sb = payload["source_bbox"]
        print(
            f"[sample] 源图 {payload['source_size']['w']}x{payload['source_size']['h']} | "
            f"主体 BBox ({sb['x0']},{sb['y0']})..({sb['x1']},{sb['y1']}) = "
            f"{sb['w']}x{sb['h']} (宽高比 {sb['aspect']})"
        )
        v_slits = payload["slit_hints"]["vertical_slits"]
        h_slits = payload["slit_hints"]["horizontal_slits"]
        if v_slits:
            desc = ", ".join(
                f"x={s['start_px']}..{s['end_px']} ({s['width_px']}px, rel={s['rel']})"
                for s in v_slits
            )
            print(f"[slit-hints] 检测到潜在竖直细缝: {desc}")
        if h_slits:
            desc = ", ".join(
                f"y={s['start_px']}..{s['end_px']} ({s['width_px']}px, rel={s['rel']})"
                for s in h_slits
            )
            print(f"[slit-hints] 检测到潜在水平细缝: {desc}")
        for g in payload["grids"]:
            m = g["metrics"]
            b = m["bbox"]
            print(
                f"  - {g['n']}x{g['n']}: bbox={b['w']}x{b['h']} aspect={m['aspect']} "
                f"IoU={m['iou']}% Dice={m['dice']}% -> {g['matrix_file']}"
            )
        print(f"[preview] {payload['preview']}")
    elif cmd == "eval":
        m = payload["metrics"]
        b = m["bbox"]
        ob = m["orig_bbox"]
        mg = m["margins"]
        print(
            f"[eval] {m['n']}x{m['n']} | 亮点 {m['lit_count']} / 底纹 {m['unlit_count']} | "
            f"bbox={b['w']}x{b['h']} (aspect {m['aspect']} vs 源图 {ob['aspect']}, 差 {m['aspect_delta']})"
        )
        print(
            f"[eval] IoU={m['iou']}% | Dice={m['dice']}% | best_dx={m['best_dx']} | "
            f"留白 L={mg['left']} R={mg['right']} T={mg['top']} B={mg['bottom']}"
        )
        if payload["preview"]:
            print(f"[preview] {payload['preview']}")
    elif cmd == "emit":
        info = payload["info"]
        geom = payload["geometry"]
        print(
            f"[emit] {info['n']}x{info['n']} | 亮点 {info['lit_count']} / 底纹 {info['unlit_count']} | "
            f"pad={geom['pad']} r_lit={geom['r_lit']} r_unlit={geom['r_unlit']}"
        )
        for k, v in payload["written"].items():
            print(f"  -> {k}: {v}")


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="dot-logo-tool.py",
        description="LingGo 点阵 Logo 制作 CLI：面积采样（sample）、保真评估（eval）与 SVG/TSX 导出（emit）",
    )
    sub = parser.add_subparsers(dest="subcommand", required=True)

    # sample
    p_sample = sub.add_parser("sample", help="对输入 PNG 做真比例 7x7 面积采样并生成多阶预览图")
    p_sample.add_argument("input", help="源图标 PNG 路径")
    p_sample.add_argument("--grids", default="15,19,21,23", help="候选网格阶数列表（默认 15,19,21,23）")
    p_sample.add_argument("--mode", choices=["dark", "light", "alpha"], default="dark", help="前景提取模式（默认 dark）")
    p_sample.add_argument("--lum-threshold", type=int, default=None, help="亮度阈值（dark 默认 <110，light 默认 >145）")
    p_sample.add_argument("--alpha-threshold", type=int, default=100, help="透明度阈值（默认 >100）")
    p_sample.add_argument("--threshold", type=float, default=0.41, help="7x7 子格面积占比点亮阈值（默认 0.41）")
    p_sample.add_argument("--margin", type=float, default=1.0, help="外围留白格数（默认 1.0）")
    p_sample.add_argument("--no-preserve-slits", action="store_true", help="关闭内部窄缝自动保通与子像素对齐（回退原始 7x7 面积采样）")
    p_sample.add_argument("--crop", default=None, help="手动限定前景区域 x0,y0,x1,y1（例如去掉外圈只保留主体）")
    p_sample.add_argument("--pad", type=float, default=None, help="自定义 INNER_PAD（默认按 N 自动匹配 LingGo 规范）")
    p_sample.add_argument("--lit-ratio", type=float, default=0.425, help="亮点半径相对步长比例（默认 0.425）")
    p_sample.add_argument("--unlit-ratio", type=float, default=None, help="底纹点半径比例（默认按 N 自动）")
    p_sample.add_argument("--out-dir", required=True, help="输出目录（保存 grid_<N>.txt 与 preview_sample.png）")
    p_sample.add_argument("--json", action="store_true", help="以 JSON 格式输出结果")

    # eval
    p_eval = sub.add_parser("eval", help="评估手修 ASCII 矩阵（或 .tsx 矩阵）相对原图的保真度")
    p_eval.add_argument("input", help="源图标 PNG 路径")
    p_eval.add_argument("matrix", help="ASCII 矩阵 .txt 或含 B_MATRIX 的 .tsx 文件")
    p_eval.add_argument("--mode", choices=["dark", "light", "alpha"], default="dark", help="前景提取模式")
    p_eval.add_argument("--lum-threshold", type=int, default=None, help="亮度阈值")
    p_eval.add_argument("--alpha-threshold", type=int, default=100, help="透明度阈值")
    p_eval.add_argument("--crop", default=None, help="手动限定前景区域 x0,y0,x1,y1")
    p_eval.add_argument("--pad", type=float, default=None, help="预览用的 INNER_PAD")
    p_eval.add_argument("--lit-ratio", type=float, default=0.425, help="亮点半径比例")
    p_eval.add_argument("--unlit-ratio", type=float, default=None, help="底纹点半径比例")
    p_eval.add_argument("--out", default=None, help="可选：输出多尺寸浅深对照预览 PNG 路径")
    p_eval.add_argument("--json", action="store_true", help="以 JSON 格式输出结果")

    # emit
    p_emit = sub.add_parser("emit", help="从确认后的矩阵导出独立 SVG 与零 Mantine 依赖 React TSX 组件")
    p_emit.add_argument("matrix", help="ASCII 矩阵 .txt 或含 B_MATRIX 的 .tsx 文件")
    p_emit.add_argument("--svg", default=None, help="输出 SVG 文件路径")
    p_emit.add_argument("--tsx", default=None, help="输出 React TSX 文件路径")
    p_emit.add_argument("--name", default="BrandDotLogo", help="TSX 组件名（PascalCase，默认 BrandDotLogo）")
    p_emit.add_argument("--label", default="Brand Logo", help="TSX 默认 aria-label")
    p_emit.add_argument("--pad", type=float, default=None, help="自定义 INNER_PAD（默认按 N 自动）")
    p_emit.add_argument("--lit-ratio", type=float, default=0.425, help="亮点半径比例（默认 0.425）")
    p_emit.add_argument("--unlit-ratio", type=float, default=None, help="底纹点半径比例（默认按 N 自动）")
    p_emit.add_argument("--lit-color", default="#f5f5f3", help="亮点颜色（默认 #f5f5f3）")
    p_emit.add_argument("--unlit-color", default="#30302d", help="底纹点颜色（默认 #30302d）")
    p_emit.add_argument("--gold-color", default="#f6ce18", help="gold accent 颜色（默认 #f6ce18）")
    p_emit.add_argument("--default-class", default="h-10 w-10 shrink-0", help="TSX 默认 className")
    p_emit.add_argument("--json", action="store_true", help="以 JSON 格式输出结果")

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        if args.subcommand == "sample":
            payload = cmd_sample(args)
        elif args.subcommand == "eval":
            payload = cmd_eval(args)
        elif args.subcommand == "emit":
            payload = cmd_emit(args)
        else:
            parser.print_help()
            return 2
    except Exception as exc:
        print(f"错误: {exc}", file=sys.stderr)
        return 1

    if args.json:
        print(json.dumps(payload, ensure_ascii=False, indent=2))
    else:
        print_human(payload)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
