# LingGo 目录分类、统一 Registry 分发与展厅改版方案

> 日期：2026-12-18  
> 版本：v3（终稿：补齐全部落盘路径、整目录备份回退、无锁老项目接管与双锁联动规则，可直接照图施工）  
> 状态：已完成落地与验收（v1.5.0）  
> 目标版本：`v1.5.0`（仓库结构与分发机制统一收口，对下游项目零断链）

---

## 一、背景与当前痛点

当前仓库存在三个层面的结构问题：

1. **目录分类混用了两套标准**
   - `ui-shell/` 描述的是“同步策略”，而非“它是什么”；通用 UI 与动效散落在 `ui-shell/` 和 `src/components/linggo/` 两处。
   - `LingGoDotWipeOverlay.tsx` 同时存在于 `ui-shell/components/linggo/` 和 `src/components/linggo/` 两份重复源文件。
   - `addons/admin-controls/` 是纯前端表单控件，却混在 8 个后端/视觉/QA 工具插件目录 `addons/` 里。
2. **分发入口割裂成“两套脚本 + 手动拷贝”**
   - Core 走 `scripts/install.mjs`（整目录覆盖）；
   - UI 壳层走 `scripts/sync-ui.mjs`（读 `ui-shell/manifest.json` + 写 `linggo-ui.lock.json`）；
   - `addons/` 和 `admin-controls` 靠手动 `cp -R` + 对照 README 手工装依赖。
   - 一旦 Core 与 UI 共享同一源文件（如 `LingGoDotWipeOverlay.tsx`），两套脚本立刻互相冲突（升级 Core 可能删丢 UI 文件，回流脚本又会把重复文件“复活”）。
3. **展厅按工程目录分区，而非按浏览与选用直觉分区**
   - 顶部 5 个工程目录标签页混放了不同层级的展示内容，也没有直接给出每个模块的统一接入命令。

---

## 二、目标架构：目录分类 + 统一 Registry + 单一 CLI

核心原则：**目录回答「它是什么」，`registry.json` 回答「有哪些模块、互相怎么依赖、落盘到哪里、谁受控谁归宿主」，单一 CLI `scripts/linggo.mjs` 负责全部安装、同步、校验与回流。**

### 1. 三层源码目录（零重复源文件）

| 层级 | 目录 | 定位与职责 | 导入约束 |
| --- | --- | --- | --- |
| **UI** | `ui/` | 视觉令牌、主题、基础组件、点阵方向组件、通用动效、后台表单控件。**每样东西全仓只存一份。** | 尽量框架无关，不依赖 Agent 逻辑。 |
| **Core** | `src/lib/linggo-core/` + `src/components/linggo/` | Agent 运行时内核 + 离开 Agent 就无意义的专属界面（抽屉、消息流、确认卡、时间线、设置弹窗）。 | 本仓库采用**源码复制分发**，下游不存在根级 `ui/` 目录；源码内只使用下游落盘后的有效路径（同目录 `./` 或 `@/` 别名），**禁止跨顶层目录写 `../../../ui/...`**。 |
| **Addons** | `addons/` | 纯粹的 8 个工具与能力插件（文档解析、图片处理、像素对比、视觉定位、混合 OCR、抓包、手游测试、实时视口）。 | 不绑死给 Core，按需独立安装。 |
| **Templates** | `templates/` | 面向宿主的起步模板（`adapter`、`api/linggo`、`LingGoMount.tsx`、`prisma`、`route-dot-wipe`）。 | 拷走后归宿主自由改业务代码。 |

### 2. 统一清单：`registry.json`（仓库根目录）

借鉴 shadcn Registry 的声明式模型，用一份根目录 `registry.json` 统一登记仓库内所有可分发项（Item），取代分散的目录硬编码与手动拷贝清单：

