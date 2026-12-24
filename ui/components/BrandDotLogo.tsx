"use client";

import React from "react";

/**
 * 23×23 高还原极简黑白点阵矩阵（无外圈圆环，精确还原原版 BBGame 盾牌 B 形状与 1:4 柱宽比）：
 * - 对齐 LingGoMark 视觉语言：#141413 深炭底、#2e2e2b 描边、#f5f5f3 亮白点、#30302d 微暗底纹点
 * - 精准复刻左侧细竖条、左下卷耳弧形镂空、两条连续竖缝、4 列厚重中轴竖杠、双内孔与圆润盾底
 */
const B_MATRIX: readonly string[] = [
  ".......................",
  ".....#.########........",
  ".....#.###########.....",
  ".....#.############....",
  ".....#.#############...",
  ".....#.#############...",
  ".....#.#############...",
  ".....#.####...######...",
  ".....#.####....#####...",
  ".....#.####...#####....",
  ".....#.####.######.....",
  ".....#.####.######.....",
  ".....#.####.#######....",
  ".....#.####....#####...",
  "....##.####....#####...",
  "...#...####....######..",
  "...##..####...#######..",
  "....##.####.#########..",
  "....##.####.#########..",
  ".....#.####.########...",
  ".......####.#######....",
  "........###.#####......",
  ".......................",
];

const N = B_MATRIX.length;
const INNER_PAD = 8.8;
const GRID_STEP = (100 - INNER_PAD * 2) / (N - 1); // 3.74545...
const R_LIT = 1.59; // step * 0.425
const R_UNLIT = 0.56; // step * 0.15

interface DotCoord {
  cx: number;
  cy: number;
}

const LIT_DOTS: readonly DotCoord[] = [];
const UNLIT_DOTS: readonly DotCoord[] = [];

{
  const lit: DotCoord[] = [];
  const unlit: DotCoord[] = [];

  for (let gy = 0; gy < N; gy += 1) {
    const cy = Math.round((INNER_PAD + gy * GRID_STEP) * 100) / 100;
    const row = B_MATRIX[gy];
    for (let gx = 0; gx < row.length; gx += 1) {
      const cx = Math.round((INNER_PAD + gx * GRID_STEP) * 100) / 100;
      if (row[gx] === "#") {
        lit.push({ cx, cy });
      } else {
        unlit.push({ cx, cy });
      }
    }
  }

  (LIT_DOTS as DotCoord[]).push(...lit);
  (UNLIT_DOTS as DotCoord[]).push(...unlit);
}

export interface BrandDotLogoProps {
  className?: string;
  framed?: boolean;
  accent?: "mono" | "gold";
  label?: string;
}

/**
 * BBGame 品牌点阵 Logo（23×23 极简黑白高还原盾牌 B）：
 * - 零 Mantine 依赖，归属 ui-tokens 受控资产，与 LingGoMark 共享深炭底与黑白点阵语言
 */
export default function BrandDotLogo({
  className = "h-10 w-10 shrink-0",
  framed = true,
  accent = "mono",
  label = "BBGame Logo",
}: BrandDotLogoProps) {
  const isGold = accent === "gold";
  const litFill = isGold ? "#f6ce18" : "var(--bbg-text, #171716)";
  const unlitFill =
    isGold && framed ? "#30302d" : "var(--bbg-border, #d4d4d1)";
  const frameFill = isGold ? "#141413" : "var(--bbg-surface, #ffffff)";
  const frameStroke = isGold ? "#2e2e2b" : "var(--bbg-border, #e5e5e2)";

  return (
    <svg
      viewBox="0 0 100 100"
      fill="none"
      role="img"
      aria-label={label}
      className={className}
    >
      {framed && (
        <rect
          x="3.125"
          y="3.125"
          width="93.75"
          height="93.75"
          rx="21.875"
          fill={frameFill}
          stroke={frameStroke}
          strokeWidth="4.6875"
        />
      )}

      <g fill={unlitFill}>
        {UNLIT_DOTS.map((dot, idx) => (
          <circle key={idx} cx={dot.cx} cy={dot.cy} r={R_UNLIT} />
        ))}
      </g>

      <g fill={litFill}>
        {LIT_DOTS.map((dot, idx) => (
          <circle key={idx} cx={dot.cx} cy={dot.cy} r={R_LIT} />
        ))}
      </g>
    </svg>
  );
}
