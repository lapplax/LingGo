---
name: linggo-ui
description: 按 BBGame LingGo UI（源自 bbg-official-2026 的 mt.ai 极简黑白/极简蓝主题、弹性胶囊滑块开关、六边形点阵扫屏动效、多应用中心 + 独立工作台壳层、原版 LingGoDrawer）1:1 起盘新项目，或在多个业务项目与 linggo 独立仓库之间进行哈希护栏双向同步。
---

# LingGo UI（灵构 UI）起盘与多项目安全同步规范

本 Skill 随 `linggo` 独立仓库一起版本化演进，作为所有基于 `bbg-official-2026` 风格起盘的 BBGame 内部平台（官网、测试平台、GM 后台等）的唯一权威作业流程。

## 铁律（禁止破坏）

1. **禁止手写仿造受控壳层文件**：严禁重新手写 `AdminThemeProvider.tsx`、`AdminThemeToggle.tsx`、`AdminDotArrowIcon.tsx`、`globals-custom.css`、`DotMatrixLoading.tsx`、`LingGoDotWipeOverlay.tsx` 或任何替代 `<LingGoDrawer />` 的普通 Mantine `<Drawer>`。所有受控壳层文件必须通过 `scripts/sync-ui.mjs` 与 `scripts/install.mjs` 从 `linggo` 仓库原样安装。
2. **禁止业务耦合进入 `linggo` 仓库**：`ui-shell/`、`src/components/linggo/`、`src/lib/linggo-core/` 严禁出现具体业务表名、业务路由或业务权限逻辑；业务差异一律通过 `props`、插槽、`src/lib/linggo-adapter/` 与项目自有路由注入。
3. **禁止网状互拷（项目 A → 项目 B）**：多项目共用同一套 UI 时，一律走 **星型汇聚（Hub & Spoke）**：任意项目先 `push-back` 回流到 `linggo` 仓库打新 Tag，再由其他项目按需 `sync` 升级。
4. **接入 Agent 必须使用数据库持久化（禁止内存版）**：只要项目引入了 `<LingGoDrawer />` / `linggo-core`，就**必须**使用真实数据库持久化（MySQL、PostgreSQL 或极轻量 SQLite 均可，严禁使用内存版 `globalThis.__linggoKitStore` 或散落 JSON 文件）。至少持久化模型配置与自定义单价（如 `SystemSetting`）、会话、消息、用量统计及高危待确认单；高危确认接口必须通过数据库条件更新原子认领，防止并发重复执行。

## 场景一：新起一个项目（1:1 起盘）

假设 `linggo` 独立仓库位于 `<LINGGO_REPO>`，新项目位于 `<TARGET_PROJECT>`：

1. **安装必填依赖**（参考 `<LINGGO_REPO>/package.deps.json`）：
   - `@earendil-works/pi-agent-core`、`@earendil-works/pi-ai`、`@mantine/core`、`@mantine/hooks`、`lucide-react`、`sharp`、`zod`。
2. **原样安装 LingGo 核心、抽屉与路由模板**：
   ```bash
   node <LINGGO_REPO>/scripts/install.mjs <TARGET_PROJECT>
   ```
3. **原样安装 LingGo UI 壳层并生成 `linggo-ui.lock.json`**：
   ```bash
   node <LINGGO_REPO>/scripts/sync-ui.mjs init <TARGET_PROJECT>
   ```
4. **接入根布局与全局样式**：
   - `src/app/globals.css` 必须 `@import "./globals-custom.css";` 与 `@import "../components/linggo/linggo.css";`。
   - `src/app/layout.tsx` 必须包含 `<ColorSchemeScript defaultColorScheme="light" />`、`<body className="bbg-admin-body antialiased">` 和 `<AdminThemeProvider>`。
   - 工作台页面必须挂载原版 `<LingGoDrawer />`（通过 `apiBasePath="/api/linggo"` 对接项目适配器 `src/lib/linggo-adapter/tools.ts`）。
   - 顶栏与侧边栏主题切换必须直接使用 `<AdminThemeToggle />` / `<AdminThemeToggle fullWidth />`。
   - 应用中心卡片主入口按钮使用 `variant="light" className="bbg-hub-enter-btn bbg-enter-btn"`（已归档/弱化卡片叠加 `bbg-hub-enter-btn-archived`，待初始化卡片叠加 `bbg-hub-enter-btn-fresh`）并搭配 `rightSection={<AdminDotArrowIcon direction="right" />}`；侧边栏“返回应用中心”按钮使用 `className="bbg-back-btn"` 搭配 `<AdminDotArrowIcon direction="left" />`；普通主操作按钮显式传 `color="blue" variant="filled"`。
   - **中文后台字号阶梯（禁止满屏 `xs` 与 `10px/11px`）**：统一使用 `AdminThemeProvider` 下发的阶梯（`h2=20px`、正文/表格/表单/按钮/侧栏 `13px~14px`、辅助说明/标签兜底 `12px`），业务表格与筛选表单不得再随手压成 `size="xs"` / `fz="xs"`，防止侧栏比主内容更大或标题与正文断层。
   - **动态点阵骨架屏必须按真实页面结构 1:1 对应**：优先使用 `src/components/linggo/LingGoDynamicSkeleton.tsx` 提供的框架无关 DOM 驱动引擎（`LingGoDotTransitionShell` / `LingGoDynamicSkeletonOverlay`），或使用基础原语（`DotSkeletonBox`、`HexDotWaveCanvas`、`FloatingDotSyncPill`）为当前项目的每个页面与路由 `loading.tsx` 组装与真实 DOM 完全一致的专属骨架屏，禁止直接套用 `bbg-official-2026` 的 CMS 业务预设。
5. **运行确定性 1:1 校验（必跑）**：
   ```bash
   node <LINGGO_REPO>/scripts/sync-ui.mjs verify <TARGET_PROJECT>
   ```
   校验全部通过后再运行目标项目的 `tsc --noEmit` 与 `next build`。

## 场景二：某个项目改进了通用 UI，回流上游（上行）

1. 先预览宿主项目相对 `linggo/ui-shell` 的差异（只读，不写入）：
   ```bash
   node <LINGGO_REPO>/scripts/sync-ui.mjs push-back <HOST_PROJECT>
   ```
2. 人工核对改动不含具体项目业务逻辑后，执行回流：
   ```bash
   node <LINGGO_REPO>/scripts/sync-ui.mjs push-back <HOST_PROJECT> --apply
   ```
3. 在 `<LINGGO_REPO>` 中检查 `git diff`，更新 `ui-shell/manifest.json` 版本号与 `CHANGELOG.md`，提交并打新 Tag（如 `v1.2.0`）。

## 场景三：其他项目按需升级到新版 UI（下行）

1. 在目标项目执行安全同步（内置 SHA-256 护栏）：
   ```bash
   node <LINGGO_REPO>/scripts/sync-ui.mjs sync <TARGET_PROJECT>
   ```
   - 若受控文件无本地修改：自动无痛升级并刷新 `linggo-ui.lock.json`。
   - 若某个文件存在本地魔改：脚本会自动拦停并列出脏文件；先评估是否 `push-back` 回流，确认要覆盖时再加 `--force`（自动备份旧文件至 `.linggo-ui-backup/<timestamp>/`）。
2. 同步完成后执行：
   ```bash
   node <LINGGO_REPO>/scripts/sync-ui.mjs verify <TARGET_PROJECT>
   ```