- **统一声明字段**：
  - `id`（键名）：模块标识（如 `dot-wipe`、`ui-base`、`ui-controls`、`core`、`core-starter`、`addon-doc-parser` 等）。
  - `type`：`ui:base` | `ui:effect` | `ui:control` | `core` | `template` | `addon`。
  - `ownership`（核心边界，支持项级默认 + 单文件级覆写）：
    - **`managed`（受控同步）**：写入锁文件并记录 SHA-256 哈希，支持一键升级、`verify` 校验与 `push-back` 回流；本地有修改时默认拦停防覆盖（`--force` 先备份再覆盖）。
    - **`owned`（shadcn 式自由修改）**：拷入宿主后归业务自由改造，后续 `sync` 绝不覆盖、不强制哈希一致（如 `core-starter` 的适配器/API 路由、`addon-doc-parser` 的 `route.ts`）。
  - `files`：`[{ source, target, kind?: "file" | "dir", ownership?: "managed" | "owned" }]`；目录展开时自动忽略 `.DS_Store`、`__pycache__`、`*.pyc`。
  - `registryDependencies`：声明内部模块依赖图。
  - `dependencies` / `optionalDependencies` / `systemDependencies`：声明 npm 或系统依赖（CLI 自动检测宿主 `package.json` 缺失项并打印精确安装命令，不静默修改宿主 `package.json`）。
  - `verifyRules`：可选确定性校验规则（如 `ui-base` 保留 `globalsCssImports`、`layoutContains`、`requireRealLingGoDrawer`）。

**共享文件唯一源机制**：
- `ui/effects/LingGoDotWipeOverlay.tsx` 注册为独立原子项 `dot-wipe`（`ownership: "managed"`，落盘 `src/components/linggo/LingGoDotWipeOverlay.tsx`）。
- **`ui-base` 与 `core` 共同声明 `"registryDependencies": ["dot-wipe"]`**。
- 无论宿主只装 `core`、只装 `ui-base`，还是同时安装并升级 `core`，依赖图都会自动包含 `dot-wipe` 并落盘到正确位置；`push-back` 也会按 `registry.json` 自动回流到唯一源 `ui/effects/LingGoDotWipeOverlay.tsx`。

#### 首批登记模块与精确落盘路径一览（共 16 项）

> 所有既有下游路径一字不改；新增落盘路径全部写死，避免执行阶段自行猜测。

| Item ID | 类型 | 默认归属 | 依赖 Item | 源路径 (`source`) → 下游默认目标路径 (`target`) |
| --- | --- | --- | --- | --- |
| `dot-wipe` | `ui:effect` | `managed` | — | `ui/effects/LingGoDotWipeOverlay.tsx` → `src/components/linggo/LingGoDotWipeOverlay.tsx` |
| `ui-base` | `ui:base` | `managed` | `dot-wipe` | 其余 7 个受控底座文件 → 原 `ui-shell/manifest.json` 对应 `target`（一字不改） |
| `ui-controls` | `ui:control` | `managed` | — | `ui/controls` (`dir`) → `src/controls` |
| `core` | `core` | `managed` | `dot-wipe` | `src/lib/linggo-core` (`dir`) → `src/lib/linggo-core`<br>`src/components/linggo` (`dir`) → `src/components/linggo` |
| `core-starter` | `template` | `owned` | `core` | `templates/adapter` (`dir`) → `src/lib/linggo-adapter`<br>`templates/api/linggo` (`dir`) → `src/app/api/linggo`<br>`templates/app/LingGoMount.tsx` → `src/components/LingGoMount.tsx` |
| `route-dot-wipe-nextjs` | `template` | `owned` | `dot-wipe` | `templates/route-dot-wipe/nextjs-RouteDotWipe.tsx` → `src/components/RouteDotWipe.tsx` |
| `route-dot-wipe-react-router` | `template` | `owned` | `dot-wipe` | `templates/route-dot-wipe/react-router-RouteDotWipe.tsx` → `src/components/RouteDotWipe.tsx` |
| `prisma-schema` | `template` | `owned` | — | `templates/prisma/linggo.prisma` → `prisma/linggo.prisma`（独立片段文件，不覆盖 `schema.prisma`） |
| `addon-image-tools` | `addon` | `managed` | — | `addons/image-tools` (`dir`) → `src/lib/linggo-adapter/addons/image-tools` |
| `addon-vision-locate` | `addon` | `managed` | — | `addons/vision-locate` (`dir`) → `src/lib/linggo-adapter/addons/vision-locate` |
| `addon-vision-diff` | `addon` | `managed` | — | `addons/vision-diff` (`dir`) → `src/lib/linggo-adapter/addons/vision-diff` |
| `addon-doc-parser` | `addon` | `managed` | — | `addons/doc-parser/parser.ts` (`managed`) → `src/lib/linggo-adapter/addons/doc-parser/parser.ts`<br>`addons/doc-parser/route.ts` (**覆写为 `owned`**) → `src/app/api/linggo/parse-file/route.ts` |
| `addon-live-viewport` | `addon` | `managed` | — | `addons/live-viewport/LiveViewportCard.tsx` → `src/components/common/LiveViewportCard.tsx`<br>`addons/live-viewport/mjpeg-stream.ts` → `src/lib/device/mjpeg-stream.ts` |
| `addon-vision-hybrid` | `addon` | `managed` | — | `addons/vision-hybrid` (`dir`) → `tools/linggo-addons/vision-hybrid` |
| `addon-net-observer` | `addon` | `managed` | — | `addons/net-observer` (`dir`) → `tools/linggo-addons/net-observer` |
| `addon-game-qa-kit` | `addon` | `managed` | — | `addons/game-qa-kit` (`dir`) → `tools/linggo-addons/game-qa-kit` |

