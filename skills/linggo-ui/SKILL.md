---
name: linggo-ui
description: 按 BBGame LingGo UI（源自 bbg-official-2026 的 mt.ai 极简黑白/极简蓝主题、弹性胶囊滑块开关、六边形点阵扫屏动效、多应用中心 + 独立工作台壳层、原版 LingGoDrawer）1:1 起盘新项目，或在多个业务项目与 linggo 独立仓库之间通过 registry.json 与统一 CLI 进行哈希护栏双向同步。
---

# LingGo UI（灵构 UI）起盘与多项目安全同步规范

本 Skill 随 `linggo` 独立仓库一起版本化演进，作为所有基于 `bbg-official-2026` 风格起盘的 BBGame 内部平台（官网、测试平台、GM 后台等）的唯一权威作业流程。

## 铁律（禁止破坏）

1. **禁止手写仿造受控壳层文件**：严禁重新手写 `AdminThemeProvider.tsx`、`AdminThemeToggle.tsx`、`AdminDotArrowIcon.tsx`、`AdminDotButton.tsx`、`globals-custom.css`、`DotMatrixLoading.tsx`、`LingGoDotWipeOverlay.tsx` 或任何替代 `<LingGoDrawer />` 的普通 Mantine `<Drawer>`。所有受控文件均登记在根目录 `registry.json`（`ui-base`、`dot-wipe`、`ui-controls`、`core` 等），必须通过 `scripts/linggo.mjs`（或兼容薄封装 `scripts/sync-ui.mjs`、`scripts/install.mjs`）从 `linggo` 仓库原样安装。
2. **禁止业务耦合进入 `linggo` 仓库**：`ui/`、`src/components/linggo/`、`src/lib/linggo-core/` 严禁出现具体业务表名、业务路由或业务权限逻辑；业务差异一律通过 `props`、插槽、`src/lib/linggo-adapter/` 与项目自有路由注入。
3. **禁止网状互拷（项目 A → 项目 B）**：多项目共用同一套 UI 时，一律走 **星型汇聚（Hub & Spoke）**：任意项目先 `push-back` 回流到 `linggo` 仓库唯一源（如 `ui/effects/LingGoDotWipeOverlay.tsx`）并打新 Tag，再由其他项目按需 `sync` 升级。
4. **接入 Agent 必须使用数据库持久化（禁止内存版）**：只要项目引入了 `<LingGoDrawer />` / `linggo-core`，就**必须**使用真实数据库持久化（MySQL、PostgreSQL 或极轻量 SQLite 均可，严禁使用内存版 `globalThis.__linggoKitStore` 或散落 JSON 文件）。至少持久化模型配置与自定义单价（如 `SystemSetting`）、会话、消息、用量统计及高危待确认单；高危确认接口必须通过数据库条件更新原子认领，防止并发重复执行。

## 场景一：新起一个项目（1:1 起盘）

假设 `linggo` 独立仓库位于 `<LINGGO_REPO>`，新项目位于 `<TARGET_PROJECT>`：

1. **安装必填依赖**（参考 `<LINGGO_REPO>/package.deps.json` 与 `registry.json`）：
   - `@earendil-works/pi-agent-core`、`@earendil-works/pi-ai`、`@mantine/core`、`@mantine/hooks`、`lucide-react`、`sharp`、`zod`。
2. **使用统一 CLI 安装 LingGo 核心、UI 底座与起步模板**（自动按拓扑依赖展开并生成 `linggo.lock.json`）：
   - **标准宿主（开箱即用，Next.js + LingGoDrawer）**：
     ```bash
     node <LINGGO_REPO>/scripts/linggo.mjs add core-starter ui-base --target <TARGET_PROJECT>
     # 生产多用户模板（含 Prisma v1.8 Prisma-mode 迁移与零测试后门路由）：
     node <LINGGO_REPO>/scripts/linggo.mjs add production-starter ui-base --target <TARGET_PROJECT>
     # 若需要通用后台表单控件（src/controls/）：
     node <LINGGO_REPO>/scripts/linggo.mjs add ui-controls --target <TARGET_PROJECT>
     ```
   - **重宿主 / 独立 UI 宿主（定制抽屉、多步骤状态机或自定义路由目录）**：
     只装零 UI 绑定的服务端/运行时内核与按需官方 Addon，不绑死 `src/components/linggo` 和固定路由文件名；可通过项目根目录可选 `linggo.config.json`（`adapterDir` / `prismaMigrationsDir` / `routeDirs`）告知 `verify --profile production` 扫描路径：
     ```bash
     node <LINGGO_REPO>/scripts/linggo.mjs add server addon-pi-runner addon-tool-loopback --target <TARGET_PROJECT>
     ```
     宿主可直接组合 `runGuardedChatTurn`、`guardConversationStream`、`composeExecutionMiddlewares`、`createConfirmHandler` 等原语，挂载任意自定义中间件（如归档锁、DeviceGuard）与 `TExtras` / `meta` / `emitEvent` 扩展字段。
   > 兼容说明：旧命令 `scripts/install.mjs <TARGET_PROJECT>` 与 `scripts/sync-ui.mjs init <TARGET_PROJECT>` 仍可用（内部调用同一引擎，分别对应 `--no-lock` 起步模板安装与生成 `linggo-ui.lock.json`）。
