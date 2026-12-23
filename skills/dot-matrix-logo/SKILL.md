---
name: dot-matrix-logo
description: 将任意品牌 PNG/WebP/JPG 光栅图标（若源图为 SVG 请先栅格化为高分辨率 PNG）高保真转换为对齐 LingGoMark 视觉语言（#141413 深炭底、极简黑白点阵、无 Mantine 依赖）的 N×N 点阵 SVG 与 React TSX 组件，结合 scripts/dot-logo-tool.py 完成面积采样、细缝保留、保真评估与多尺寸双底验收。
---

# LingGo 点阵 Logo 制作规范（Dot-Matrix Logo Workflow）

本 Skill 沉淀了从高分辨率品牌图标（如 `ui/assets/logo-mark.png`）还原为 23×23 极简黑白点阵资产（`BrandDotLogo.tsx` / `brand-dot-logo.svg`）的确定性制作工具与精修方法，配合 `scripts/dot-logo-tool.py` 使用。

---

## 铁律与视觉边界

1. **统一 `viewBox="0 0 100 100"` 与 `LingGoMark` 几何语言**：
   - 外框（`framed = true`）：`x="3.125" y="3.125" width="93.75" height="93.75" rx="21.875"`，填充 `#141413`，描边 `#2e2e2b`（`strokeWidth="4.6875"`，与 `LingGoMark` 32×32 的 `1 / 30 / 7 / 1.5` 精确等比）。
   - 配色对齐：亮点 `#f5f5f3`（可选 `accent="gold"` `#f6ce18`）；高密度点阵（`N >= 19`）微暗底纹点使用 `#30302d`（比 `LingGoMark` 的 `#3a3a36` 略暗，防止窄缝糊成一片）。
2. **零 Mantine 依赖**：生成的 TSX 必须纯原生 React + `<svg>`，支持 `framed` / `accent` / `label` props；`framed = false` 时使用 `var(--bbg-text, #171716)` 与 `var(--bbg-border, #d4d4d1)` 自动适配浅/深色主题。
3. **小尺寸优先，果断取舍外围装饰**：若原图包含细外圆环或复杂文字角标，在 `36px` / `40px` 导航栏图标下会与主体抢空间，应优先仅保留核心轮廓（如 `--crop` 裁出主体或选择 `--mode dark` 过滤浅色外环）。

---

## 标准 6 步作业流程

### 第 1 步：源图拓扑诊断
先准备高分辨率光栅源图（PNG/WebP/JPG；若原始品牌图标为 `.svg`，需先导出为 ≥ 256×256 的 PNG，因为底层 `Pillow` 不直接读取 SVG），观察轮廓、空洞与细笔画特征，确定提取策略：
- **深色主体 + 浅色/白底或白外环**（如 BBGame `logo-mark.png`）：使用 `--mode dark`（`alpha > 100` 且亮度 `< 110`），天然只提取核心主体，自动去掉外围浅色装饰环。
- **浅色图标（深底白字）**：使用 `--mode light`（默认亮度 `> 145`）。
- **纯剪影（任意颜色不透明区域）**：使用 `--mode alpha`。
- 若周围仍有杂散元素，用 `--crop x0,y0,x1,y1` 限定主体像素边界。

同时记录源图的关键拓扑特征，作为第 3 步精修的检查清单：
- 是否有 **1px 级细竖缝 / 横缝**（在离散网格中极易被面积采样粘连桥接）
- 笔画之间是否有明确 **粗细比例**（例如左细柱 : 中轴粗柱 = 1 : 4）
- 内部封闭孔洞（Counter）的 **大小与上下差异**
- 外轮廓底部或边缘的 **圆润收弧 / 卷耳镂空**

---

### 第 2 步：多阶 `7×7` 面积采样与窄缝侦测
禁止使用单像素最近邻采样（会随机丢细笔画）。执行：

```bash
python3 scripts/dot-logo-tool.py sample <input.png> \
  --grids 15,19,21,23 \
  --mode dark \
  --threshold 0.41 \
  --margin 1.0 \
  --out-dir /tmp/dot-logo-work
```

脚本会：
1. 自动计算主体 Tight BBox 并保持 **真实宽高比** 映射进各阶网格（`scale = max(bw, bh) / (N - 2 * margin)`）。
2. 对每个网格中心做 `7×7` 子格面积平均采样（覆盖 `[c - 0.45*scale, c + 0.45*scale]`）。
3. 扫描行列投影中的窄低谷，输出 `[slit-hints]`（源图潜在细缝位置及宽度）。
4. 输出各阶 `grid_<N>.txt`、保比例 `IoU` / `Dice`，以及 8× 超采样抗锯齿预览图 `preview_sample.png`（含 `128 / 64 / 40 / 36 px` 浅深双底 + `LingGoMark` 参照）。

用看图工具查看 `/tmp/dot-logo-work/preview_sample.png`，结合特征复杂程度选定阶数（推荐经验见下表）。

---

### 第 3 步：ASCII 矩阵人工精修（最关键步骤）
复制选中的 `grid_<N>.txt` 为 `refined.txt`，按以下清单逐项检查并修整 `.`（灭）与 `#`（亮）：