### 3. 单一 CLI：`scripts/linggo.mjs`

提供 6 个核心子命令，覆盖从发现、安装、升级到回流校验的全生命周期：

```bash
node scripts/linggo.mjs list [--json]
node scripts/linggo.mjs add <item...> --target <dir> [--force] [--dry-run] [--no-lock]
node scripts/linggo.mjs sync --target <dir> [--items <item...>] [--force] [--dry-run] [--no-lock]
node scripts/linggo.mjs diff --target <dir> [--items <item...>]
node scripts/linggo.mjs push-back --target <dir> [--items <item...>] [--apply]
node scripts/linggo.mjs verify --target <dir> [--items <item...>]
```

关键行为硬约束（必须严格按此实现）：

1. **依赖自动展开**：`add core-starter` 自动按拓扑顺序展开 `dot-wipe` → `core` → `core-starter`；对每个 `file`/`dir` 做路径穿越与符号链接校验。
2. **目录级受控项（`kind: "dir"`）的升级、清理与整目录备份规则**（确保 `check-upgrade.mjs` 回退演练通过）：
   - 当 `sync --force`（含 `install.mjs --upgrade-core`）更新 `kind: "dir"` 的 `managed` 目录（如 `src/lib/linggo-core`、`src/components/linggo`）时：
     - **备份必须完整备份整个受控目录**到 `.linggo-backup/<timestamp>/<targetDir>`（绝不能只备份单次有差异的几个文件，否则整目录回退会丢失未改动文件）。
     - **更新按“合并后的预期文件清单”重建目录**：先汇总本次升级涉及的所有 Item（如 `core` + 其依赖 `dot-wipe`）落在该目录下的全部目标文件；清理该目录下不再属于任何已安装受控项的废弃孤儿文件，再写入全部最新受控文件，确保既不残存旧版死文件，也不会误删同目录下 `dot-wipe` 落盘的 `LingGoDotWipeOverlay.tsx`。
3. **无锁文件老项目的接管规则**：
   - 普通 `sync --target <dir>`（不带 `--items`）要求目标已有锁文件，否则报错提示先 `add`。
   - 当**显式传入 `--items <...>` 且带 `--force`**（包括 `install.mjs --upgrade-core`）时，允许在目标**尚无任何锁文件**的情况下直接接管升级指定 `managed` 项（先做整目录/受控文件备份，再写入最新文件）。
   - 若调用时传入 `--no-lock`（如旧入口 `install.mjs` 默认透传 `--no-lock`），则不强行向老项目新增 `linggo.lock.json`，避免给老项目工作区多出未预期文件。
4. **安全防覆盖与 `owned` 边界**：
   - `add` 遇到已存在文件默认拒绝（`--force` 先备份再覆盖）；
   - `sync` 遇到本地修改过的 `managed` 文件默认拦停并退出码 `2`（`--force` 先备份再覆盖）；
   - `sync` 与 `verify` **永远跳过 `owned` 文件**（如 `adapter`、`api/linggo`、`LingGoMount.tsx`、`doc-parser/route.ts`）。
5. **依赖体检**：`add` / `sync` 结束时比对目标 `package.json`，若缺少 `dependencies` 或 `optionalDependencies`，打印精确的 `npm install ...` 提示。
6. **路径映射兼容**：完整继承 `pathMap` 与 `verifyPaths`（支持 pnpm monorepo 多包目录与自定义布局入口）。

