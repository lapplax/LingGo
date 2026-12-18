# LingGo 跨框架美术风格与零框架 Core/Addons 解耦方案（v1.6.0 定稿）

> **状态**：方案已确认（待 v1.6.0 实施）  
> **前提**：基于 v1.5.0 三层目录（`ui/` + Core + `addons/`）与统一 `registry.json` + 单一 CLI（`scripts/linggo.mjs`）演进，**100% 兼容存量 4 个 Mantine 宿主项目**。

---

## 1. 核心目标

让 LingGo 达到**“维护好一套跨框架通用的美术风格，底层用 Mantine、shadcn、Ant Design 或裸 Tailwind 都无所谓；同时 Agent 套件与工具插件全部零框架自包含、开箱即用”**的清晰边界：

| 资产层 | 框架依赖 | 维护策略 |
|---|---|---|
| **美术风格底座**（`ui/tokens` + 点阵动效/按钮） | **零 UI 框架** | 唯一真相源：纯 CSS 变量（亮/暗/极简蓝、字阶、圆角、边框、阴影）+ 点阵按钮/扫光/骨架 |
| **框架主题映射**（`ui/adapters/*`） | 薄映射 | 宿主用什么框架就挂哪一份（现有 Mantine 映射；未来新项目用 shadcn 时补一份几十行的 CSS 变量映射即可） |
| **Agent 套件（Core）**（引擎 + 灵构抽屉 4 文件） | **零 UI 框架** | 引擎与侧边抽屉 UI 全部自包含（纯 React + `tokens.css`），**只维护 1 份代码，所有框架通吃** |
| **全部 8 个工具插件（Addons）** | **零 UI 框架** | 包括 `LiveViewportCard` 在内全部零 UI 框架依赖，按需即插即用 |
| **Mantine 后台表单控件**（`ui/controls`） | Mantine 专属 | 明确归类为 Mantine 宿主专用增强控件；shadcn 等项目直接使用自身表单生态并吃主题映射，不跨框架重复造轮子 |

---

## 2. 现状盘点（v1.5.0 基线）

- **已零 Mantine 依赖**：Core 引擎（`src/lib/linggo-core/`）、点阵动效与品牌组件（`LingGoDotWipeOverlay`、`DotMatrixLoading`、`AdminDotButton`、`AdminDotArrowIcon`）、7/8 工具插件。
- **待剥离/改写项**：
  1. `ui/styles/globals-custom.css`（1784 行）：需拆分为纯无框架 `tokens.css` 与 Mantine 覆写 `mantine-overrides.css`。
  2. Core 抽屉 UI（4 个文件）：`LingGoDrawer.tsx`、`LingGoSettingsModal.tsx`、`LingGoPendingActionCard.tsx`、`LingGoTimelineBlocks.tsx`。
  3. Addons 唯一残留（1 个文件）：`addons/live-viewport/LiveViewportCard.tsx`。
  4. `registry.json`：拆分零 Mantine 的 `ui-tokens` 与 Mantine 适配的 `ui-mantine`（保留 `ui-base` 为组合别名以 100% 兼容存量宿主）。

---

## 3. 实施步骤（v1.6.0）

### Step 1：美术风格层独立（CSS 拆分 + 主题契约 + Registry 拆包）
1. **拆分全局样式**：
   - `ui/styles/tokens.css`（零框架）：所有 `--bbg-*` 视觉变量、亮/暗/极简蓝主题、`.bbg-dot-btn`、点阵扫光与骨架屏、应用中心卡片语义类；暗色选择器同时兼容 `[data-bbg-scheme="dark"]` 与 `[data-mantine-color-scheme="dark"]`。
   - `ui/styles/mantine-overrides.css`（Mantine 专属）：`.mantine-*` 暗色覆写与交互精调。
   - 保留 `ui/styles/globals-custom.css` 作为聚合入口（`@import "./tokens.css"; @import "./mantine-overrides.css";`），存量宿主零改动。
2. **主题属性双向写入**：
   - `AdminThemeProvider` / `AdminThemeToggle` 在切换亮暗时同步写入 `document.documentElement.dataset.bbgScheme = 'light' | 'dark'`，让无框架组件彻底脱离 Mantine 属性依赖。
3. **Registry 细粒度拆分（100% 向后兼容）**：
   - 新增 `ui-tokens`（零 Mantine）：`tokens.css` + `AdminDotButton` + `AdminDotArrowIcon` + `DotMatrixLoading` + `LingGoDotWipeOverlay` + `logo-mark.png`。
   - 新增 `ui-mantine`（依赖 `ui-tokens`）：`mantine-overrides.css` + `AdminThemeProvider` + `AdminThemeToggle`。
   - 原 `ui-base` 保留为组合包（依赖 `ui-tokens` + `ui-mantine`），存量 4 个 Mantine 宿主升级零感知。

### Step 2：Agent 套件（Core 抽屉 4 文件）彻底去 Mantine 化
- 将 `src/components/linggo/` 中 4 个 UI 文件改写为**纯 React + 原生 HTML + `tokens.css` / `linggo.css`**（零 `@mantine/core` 依赖）：
  - `LingGoDrawer.tsx`：原生固定侧边抽屉 + 遮罩 + 键盘 Esc 关闭 + 滚动区，样式完全吃 `--bbg-*` 变量。
  - `LingGoSettingsModal.tsx`：原生居中模态框 + 标准表单控件，零 Mantine 依赖。
  - `LingGoPendingActionCard.tsx`：原生卡片布局 + `AdminDotButton`。
  - `LingGoTimelineBlocks.tsx`：原生折叠块 + 语义徽章。
- 完成后，`registry.json` 中 `core` 的 npm 依赖清单移除 `@mantine/core` 与 `@mantine/hooks`，任意框架项目均可直接 `add core` 开箱即用。

### Step 3：补齐最后一个插件去 Mantine 化
- 将 `addons/live-viewport/LiveViewportCard.tsx` 中的 `Card / Modal / SegmentedControl / Tooltip` 替换为原生 HTML + `tokens.css` 语义样式。
- 完成后，**全部 8 个 Addons 实现 100% 零 UI 框架依赖**。

### Step 4：未来新框架按需补薄映射（不在 v1.6.0 空写）
- 当第一个 shadcn/Tailwind（或 Ant Design）项目接入时，只需新增一份极薄的主题映射（如 `ui/adapters/shadcn/theme.css`，将 `--bbg-*` 映射到 shadcn 的 `--background / --foreground / --primary / --border / --radius`），即可实现全站美术风格统一 + 直接 `add ui-tokens core addon-*`。

---

## 4. 验收标准

1. **空白非 Mantine 宿主验收**：在未安装 `@mantine/core` 的 Next.js / Vite 项目中执行：
   ```bash
   node scripts/linggo.mjs add ui-tokens core addon-live-viewport --target <dir>
   ```
   TypeScript 编译、构建、灵构抽屉交互、亮/暗/极简蓝主题切换全部正常，零 `@mantine/*` 依赖报错。
2. **存量 4 个 Mantine 宿主零回归**：`demo`、`bbg-official-2026`、`web-gm-2026`、`game-test-sg` 执行 `verify` 与 `sync` 全部通过，业务代码零改动。
3. **依赖边界干净**：除 `ui/adapters/mantine`（`AdminThemeProvider` / `AdminThemeToggle` / `mantine-overrides.css`）与 `ui/controls/` 外，仓库其余全部代码零 `@mantine/core` 引用。