1. **窄缝连续性优先（Anti-bridging）**：对照 `sample` 输出的 `[slit-hints]`，确保源图中的连续窄缝在矩阵对应列/行上是 **完整贯通的 `.`**，修掉零星桥接两边的 `#`。
2. **清除边角孤立外悬点**：面积采样在斜边、外弧边缘常产生孤立单点突出，削弱轮廓干净度，按对称/弧线走势收平。
3. **保持真实宽高比与笔画粗细比**：不要为了上下凑多一圈留白而强行压缩主体行数（例如在 19×19 中把 17 行高的主体压成 15 行会让高瘦轮廓变矮胖、IoU 从 81.8% 骤降到 68.7%）；上下左右保留 `1` 格呼吸边即可。
4. **内孔对比与边缘防过载**：若内孔过小（仅剩 1 个点），在 `36px` 下容易消失，可适度微调邻近弧壁保留至少 2~3 格空洞；底部圆润收弧与卷耳保持渐变收窄。

---

### 第 4 步：量化复评与多尺寸双底验收
每次调整 `refined.txt` 后运行 `eval` 复核（也支持直接传入已有 `.tsx` 文件中的矩阵）：

```bash
python3 scripts/dot-logo-tool.py eval <input.png> /tmp/dot-logo-work/refined.txt \
  --mode dark \
  --out /tmp/dot-logo-work/eval_preview.png
```

验收门槛参考：
- **宽高比偏差 `aspect_delta`**：建议 `< 0.05`（保证整体胖瘦不走样）。
- **保比例 `IoU` / `Dice`**：复杂字符建议 `IoU >= 80%`、`Dice >= 88%`（以 23×23 `BrandDotLogo` 为基准：`IoU 83.5%`、`Dice 91.0%`）。
- **小尺寸肉眼可读性**：用看图工具查看 `eval_preview.png` 的 `36px` 与 `40px` 列，确认浅底（`#fafaf9`）与深底（`#10100f`）下细缝、内孔和左右留白均清晰可辨、无糊块。

---

### 第 5 步：确定性导出 SVG 与零依赖 TSX

```bash
python3 scripts/dot-logo-tool.py emit /tmp/dot-logo-work/refined.txt \
  --svg ui/assets/brand-dot-logo.svg \
  --tsx ui/components/BrandDotLogo.tsx \
  --name BrandDotLogo \
  --label "BBGame Logo"
```

默认按阶数 `N` 自动匹配 LingGo 规范参数（均可通过 `--pad` / `--lit-ratio` / `--unlit-ratio` 显式覆盖）：
- 亮点半径固定 `R_LIT = step * 0.425`（保留 ~15% 点间距，高密度矩阵下依然颗颗分明）。
- 导出后确认组件零 `@mantine/*` 依赖、包含完整 `framed` / `accent` / `label` props。

---

### 第 6 步：浏览器实景核验与上游复用
1. 在宿主项目的顶栏/侧栏（`36px` / `40px`）同时检查 **浅色模式** 与 **深色模式** 实际渲染（包括 `framed={true}` 与无框场景）。
2. 若该图标为跨平台共享品牌资产，放入 `linggo/ui/` 并登记在 `registry.json`（注意 `ui-tokens` 归属），通过 `node scripts/linggo.mjs sync` 同步下游项目，**严禁在项目间手工互拷**。

---

## 参数与阶数参考表

| 网格阶数 `N` | 默认 `INNER_PAD` | 步长 `GRID_STEP` | 默认 `R_LIT` (`0.425`) | 默认 `R_UNLIT` | 适用场景 |
| :---: | :---: | :---: | :---: | :---: | :--- |
| `<= 13` | `12.5` | `6.25` (13阶) | `2.66` | `1.09` (`0.175`) | 粗颗粒点阵符号、极简几何徽标 |
| `15..17` | `10.0` | `5.00` (17阶) | `2.12` | `0.78` (`0.155`) | 中等复杂度图形、无需多条细缝的字标 |
| `18..19` | `9.5` | `4.50` (19阶) | `1.91` | `0.70` (`0.155`) | 平衡颗粒感与造型精度 |
| `20..21` | `9.2` | `4.08` (21阶) | `1.73` | `0.61` (`0.150`) | 带单条细缝与双内孔的字母标志 |
| `>= 22` (如 `23`) | `8.8` | `3.745` (23阶) | `1.59` | `0.56` (`0.150`) | 高还原复杂轮廓、多条细缝、精确柱宽比 |

---

## 常见坑点排查

- **细笔画直接消失**：检查是否误用了单点采样或 `--threshold` 过高（建议保持 `0.40 ~ 0.42`）。
- **窄缝连成一整块**：面积采样跨过 1px 缝时必然拉高平均密度；先看 `sample` 给出的 `[slit-hints]`，在第 3 步手动把细缝列/行还原为 `.`。
- **图形显矮胖或被拉偏**：检查 `eval` 输出的 `margins` 与 `aspect_delta`，把过度留白（例如上下各留 2 格）收回到上下各 `1` 格。
- **`36px` 下看起来像实心白块、底纹点抢眼**：降低底纹点半径比例（`<= 0.15`）并确保底纹色为 `#30302d` 而非更亮色。