### 4. 双锁文件机制与旧脚本 100% 向后兼容

> 关键约束：**所有下游项目的落盘目标路径（`target`）一字不改**，`bbg-official-2026`、`web-gm-2026`、`game-test-sg`、`travel-bill`、`demo` 及 `runtime-bridge.mjs` 全部零断链。

#### 锁文件读写与联动规则（单一明确规则，禁止双锁漂移）

1. **两种锁文件并存定位**：
   - **`linggo.lock.json`（新统一锁）**：由 `scripts/linggo.mjs` 维护，记录已安装的 `items` 列表（如 `["dot-wipe", "ui-base", "ui-controls"]`）、`version` / `tag` / `commit` / `syncedAt`、`pathMap` / `verifyPaths`、`mode`（如有），以及所有已安装 `managed` 文件的 `sha256`。
   - **`linggo-ui.lock.json`（旧版 UI 兼容锁）**：由既有下游项目与 `scripts/sync-ui.mjs` 使用，格式保持完全不变（`"name": "linggo-ui"`、保留 `mode` / `pathMap` / `verifyPaths` / `sha256`），确保 `runtime-bridge.mjs` 的 `host_inspect: read_lock` 与存量宿主零感知。
2. **读取优先级**：
   - `linggo.mjs` 执行 `sync / diff / verify / push-back` 时：**优先读 `linggo.lock.json`**；若不存在，则自动回退读取 `linggo-ui.lock.json`（自动视为已安装 `["dot-wipe", "ui-base"]`，并继承其 `pathMap`、`verifyPaths` 与 `mode`）。
   - `linggo.mjs add` 在一个原本只有 `linggo-ui.lock.json` 的项目上首次写入 `linggo.lock.json` 时，会自动把原 `linggo-ui.lock.json` 中的 `ui-base` 记录、`pathMap`、`verifyPaths`、`mode` 完整继承进来，不会丢配置。
3. **双锁共存时的联动刷新（防止不同步）**：
   - 当旧命令 `scripts/sync-ui.mjs`（`init` / `sync`）更新了 `linggo-ui.lock.json` 时，如果同目录已存在 `linggo.lock.json`，**自动联动刷新 `linggo.lock.json` 里 `ui-base` / `dot-wipe` 的 `sha256` 与版本信息**。
   - 反之，当新命令 `scripts/linggo.mjs`（`add` / `sync`）更新了 `ui-base` 或 `dot-wipe`，且同目录已存在 `linggo-ui.lock.json` 时，**自动联动刷新 `linggo-ui.lock.json`**。
   - 这样无论团队成员混用新旧命令，两份锁文件里关于 UI 底座的哈希永远保持一致，不会互相报假警告。
4. **自定义模式（`isCustomMode`）校验修复**：
   - 保留 `lock.mode && lock.mode !== 'nextjs-ui-shell'` 判断不变。
   - 修复 `verify` 在自定义模式下查找上游文件的逻辑：除检查 `src/components/linggo/<文件名>` 外，同步按 `registry.json` 的所有受控文件源路径（如 `ui/effects/LingGoDotWipeOverlay.tsx`）匹配，彻底消除迁移后静默跳过校验的隐患。

#### 旧脚本薄封装（Adapter Shims，暂不删除）

| 旧脚本 | 底层委托 | 保留行为 |
| --- | --- | --- |
| `scripts/install.mjs` | 调用统一引擎 | 默认 = `add core-starter --no-lock`；`--core-only` = `add core --no-lock`；`--upgrade-core` = `sync --items core --force --no-lock`（整目录备份到 `.linggo-backup/`，不碰 `adapter`/`api`/`LingGoMount`，同时自动补齐 `dot-wipe`）。 |
| `scripts/sync-ui.mjs` | 调用统一引擎 | `init / sync / push-back / verify` 对应 `ui-base`（含 `dot-wipe`），保留全部参数、退出码、`linggo-ui.lock.json` 格式及联动刷新逻辑。 |
| `scripts/sync-from-host.mjs` | 调用统一引擎 | 回流 `core` 下 `src/components/linggo/` 文件；自动识别属于 `dot-wipe` 的 `LingGoDotWipeOverlay.tsx`（跳过并提示改走 `linggo.mjs push-back --items dot-wipe` 或 `sync-ui.mjs push-back`），杜绝双份文件复活。 |

---

