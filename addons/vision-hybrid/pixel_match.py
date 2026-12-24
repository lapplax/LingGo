#!/usr/bin/env python3
"""
混合像素 + 模板匹配视觉感知模块 (M2)
- 补齐纯 Vision OCR 无法识别无字图标、红点、关闭叉号、品质框与高亮按钮的短板
- 支持四种确定性检测（优先使用 NumPy FFT 互相关 + 积分图，缺少 NumPy 时自动回退纯 Pillow）：
  1. match_template(): 在 1920x1080 截图中粗到精定位小图标模板
  2. find_red_dots(): 在指定区域内检测小红点通知角标并返回像素中心坐标
  3. region_color_ratio(): 计算矩形区域内指定 RGB 颜色阈值命中率（用于判按钮置灰/激活/品质框）
  4. hybrid_locate(): 优先 OCR 文字匹配；未命中时回退到模板匹配
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any, Iterable

from PIL import Image

try:
    import numpy as np  # type: ignore[import-not-found]
except ImportError:  # pragma: no cover - optional runtime speedup
    np = None  # type: ignore[assignment]


def _load_rgb(path: Path) -> Image.Image:
    return Image.open(path).convert("RGB")


def region_color_ratio(
    image_path: Path,
    box: tuple[int, int, int, int],
    *,
    rgb_min: tuple[int, int, int] = (0, 0, 0),
    rgb_max: tuple[int, int, int] = (255, 255, 255),
) -> float:
    """计算区域 (x1, y1, x2, y2) 内像素落在 [rgb_min, rgb_max] 区间的比例。"""
    cropped = _load_rgb(image_path).crop(box)
    if np is not None:
        arr = np.asarray(cropped, dtype=np.uint8)
        if arr.size == 0:
            return 0.0
        r0, g0, b0 = rgb_min
        r1, g1, b1 = rgb_max
        mask = (
            (arr[..., 0] >= r0)
            & (arr[..., 0] <= r1)
            & (arr[..., 1] >= g0)
            & (arr[..., 1] <= g1)
            & (arr[..., 2] >= b0)
            & (arr[..., 2] <= b1)
        )
        return float(mask.mean())

    pixels = list(cropped.getdata())
    if not pixels:
        return 0.0
    r0, g0, b0 = rgb_min
    r1, g1, b1 = rgb_max
    matched = sum(1 for r, g, b in pixels if r0 <= r <= r1 and g0 <= g <= g1 and b0 <= b <= b1)
    return matched / len(pixels)


def find_red_dots(
    image_path: Path,
    *,
    roi: tuple[int, int, int, int] | None = None,
    min_pixels: int = 18,
    step: int = 2,
) -> list[dict[str, Any]]:
    """
    轻量连通域红点检测（常见高饱和通知红点 R>=200, G<=75, B<=75）。
    返回按面积倒序排列的红点中心坐标与外接框。
    """
    img = _load_rgb(image_path)
    w, h = img.size
    x0, y0, x1, y1 = roi if roi else (0, 0, w, h)
    x0, y0 = max(0, x0), max(0, y0)
    x1, y1 = min(w, x1), min(h, y1)
    if x1 <= x0 or y1 <= y0:
        return []

    hit_points: set[tuple[int, int]] = set()
    if np is not None:
        arr = np.asarray(img, dtype=np.int16)
        sub = arr[y0:y1:step, x0:x1:step]
        r = sub[..., 0]
        g = sub[..., 1]
        b = sub[..., 2]
        mask = (r >= 200) & (g <= 75) & (b <= 75) & ((r - np.maximum(g, b)) >= 120)
        ys, xs = np.nonzero(mask)
        for gy, gx in zip(ys.tolist(), xs.tolist()):
            hit_points.add((x0 + gx * step, y0 + gy * step))
    else:
        px = img.load()
        for y in range(y0, y1, step):
            for x in range(x0, x1, step):
                r, g, b = px[x, y]
                if r >= 200 and g <= 75 and b <= 75 and (r - max(g, b)) >= 120:
                    hit_points.add((x, y))

    # 简单 4 邻域聚类
    clusters: list[dict[str, Any]] = []
    visited: set[tuple[int, int]] = set()
    neighbors = ((step, 0), (-step, 0), (0, step), (0, -step))
    for pt in hit_points:
        if pt in visited:
            continue
        stack = [pt]
        visited.add(pt)
        pts: list[tuple[int, int]] = []
        while stack:
            cx, cy = stack.pop()
            pts.append((cx, cy))
            for dx, dy in neighbors:
                npt = (cx + dx, cy + dy)
                if npt in hit_points and npt not in visited:
                    visited.add(npt)
                    stack.append(npt)
        approx_area = len(pts) * (step * step)
        if approx_area >= min_pixels:
            xs_c = [p[0] for p in pts]
            ys_c = [p[1] for p in pts]
            min_x, max_x = min(xs_c), max(xs_c)
            min_y, max_y = min(ys_c), max(ys_c)
            clusters.append(
                {
                    "x": (min_x + max_x) // 2,
                    "y": (min_y + max_y) // 2,
                    "w": max_x - min_x + step,
                    "h": max_y - min_y + step,
                    "area": approx_area,
                }
            )

    clusters.sort(key=lambda c: c["area"], reverse=True)
    return clusters


def _mean_abs_diff(a: list[tuple[int, int, int]], b: list[tuple[int, int, int]]) -> float:
    total = 0
    for (r1, g1, b1), (r2, g2, b2) in zip(a, b):
        total += abs(r1 - r2) + abs(g1 - g2) + abs(b1 - b2)
    return total / (len(a) * 3.0) if a else 255.0


def _fft_ssd_map(search_rgb: Any, tmpl_rgb: Any) -> Any:
    """使用 2D FFT 互相关 + 2D 积分图一次计算所有位置的 RGB SSD，时间复杂度 O(WH log(WH))。"""
    sh, sw, _ = search_rgb.shape
    th, tw, _ = tmpl_rgb.shape
    out_h = sh - th + 1
    out_w = sw - tw + 1

    # 将灰度偏置零中心化，显著压低 FFT 浮点舍入误差
    s = search_rgb.astype(np.float64)
    t = tmpl_rgb.astype(np.float64)

    fft_h = 1 << (sh - 1).bit_length()
    fft_w = 1 << (sw - 1).bit_length()

    # cross = sum_{c, dy, dx} S[y+dy, x+dx, c] * T[dy, dx, c]
    cross_freq = np.zeros((fft_h, fft_w // 2 + 1), dtype=np.complex128)
    for c in range(3):
        s_freq = np.fft.rfft2(s[:, :, c], s=(fft_h, fft_w))
        t_freq = np.fft.rfft2(t[::-1, ::-1, c], s=(fft_h, fft_w))
        cross_freq += s_freq * t_freq
    corr_full = np.fft.irfft2(cross_freq, s=(fft_h, fft_w))
    cross = corr_full[th - 1 : th - 1 + out_h, tw - 1 : tw - 1 + out_w]

    # patch_sq_sum[y, x] = sum_{dy, dx, c} S[y+dy, x+dx, c]^2 via 2D integral image
    sq = np.sum(s * s, axis=2)
    padded = np.zeros((sh + 1, sw + 1), dtype=np.float64)
    padded[1:, 1:] = np.cumsum(np.cumsum(sq, axis=0), axis=1)
    s2 = (
        padded[th : th + out_h, tw : tw + out_w]
        - padded[0:out_h, tw : tw + out_w]
        - padded[th : th + out_h, 0:out_w]
        + padded[0:out_h, 0:out_w]
    )
    t2 = float(np.sum(t * t))
    return np.maximum(0.0, s2 + t2 - 2.0 * cross)


def _match_template_numpy(
    screen: Image.Image,
    tmpl: Image.Image,
    rx0: int,
    ry0: int,
    rx1: int,
    ry1: int,
    max_diff: float,
    coarse_stride: int,
) -> dict[str, Any]:
    sw_roi, sh_roi = rx1 - rx0, ry1 - ry0
    tw, th = tmpl.size
    screen_roi = screen.crop((rx0, ry0, rx1, ry1))

    ds = 2 if (tw >= 16 and th >= 16) else 1
    if ds > 1:
        sr_small = screen_roi.resize(
            (max(1, sw_roi // ds), max(1, sh_roi // ds)),
            resample=Image.Resampling.BILINEAR,
        )
        tmpl_small = tmpl.resize(
            (max(1, tw // ds), max(1, th // ds)),
            resample=Image.Resampling.BILINEAR,
        )
    else:
        sr_small = screen_roi
        tmpl_small = tmpl

    s_small_arr = np.asarray(sr_small, dtype=np.uint8)
    t_small_arr = np.asarray(tmpl_small, dtype=np.uint8)
    ssd_map = _fft_ssd_map(s_small_arr, t_small_arr)

    stride = max(1, coarse_stride // ds)
    if stride > 1 and ssd_map.shape[0] > stride and ssd_map.shape[1] > stride:
        sampled_ssd = ssd_map[::stride, ::stride]
        step_mult = stride
    else:
        sampled_ssd = ssd_map
        step_mult = 1

    # 取 Top-K 局部极小候选点，避免 L2 粗搜与 L1 精搜细微排序差异漏掉全局最优点
    flat = sampled_ssd.ravel()
    top_k = min(5, flat.size)
    if top_k == flat.size:
        cand_flat_idx = np.argsort(flat)
    else:
        part_idx = np.argpartition(flat, top_k - 1)[:top_k]
        cand_flat_idx = part_idx[np.argsort(flat[part_idx])]

    cols = sampled_ssd.shape[1]
    screen_arr = np.asarray(screen_roi, dtype=np.int16)
    tmpl_arr = np.asarray(tmpl, dtype=np.int16)
    denom = float(tw * th * 3)
    pad = max(4, coarse_stride * 2)

    fine_best = 255.0
    fine_xy = (rx0, ry0)
    tested_origins: set[tuple[int, int]] = set()

    for idx_val in cand_flat_idx.tolist():
        sy = (idx_val // cols) * step_mult * ds
        sx = (idx_val % cols) * step_mult * ds
        fx0 = max(0, sx - pad)
        fy0 = max(0, sy - pad)
        fx1 = min(sw_roi - tw, sx + pad)
        fy1 = min(sh_roi - th, sy + pad)

        for y in range(fy0, fy1 + 1):
            for x in range(fx0, fx1 + 1):
                if (x, y) in tested_origins:
                    continue
                tested_origins.add((x, y))
                patch = screen_arr[y : y + th, x : x + tw]
                score = float(np.abs(patch - tmpl_arr).sum()) / denom
                if score < fine_best:
                    fine_best = score
                    fine_xy = (rx0 + x, ry0 + y)

    matched = fine_best <= max_diff
    confidence = round(max(0.0, 1.0 - fine_best / 255.0), 4)
    return {
        "ok": True,
        "matched": matched,
        "score_diff": round(fine_best, 2),
        "confidence": confidence,
        "x": fine_xy[0] + tw // 2,
        "y": fine_xy[1] + th // 2,
        "rect": {"x": fine_xy[0], "y": fine_xy[1], "w": tw, "h": th},
    }


def match_template(
    screen_path: Path,
    template_path: Path,
    *,
    roi: tuple[int, int, int, int] | None = None,
    max_diff: float = 24.0,
    coarse_stride: int = 4,
    screen_image: Image.Image | None = None,
) -> dict[str, Any]:
    """
    粗到精模板匹配（无 OpenCV 依赖）：
    - 粗搜阶段采用 NumPy 2D FFT + 积分图全区域快速定位候选（缺 NumPy 时回退纯 Pillow）
    - 精搜阶段在候选邻域 1px 步长计算平均通道绝对误差（0~255，越小越像）
    """
    screen = screen_image if screen_image is not None else _load_rgb(screen_path)
    tmpl = _load_rgb(template_path)
    sw, sh = screen.size
    tw, th = tmpl.size

    rx0, ry0, rx1, ry1 = roi if roi else (0, 0, sw, sh)
    rx0, ry0 = max(0, rx0), max(0, ry0)
    rx1, ry1 = min(sw, rx1), min(sh, ry1)
    if rx1 - rx0 < tw or ry1 - ry0 < th:
        return {"ok": False, "matched": False, "error": "模板尺寸大于搜索区域"}

    if np is not None:
        return _match_template_numpy(
            screen,
            tmpl,
            rx0,
            ry0,
            rx1,
            ry1,
            max_diff,
            coarse_stride,
        )

    # 纯 Pillow 回退路径
    ds = 2 if (tw >= 16 and th >= 16) else 1
    tmpl_small = tmpl.resize((max(1, tw // ds), max(1, th // ds)))
    tsw, tsh = tmpl_small.size
    tmpl_small_data = list(tmpl_small.getdata())

    screen_roi = screen.crop((rx0, ry0, rx1, ry1))
    sr_small = screen_roi.resize((max(1, (rx1 - rx0) // ds), max(1, (ry1 - ry0) // ds)))
    srsw, srsh = sr_small.size

    best_score = 255.0
    best_xy = (rx0, ry0)
    stride = max(1, coarse_stride // ds)

    for y in range(0, srsh - tsh + 1, stride):
        for x in range(0, srsw - tsw + 1, stride):
            patch = list(sr_small.crop((x, y, x + tsw, y + tsh)).getdata())
            score = _mean_abs_diff(tmpl_small_data, patch)
            if score < best_score:
                best_score = score
                best_xy = (rx0 + x * ds, ry0 + y * ds)

    tmpl_data = list(tmpl.getdata())
    bx, by = best_xy
    pad = max(4, coarse_stride * 2)
    fx0, fy0 = max(rx0, bx - pad), max(ry0, by - pad)
    fx1, fy1 = min(rx1 - tw, bx + pad), min(ry1 - th, by + pad)

    fine_best = 255.0
    fine_xy = (bx, by)
    for y in range(fy0, fy1 + 1):
        for x in range(fx0, fx1 + 1):
            patch = list(screen.crop((x, y, x + tw, y + th)).getdata())
            score = _mean_abs_diff(tmpl_data, patch)
            if score < fine_best:
                fine_best = score
                fine_xy = (x, y)

    matched = fine_best <= max_diff
    confidence = round(max(0.0, 1.0 - fine_best / 255.0), 4)
    return {
        "ok": True,
        "matched": matched,
        "score_diff": round(fine_best, 2),
        "confidence": confidence,
        "x": fine_xy[0] + tw // 2,
        "y": fine_xy[1] + th // 2,
        "rect": {"x": fine_xy[0], "y": fine_xy[1], "w": tw, "h": th},
    }


def hybrid_locate(
    screen_path: Path,
    ocr_items: Iterable[dict[str, Any]],
    keywords: list[str],
    *,
    template_path: Path | None = None,
    roi: tuple[int, int, int, int] | None = None,
) -> dict[str, Any]:
    """混合定位：优先匹配 OCR 文字框，未命中时回退到模板匹配。"""
    lowered = [k.lower() for k in keywords]
    for item in ocr_items:
        txt = str(item.get("text", "")).lower()
        if any(k in txt for k in lowered):
            return {
                "ok": True,
                "method": "ocr",
                "text": item.get("text"),
                "x": int(item.get("cx", 0)),
                "y": int(item.get("cy", 0)),
                "confidence": round(float(item.get("confidence", 0.0)), 3),
            }

    if template_path and template_path.is_file():
        tm = match_template(screen_path, template_path, roi=roi)
        if tm.get("matched"):
            return {"ok": True, "method": "template", **tm}
        return {"ok": False, "method": "template", "error": "OCR 与模板均未命中", "detail": tm}

    return {"ok": False, "method": "ocr", "error": f"OCR 未命中关键词: {keywords}"}


def main() -> int:
    parser = argparse.ArgumentParser(description="混合像素 + 模板匹配工具")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_dot = sub.add_parser("red-dots", help="检测画面小红点角标")
    p_dot.add_argument("--image", required=True)
    p_dot.add_argument("--min-pixels", type=int, default=18)

    p_tpl = sub.add_parser("match", help="在截图中匹配小图标模板")
    p_tpl.add_argument("--image", required=True)
    p_tpl.add_argument("--template", required=True)
    p_tpl.add_argument("--max-diff", type=float, default=24.0)

    args = parser.parse_args()
    if args.cmd == "red-dots":
        dots = find_red_dots(Path(args.image), min_pixels=args.min_pixels)
        print(json.dumps({"ok": True, "count": len(dots), "dots": dots}, ensure_ascii=False, indent=2))
        return 0
    if args.cmd == "match":
        res = match_template(Path(args.image), Path(args.template), max_diff=args.max_diff)
        print(json.dumps(res, ensure_ascii=False, indent=2))
        return 0 if res.get("matched") else 1
    return 2


if __name__ == "__main__":
    sys.exit(main())
