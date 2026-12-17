#!/usr/bin/env python3
"""
混合像素 + 模板匹配视觉感知模块 (M2)
- 补齐纯 Vision OCR 无法识别无字图标、红点、关闭叉号、品质框与高亮按钮的短板
- 支持三种确定性检测：
  1. match_template(): 在 1920x1080 截图中粗到精定位小图标模板（纯 Pillow + 可选 numpy 加速）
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
    img = _load_rgb(image_path).crop(box)
    pixels = list(img.getdata())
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

    px = img.load()
    hit_points: set[tuple[int, int]] = set()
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
                np = (cx + dx, cy + dy)
                if np in hit_points and np not in visited:
                    visited.add(np)
                    stack.append(np)
        approx_area = len(pts) * (step * step)
        if approx_area >= min_pixels:
            xs = [p[0] for p in pts]
            ys = [p[1] for p in pts]
            min_x, max_x = min(xs), max(xs)
            min_y, max_y = min(ys), max(ys)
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


def match_template(
    screen_path: Path,
    template_path: Path,
    *,
    roi: tuple[int, int, int, int] | None = None,
    max_diff: float = 24.0,
    coarse_stride: int = 4,
) -> dict[str, Any]:
    """
    粗到精模板匹配（无 OpenCV 依赖）：
    - 粗搜阶段降采样快速定位候选区域
    - 精搜阶段在候选邻域 1px 步长计算平均通道绝对误差（0~255，越小越像）
    """
    screen = _load_rgb(screen_path)
    tmpl = _load_rgb(template_path)
    sw, sh = screen.size
    tw, th = tmpl.size

    rx0, ry0, rx1, ry1 = roi if roi else (0, 0, sw, sh)
    rx0, ry0 = max(0, rx0), max(0, ry0)
    rx1, ry1 = min(sw, rx1), min(sh, ry1)
    if rx1 - rx0 < tw or ry1 - ry0 < th:
        return {"ok": False, "matched": False, "error": "模板尺寸大于搜索区域"}

    # 粗搜（2x 下采样模板 + coarse_stride 步长）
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

    # 精搜（原始分辨率 1px 步长）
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