## 三、精确目录重构对照表

| 原位置 | 新位置 | 归属 Item | 下游 `target` 路径 |
| --- | --- | --- | --- |
| `ui-shell/styles/globals-custom.css` | `ui/styles/globals-custom.css` | `ui-base` | `src/app/globals-custom.css`（不变） |
| `ui-shell/assets/logo-mark.png` | `ui/assets/logo-mark.png` | `ui-base` | `public/images/common/logo-mark.png`（不变） |
| `ui-shell/components/admin/AdminThemeProvider.tsx` | `ui/components/AdminThemeProvider.tsx` | `ui-base` | `src/components/admin/AdminThemeProvider.tsx`（不变） |
| `ui-shell/components/admin/AdminThemeToggle.tsx` | `ui/components/AdminThemeToggle.tsx` | `ui-base` | `src/components/admin/AdminThemeToggle.tsx`（不变） |
| `ui-shell/components/admin/AdminDotArrowIcon.tsx` | `ui/components/AdminDotArrowIcon.tsx` | `ui-base` | `src/components/admin/AdminDotArrowIcon.tsx`（不变） |
| `ui-shell/components/admin/AdminDotButton.tsx` | `ui/components/AdminDotButton.tsx` | `ui-base` | `src/components/admin/AdminDotButton.tsx`（不变） |
| `ui-shell/components/common/DotMatrixLoading.tsx` | `ui/effects/DotMatrixLoading.tsx` | `ui-base` | `src/components/common/DotMatrixLoading.tsx`（不变） |
| `ui-shell/components/linggo/LingGoDotWipeOverlay.tsx` + `src/components/linggo/LingGoDotWipeOverlay.tsx` | `ui/effects/LingGoDotWipeOverlay.tsx` | `dot-wipe`（**唯一源**） | `src/components/linggo/LingGoDotWipeOverlay.tsx`（不变） |
| `addons/admin-controls/` | `ui/controls/` | `ui-controls`（按需） | `src/controls/`（按需） |
| `ui-shell/manifest.json` | 合并升级为根目录 `registry.json` | 全仓统一清单 | — |

说明：
- `src/components/linggo/` 中的 `LingGoDynamicSkeleton.tsx`、`LingGoDotPerimeterOverlay.tsx`、`LingGoMark.tsx` 本期暂留原位以控制改动面；`index.ts`、`effects.ts`、`LingGoDynamicSkeleton.tsx` 继续保留 `from './LingGoDotWipeOverlay'`。
- `.gitignore` 已有 `__pycache__/` 与 `*.pyc`，无需改 `.gitignore`，仅清理本地残留的 `addons/*/__pycache__/` 即可。

---

## 四、展厅（`demo/`）同步改版方案

将当前顶部 5 个工程目录标签页重构为 **「左侧目录导航 + 右侧单主题画廊」**，并在每个模块顶部展示对应的统一 CLI 接入命令（如 `node scripts/linggo.mjs add ui-controls --target <项目>`）：

1. **概览**：一句话定位、三层架构 + 统一 Registry 说明、CLI 速查与真实「应用中心」三态卡片预览。
2. **基础规范**（`ui-base`）：亮 / 暗 / 极简蓝主题切换、中文后台字号阶梯、品牌标识 `LingGoMark`、9 点阵 SVG 箭头。
3. **按钮与交互**（`ui-base`）：`AdminDotButton` 全状态矩阵 + Mantine 统一交互手感对照。
4. **表单控件**（`ui-controls`）：6 个通用控件（`DatePicker`、`DateRangePicker`、`TimezoneTip`、`GroupedSelect`、`MultiTypeInput`、`MultiLangTabs`）分区展示并带实时值回显。
5. **动效**（`dot-wipe` / `ui-base` / `core`）：全屏六边形点阵扫光、DOM 驱动动态骨架屏、边框点阵流光、行内加载条与右下角同步胶囊。
6. **AI 助手（Core）**（`core` / `core-starter`）：`<LingGoDrawer />` 真实抽屉联动、SQLite 持久化状态与历史/确认工具列表。
7. **工具插件（Addons）**（8 个 `addon-*`）：实时视口、文档解析、图像工具、视觉对比、视觉定位，以及混合 OCR / 抓包 / 手游测试样例卡，附各自 `add addon-*` 命令。