3. **接入根布局与全局样式**：
   - `src/app/globals.css` 必须 `@import "./globals-custom.css";` 与 `@import "../components/linggo/linggo.css";`（引入 `ui-controls` 时补充 `@import "../controls/controls.css";`）。
   - `src/app/layout.tsx` 必须包含 `<ColorSchemeScript defaultColorScheme="light" />`、`<body className="bbg-admin-body antialiased">` 和 `<AdminThemeProvider>`。
   - 工作台页面必须挂载原版 `<LingGoDrawer />`（通过 `apiBasePath="/api/linggo"` 对接项目适配器 `src/lib/linggo-adapter/tools.ts`）。
   - 顶栏与侧边栏主题切换必须直接使用 `<AdminThemeToggle />` / `<AdminThemeToggle fullWidth />`。
   - 所有点阵方向按钮（返回、前进、应用中心三态入口）优先统一使用框架无关受控组件 `<AdminDotButton direction="left|right" tone="default|fresh|archived" />`，不再手写混用原生 `<button>` 与 Mantine `<Button>`；历史项目仍兼容 `.bbg-back-btn` 与 `.bbg-enter-btn` 类名；普通主操作按钮显式传 `color="blue" variant="filled"`。
   - 若项目在 `linggo-ui.lock.json` / `linggo.lock.json` 中使用 `pathMap`、`verifyPaths` 或自定义 `mode`（非 `nextjs-ui-shell`），`verify` 会自动按 `registry.json` 的所有受控源路径校验哈希。
4. **起盘完成前必须运行确定性校验**：
   ```bash
   node <LINGGO_REPO>/scripts/linggo.mjs verify --target <TARGET_PROJECT>
   # 或旧版 UI 校验入口：
   node <LINGGO_REPO>/scripts/sync-ui.mjs verify <TARGET_PROJECT>
   ```
   校验全部通过后再运行目标项目的 `tsc --noEmit` 与 `next build`。

## 场景二：某个项目改进了通用 UI，回流上游（上行）

1. 先预览宿主项目相对 `linggo` 受控唯一源（`ui/`、`src/components/linggo/` 等）的差异（只读，不写入）：
   ```bash
   node <LINGGO_REPO>/scripts/linggo.mjs push-back --target <HOST_PROJECT>
   # 或仅回流 UI 底座（ui-base + dot-wipe）：
   node <LINGGO_REPO>/scripts/sync-ui.mjs push-back <HOST_PROJECT>
   ```
   > 若使用 `scripts/sync-from-host.mjs <HOST_PROJECT>` 回流 `src/components/linggo/`，脚本会自动跳过归属 `dot-wipe` 的 `LingGoDotWipeOverlay.tsx` 并提示改走 `push-back --items dot-wipe` 或 `sync-ui.mjs push-back`，杜绝双份重复文件复活。
2. 人工核对改动不含具体项目业务逻辑后，执行回流：
   ```bash
   node <LINGGO_REPO>/scripts/linggo.mjs push-back --target <HOST_PROJECT> --apply
   ```
3. 在 `<LINGGO_REPO>` 中检查 `git diff`，同步 `registry.json` / `package.deps.json` 版本号与 `CHANGELOG.md`，提交并打新 Tag（如 `v1.5.0`）。

## 场景三：其他项目按需升级到新版 UI / Core（下行）

1. 在目标项目执行安全同步（内置 SHA-256 护栏，自动跳过 `owned` 业务模板）：
   ```bash
   node <LINGGO_REPO>/scripts/linggo.mjs sync --target <TARGET_PROJECT>
   # 若仅同步兼容旧锁 linggo-ui.lock.json 的 UI 底座：
   node <LINGGO_REPO>/scripts/sync-ui.mjs sync <TARGET_PROJECT>
   ```
   - 若受控文件无本地修改：自动无痛升级并刷新锁文件（`linggo.lock.json` 与 `linggo-ui.lock.json` 共存时自动联动刷新）。
   - 若某个文件存在本地魔改：脚本会自动拦停并列出脏文件（退出码 `2`）；先评估是否 `push-back` 回流，确认要覆盖时再加 `--force`（`linggo.mjs` 整目录完整备份至 `.linggo-backup/<timestamp>/` 并清理孤儿死文件，`sync-ui.mjs` 备份至 `.linggo-ui-backup/<timestamp>/`）。
   - 无锁老项目接管升级 Core：可执行 `node <LINGGO_REPO>/scripts/linggo.mjs sync --target <TARGET_PROJECT> --items core --force --no-lock`（或 `scripts/install.mjs <TARGET_PROJECT> --upgrade-core`）。
2. 同步完成后执行：
   ```bash
   node <LINGGO_REPO>/scripts/linggo.mjs verify --target <TARGET_PROJECT>
   ```