### 布局与响应式要求
- 桌面宽屏（`1440px`）：固定左侧目录导航栏 + 右侧单主题画廊。
- 中窄屏（`768px` / `375px`）：左侧导航折叠为顶部抽屉按钮或横向可滚动导航条，确保右侧控件不被挤压或产生横向溢出。
- 保留全站刷新/切页扫光与动态骨架屏体验，确保三套主题渲染一致。

---

## 五、分阶段执行步骤与验收标准

### 阶段 1：目录收口与 `registry.json` 落地
- 使用 `git mv` 迁移 `ui-shell/*` → `ui/*`、`addons/admin-controls/` → `ui/controls/`；
- 删除重复文件 `src/components/linggo/LingGoDotWipeOverlay.tsx`；
- 清理本地残留的 `addons/*/__pycache__/`；
- 编写根目录 `registry.json`（完整覆盖 16 个 Item、精确落盘路径、依赖图与单文件 `ownership` 覆写）。

### 阶段 2：统一引擎、单一 CLI 与旧脚本收口
- 实现 `scripts/lib/registry-engine.mjs` 与 `scripts/linggo.mjs`；
- 重构 `scripts/install.mjs`、`scripts/sync-ui.mjs`、`scripts/sync-from-host.mjs` 为调用同一引擎的薄封装；
- 同步更新 `scripts/check-consumer.mjs`（拷贝 `src/components/linggo` 时通过统一引擎或补齐 `ui/effects/LingGoDotWipeOverlay.tsx`）；
- 编写 `scripts/linggo.test.mjs` 单元测试，覆盖：
  1. 拓扑依赖解析（`core-starter`、`ui-base`、`addon-doc-parser`、`route-dot-wipe-nextjs`）；
  2. `managed` 本地修改拦停（退出码 `2`）与 `--force` 整目录完整备份/孤儿清理；
  3. `owned` 文件永不被 `sync` 覆盖（含 `addon-doc-parser` 单文件覆写）；
  4. 无锁老项目 `--items core --force --no-lock` 接管升级；
  5. 双锁共存联动刷新与 `linggo-ui.lock.json`（含 `isCustomMode`）向后兼容校验；
  6. `push-back` 与 `sync-from-host.mjs` 唯一源回流防重复文件复活。

### 阶段 3：全链路自动化验收（全部必过，禁止跳过）
- `node --test scripts/linggo.test.mjs` 全部通过；
- `node --test scripts/runtime-bridge.test.mjs` 全部通过；
- `node scripts/check-consumer.mjs` 通过；
- `node scripts/check-upgrade.mjs` 通过；
- 对 `demo` 实测 `install.mjs --upgrade-core demo` → `sync-ui.mjs sync demo` → `sync-from-host.mjs demo`（只读）→ `sync-ui.mjs verify demo` → `linggo.mjs verify --target demo`，确认 0 报错 0 警告且无双锁冲突、无 `LingGoDotWipeOverlay.tsx` 假新增。

### 阶段 4：展厅改版、文档收口与下游只读验证
- 用 `node scripts/linggo.mjs add ui-controls --target demo --force` 同步展厅控件副本并重构 `demo/` 为左侧导航 + 右侧单主题画廊；
- 执行 `demo` `typecheck` 与 `build`；
- 启动展厅，在 **亮 / 暗 / 极简蓝** 三套主题与 **1440 / 768 / 375px** 三种视口下做真实浏览器视觉点检；
- 同步更新文档与版本号：`README.md`、`addons/README.md`、`addons/live-viewport/README.md`、`ui/controls/README.md`、`ui/controls/controls.css`、`skills/linggo-ui/SKILL.md`、`CHANGELOG.md`，并确保发版时 `package.deps.json`、`registry.json`、`CHANGELOG.md` 三处版本号一致；
- 对下游项目执行只读 `sync-ui.mjs verify` 确认零断链（覆盖标准 Next.js 与自定义模式宿主）；打 `v1.5.0` 标签前按需运行 `scripts/verify-release.sh v1.5.0`。

---

## 六、回退方案

- 本次重构不改动任何下游项目的 `target` 落盘路径，旧脚本与 `linggo-ui.lock.json` 保持完全兼容。
- 如需回退，只需在 `linggo` 仓库对本次重构提交执行 `git revert`，即可完整恢复原目录结构与旧脚本，下游项目无需任何改动。
