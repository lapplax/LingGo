# LingGo Kit 变更记录

## 1.8.0 · 2026-12-24

通用宿主底座解耦、`U1/U2/U3` 扩展槽、Waves 1–3 全栈性能优化与 shadcn 式零 Clone 分发就绪。

- **双层底座与双宿主架构（`core-runtime` + `server`）**：从 `core` 拆出零 React/UI 绑定的纯运行时 `core-runtime`，并新增 `server`（鉴权上下文、并发抢占锁、幂等重连、崩溃恢复、`guards.ts` 原子原语与 `use()` 洋葱中间件）。标准生产宿主（`production-starter`）与无头重宿主（`server`）共享同一套服务端契约，且 `linggo sync --items server` 支持仅升级后端不碰宿主 UI。
- **三条通用扩展槽与官方可选插件（23 个分发模块）**：
  - `U1` 泛型上下文 `LingGoRequestContext<TExtras>` 与消息/确认卡 `meta` 透传；
  - `U2` `LingGoExecutionMiddleware<TExtras>`（`/confirm` 拦截在 `claimPendingAction` 之前执行）与 `guards` 原子原语；
  - `U3` 独立可选插件 `addon-tool-loopback`（确认后回环写入 `role: "tool"`）与 `addon-pi-runner`（标准 `pi-agent-core` + `C1/C2` 执行器）。
- **Wave 1 性能与 MySQL 4→6 表迁移**：新增上下文动态裁剪（`C1`）、视觉附件缩略/分辨率档位控制（`C2`）、运行中 `/stream` 0-SQL 内存热流与 `afterSeq` 增量重放（`C3`）及 `LINGGO_SKIP_RECOVER` 开关；补齐 `v17_4_to_6_tables_mysql.sql`、`v18` Prisma/FK 双模式迁移脚本，修复 `relationMode = "prisma"` 下 `rewindConversation` 遗留孤儿 `LingGoPendingAction` 问题，并对齐 `LingGoSettingsModal` 双模配置持久化。
- **Wave 2 前端抽屉与渲染引擎性能重构（战场 A）**：
  - 新增 `streaming-store.ts` 外置流式状态与 `rAF` 帧合批，`LingGoDrawer` 历史消息列表与流式输出通过 `React.memo` 与 `useSyncExternalStore` 彻底隔离，并补充 `content-visibility: auto` 与 `?afterSeq=N` 增量恢复；
  - 新增 `markdown-blocks.ts` 顶层语法块切分与 512 项有界 LRU 块级缓存，`LingGoMarkdown` 流式仅重解析尾块；
  - `LingGoDotPerimeterOverlay` 抽离全局单例暗色主题 `MutationObserver`、`hoverOnly` 懒挂载 `<canvas>` / `ResizeObserver` 并复用静态 `Path2D`；`DotMatrixLoading` 新增 `120ms` 防闪烁延迟显示以消除快响应首屏骨架卡顿。
- **Wave 3 Addons 算子与流式传输优化（战场 B & D）**：
  - `vision-hybrid/pixel_match.py` 新增可选 NumPy 2D FFT 互相关 + 积分图粗搜与向量化精搜/红点/色彩阈值检测（缺 NumPy 时无缝回退 Pillow），`vision_ocr.swift` 默认启用 Neural Engine/GPU 加速并保留 `--cpu-only` 开关；
  - `vision-locate/slice-matcher.ts` 新增零拷贝 RGBA 裁切（`cropRgba`/`resizeRgba`）、紧凑 `Int32Array` 采样点、Branch-and-Bound 早停与 4 路并发；`vision-diff/pixel-diff.ts` 支持单遍解码、相同帧零差异短路、`compressionLevel` 默认 `1` 与 `emitDiffImage` 可选关闭；
  - `doc-parser/parser.ts` 对 `.xlsx` 优先采用 `ExcelJS.stream.xlsx.WorkbookReader` 流式提前截断；`net-observer/net_observer.py` 新增 `parse_pcap_stream` 二进制 pcap 流直解、`threading.Condition` 毫秒级唤醒与 `protocol-map.json` `mtime` 缓存；`game-qa-kit/state_engine.py` 复用持久 `adb shell` 点击通道与硬链接截图复用；`live-viewport/mjpeg-stream.ts` 采用零拷贝 `Uint8Array` 分片推流与抓帧耗时帧率补偿。
- **宿主引导、架构图示与零 Clone 静态远程 Registry**：
  - 为 `registry.json` 核心条目增加内联 `docs`，新增 `linggo init`（探测生成 `linggo.config.json`）、[宿主接入指南](docs/host-integration-guide.zh.md)、[`skills/linggo-host/SKILL.md`](skills/linggo-host/SKILL.md) 与 3 张系统架构/目录/流转 SVG（`docs/assets/`）；
  - 新增 `scripts/build-registry-dist.mjs`、`scripts/lib/remote-registry.mjs` 与 `linggo build-registry`，支持 CLI 与 `linggo-mcp.mjs` 通过 `--registry` / `LINGGO_REGISTRY` / `linggo.config.json`（私有源配合 `LINGGO_REGISTRY_TOKEN`）远程拉取静态 Registry 并逐文件校验 SHA-256。

## 1.6.2 · 2026-12-21

- 局部同步、追加安装和旧版 UI 双锁同步只更新本次核对过的受控文件，避免覆盖其他模块的本地修改。旧版 UI 初始化与回流会展开组合包依赖。
- 旧项目核心升级记录跨目录文件清单。新增 `install.mjs <项目> --rollback-core <备份时间戳>`，回退前校验备份与升级后的修改。
- 修复 MCP 读取源码、预演和依赖报告，预演与安装共用同一套冲突检查。统一六个工具的参数校验。
- 统一版本显示、安装说明与测试入口。发布校验改为对同一份标签归档运行单测、新装及旧版升级回退演练。

## 1.6.1

- 新增文档站和支持六个工具的 stdio MCP 服务。

## 1.6.0

- 拆分通用视觉令牌与 Mantine 适配层。核心抽屉和 8 个插件可独立于 Mantine 使用，分发清单扩展到 18 项。

## 1.5.0 · 2026-12-18

仓库目录分类收口、统一 `registry.json` + 单一 CLI 分发引擎与展厅全面改版（对既有下游项目零断链）。

- **三层源码目录与唯一源收口**：`ui-shell/` 迁移至 `ui/`（`styles/`、`components/`、`effects/`、`assets/`），`addons/admin-controls/` 迁移至 `ui/controls/`；移除 `src/components/linggo/LingGoDotWipeOverlay.tsx` 重复副本，将 `ui/effects/LingGoDotWipeOverlay.tsx` 收口为 `dot-wipe` 全仓唯一源；`addons/` 聚焦 8 个纯工具与 QA 插件。
- **统一清单 `registry.json` 与单一 CLI（`scripts/linggo.mjs`）**：登记全部 16 个可分发 Item、拓扑依赖（`ui-base` 与 `core` 共依 `dot-wipe`）、`managed` / `owned` 归属边界（支持如 `addon-doc-parser` 的 `route.ts` 单文件 `owned` 覆写）及依赖体检；提供 `list` / `add` / `sync` / `diff` / `push-back` / `verify` 6 个子命令。
- **双锁兼容与旧脚本薄封装**：`scripts/install.mjs`、`scripts/sync-ui.mjs` 与 `scripts/sync-from-host.mjs` 全部重构为 `scripts/lib/registry-engine.mjs` 薄封装；支持 `linggo.lock.json` 与 `linggo-ui.lock.json` 继承及共存联动刷新、`kind: "dir"` 整目录备份与孤儿清理、无锁老项目 `--no-lock` 接管，以及自定义 `isCustomMode` 按 `registry.json` 校验修复。
- **展厅（`demo/`）重构为「左侧目录导航 + 右侧单主题画廊」**：新增概览、基础规范、按钮与交互（`AdminDotButton` 全状态矩阵）、表单控件、动效、AI 助手（Core）与工具插件（8 个 `addon-*`）7 个导航主题，附可一键复制 CLI 命令条并适配桌面与窄屏响应。
- **文档与测试收口**：同步更新 `README.md`、`addons/README.md`、`addons/live-viewport/README.md`、`ui/controls/README.md` 与 `skills/linggo-ui/SKILL.md`；新增 `scripts/linggo.test.mjs` 6 项单元测试与 `check-consumer.mjs` / `check-upgrade.mjs` 全链路验收。

## 1.4.5 · 2026-12-18

新增框架无关的受控点阵方向按钮组件 `AdminDotButton`（`ui-shell` 升级至 `1.4.5`），彻底收口返回/前进/入口按钮的混用问题。

- **新增受控组件 `AdminDotButton`（`ui-shell/components/admin/AdminDotButton.tsx`）**：不依赖 Mantine 私有类名，统一支持 `direction="left|right|none"`、`tone="default|fresh|archived"`、`size="sm|md"`、`fullWidth` 与 `loading`，自动适配亮/暗/极简蓝全主题与 `prefers-reduced-motion`。
- **框架无关样式底座（`.bbg-dot-btn`）**：保证左向返回与右向进入按钮在高度、圆角、底色、边框与点阵扫光上像素级一致，同时保留原有 `.bbg-back-btn` / `.bbg-enter-btn` 规则向后兼容历史接入方。

## 1.4.4 · 2026-12-18

统一 `ui-shell` 应用中心入口按钮常驻底色与点阵底纹，修复 Mantine v9 `<Button>` 伪元素覆盖问题（`ui-shell` 升级至 `1.4.4`）。

- **统一常驻底色与边框**：`.bbg-hub-enter-btn` 暗色/亮色/极简蓝底色、边框与悬停态全面对齐 `.bbg-back-btn` 哑光质感。
- **修复 Mantine `Button::before` 模糊与权重覆盖**：显式重置 Mantine 内置 `filter: blur(12px)` 与 `inset: -1px`，提升 `.mantine-Button-root.bbg-enter-btn` 选择器权重并补齐 `cursor: pointer`，确保右侧常驻点阵底纹、悬停展开、扫光与箭头动效完整生效。

## 1.4.3 · 2026-12-18

修复 `ui-shell` 点阵扫光按钮（`.bbg-back-btn` / `.bbg-enter-btn`）悬停与点击时的文字发糊问题（`ui-shell` 升级至 `1.4.3`）。

- **消除半像素重采样发糊**：移除悬停态按钮 `translateY(-0.5px)` 与文字 `translateX(±1.5px)` 半像素位移，按压态改为整像素 `translateY(1px)`，保持中文笔画始终对齐整像素网格。
- **独立隔离扫光图层并收柔高光**：为底层点阵与扫光伪元素单独开启 `translateZ(0)` / `backface-visibility: hidden` 合成层，避免连带文字切换渲染层，同时适当调柔扫光点透明度以保证文字锐利清晰。

## 1.4.2 · 2026-12-18

沉淀 `bbg-official-2026` 后台点阵方向箭头组件、返回/入口按钮全套微动效与 Mantine v9 统一交互动效到 `ui-shell/` 受控壳层（`ui-shell` 升级至 `1.4.2`）。

- **新增受控组件 `AdminDotArrowIcon`（`ui-shell/components/admin/AdminDotArrowIcon.tsx`）**：9 点阵 SVG 方向箭头，支持 `direction="left" | "right"` 水平镜像与 `22ms` 错峰波浪前冲，已注册至 `ui-shell/manifest.json`。
- **返回与入口按钮整套微动效（`ui-shell/styles/globals-custom.css`）**：统一 `.bbg-back-btn`（左侧返回应用中心）与 `.bbg-enter-btn`（右侧应用中心卡片主入口，含已归档态 `.bbg-hub-enter-btn-archived`）的点阵底纹展开、方向扫光（`@keyframes bbg-back-scan-rtl` / `bbg-enter-scan-ltr`）、文字与箭头轻视差、按压回弹、深浅色与极简蓝全主题适配以及 `prefers-reduced-motion` 降级。
- **Mantine v9 统一动效精调（`ui-shell/components/admin/AdminThemeProvider.tsx`、`globals-custom.css`）**：统一 `MOTION_EASE_OUT` 缓动曲线、`Modal`/`Drawer`/`Menu`/`Popover`/`Select`/`Tooltip`/`Accordion`/`SegmentedControl` 过渡参数，以及按钮按压缩放与弹层阴影。
- **规范同步**：更新 `skills/linggo-ui/SKILL.md`，补齐 `AdminDotArrowIcon.tsx` 受控清单与 `bbg-back-btn` / `bbg-enter-btn` 标准接入写法。

## 1.4.1 · 2026-12-18

新增零业务耦合的通用后台表单控件可选插件包（`addons/admin-controls/`）。

- **通用后台表单控件包（`addons/admin-controls/`）**：新增单时间点选择器 `DatePicker`（日历、时分秒微调、快捷项）、时间范围选择器 `DateRangePicker`（14 组常用预设区间）、零依赖多时区实时换算提示条 `TimezoneTip`、多分组标签页单/多选器 `GroupedSelect`（搜索、全选本组、直填 ID 回车追加与计数角标）、分段切换+文本输入组合查询框 `MultiTypeInput`、多语言标签页表单容器 `MultiLangTabs`（已填圆点提示与必填校验）及配套微动效样式 `controls.css`。
- **插件总览更新**：`addons/README.md` 同步更新至 9 个按需可选插件；本次未改动 `ui-shell/` 受控壳层文件（保持 `1.4.0`）。

## 1.4.0 · 2026-12-17

统一收口仓库总版本、`ui-shell` 壳层版本与今日全部新增能力（`v1.4.0` 正式发布，对齐 `ui-shell` `1.4.0`）。

- **LingGo UI 受控壳层与双向同步**：新增 `ui-shell/`、`scripts/sync-ui.mjs`（支持 `init` / `sync` / `push-back` / `verify` 与 SHA-256 防覆盖护栏）及随库规范 `skills/linggo-ui/SKILL.md`；统一中文后台字号阶梯（`h2=20px`、正文/表单/表格 `13px~14px`、辅助兜底 `12px`），修复暗黑模式 Switch 对比度，新增应用中心待初始化卡片高亮样式（`.bbg-hub-card-fresh` / `.bbg-hub-enter-btn-fresh`）。
- **视觉动效层与动态骨架屏**：新增 `src/components/linggo/effects.ts` 动效统一入口、全屏六边形点阵扫光 `LingGoDotWipeOverlay` 与路由模板，新增框架无关 DOM 驱动的 `LingGoDynamicSkeleton` 与过渡壳层，修复 `LingGoMark` 在反色实心按钮上的 `tone="current"` 对比度。
- **跨项目与多包兼容**：`scripts/sync-ui.mjs` 支持 `pathMap` / `verifyPaths` 多包路径映射、Next.js App Router 布局自动探测，以及自定义 `mode` 锁文件通用哈希校验与上游漂移对比。
- **Agent 持久化硬规范**：随库规范与 `verify` 校验新增强制规则，接入 Agent 时禁止保留纯内存版 `__linggoKitStore`，必须使用真实数据库持久化（MySQL / PostgreSQL / SQLite）。
- **4 个全新可选插件（Add-ons）**：新增 `addons/live-viewport/`（16:9 实时直播视口 + MJPEG 推流，Live/Static 采用 `SegmentedControl`）、`addons/vision-hybrid/`（macOS Vision OCR + 红点/色彩/模板混合定位）、`addons/net-observer/`（只读被动 TCP 抓包与协议映射）和 `addons/game-qa-kit/`（标准化手游测试状态机与用例契约）。`addons/` 共收录 8 个按需可选插件。
- **Runtime Bridge 跨项目只读治理**：`scripts/runtime-bridge.mjs` 新增白名单（`bbg-official-2026`、`web-gm-2026`、`game-test-sg`、`travel-bill`）、受控 `sync_from_host` / `sync_ui` / `host_status` 动作，以及纯只读 `host_inspect`（`read_lock` / `list_dir`）与路径穿越拦截，5 项单测全部通过。

## 1.1.0 · 2026-12-15

首个正式独立发布版本（已完成独立空白新装、BBGame 宿主接入与回退、旧版升级与回退全套 L2 验收）。

- 通用核心与 UI 与 `v1.1.0-rc.2` 保持二进制一致，支持通过 `node scripts/install.mjs <项目路径> --upgrade-core` 显式升级核心与 UI，自动备份旧版至 `.linggo-backup/` 且绝不触碰项目适配器、API 路由与鉴权逻辑。
- 新增 `scripts/check-upgrade.mjs` 自动化验证旧版接入方升级、自定义鉴权/业务工具保留与一键回退演练。
- 宿主仓库旧副本 `packages/linggo-kit/` 已移除并停用反向同步流程，通用源码统一在本独立仓库维护。

## 1.1.0-rc.2 · 2026-12-14

文档解析、配置与费率操作显式发送当前作用域。需要按站点隔离的宿主应传入 scopeId，并在服务端复核权限。兼容性、依赖与安装步骤同 rc.1，回退时恢复 rc.1 的核心与 UI。强制显式站点的宿主回退后须停用不带目标的操作。

## 1.1.0-rc.1 · 2026-12-14

独立 Git 仓库的本地候选版。维护者为本地项目所有者，只有维护者可生成发布标签。暂不开放远程访问、推送或发布 npm 包。

- 通用源码来自宿主提交 `74d8ee5` 的核心和 UI，包含迁移时的配置只读显示调整。分发目录来自套件历史版本 `a582233`，本次修复路由模板、存储适配器及示例。文件清单以本地标签对应的 Git 树为准。
- 在 Node 26.10.0、Next 16.4.6 和 React 19.3.0 上核验，Pi 依赖要求 Node 22.19.0 或更高。依赖清单见 package.deps.json，示例锁定版本见 examples/nextjs/package-lock.json。
- 聊天、停止和重连统一使用带用户和作用域的核心接口，单人内存示例只供本机验证。确认需要明确选择，领取时校验过期与重复操作，历史会话保留确认卡片、统计及思考内容。
- 从早期模板迁移时，先对照 templates/adapter/store.ts 及 templates/api/linggo 更新旧名称和参数。旧模板中 getActiveAgentRun、registerActiveAgentRun 等名称不能直接使用。保留接入方的鉴权、API、适配器及业务工具，不允许执行全目录覆盖。
- 抽屉默认调用 /api/linggo，上传默认 /api/upload，客户端错误上报默认关闭。宿主通过 apiBasePath、uploadUrl 和 errorLogUrl 显式配置。
- 升级前保存项目的核心、UI、适配器和接口版本。安装后分别执行类型检查、构建、聊天、确认、断开重连、停止与历史读取。任一失败时恢复同一旧版本的上述目录和锁文件并复测。实际接入方升级验证未完成前保留候选标识。

## [1.6.0] - 2026-12-18

### 跨框架美术风格底座与零框架 Core / Addons 解耦
- **美术风格层独立（零 Mantine 依赖）**：将 `ui/styles/globals-custom.css` 拆分为框架无关视觉令牌与点阵资产 `ui/styles/tokens.css`（同时响应 `data-bbg-scheme="dark"` / `data-mantine-color-scheme="dark"` 与 `data-bbg-theme="blue"` / `data-admin-theme="blue"`）和 Mantine 专属覆写 `ui/styles/mantine-overrides.css`，保留 `globals-custom.css` 为聚合入口以 100% 兼容存量宿主。
- **Registry 细粒度拆包**：新增零 Mantine 的 `ui-tokens` 与 Mantine 适配层 `ui-mantine`，原 `ui-base` 保留为向后兼容组合包（依赖 `ui-tokens` + `ui-mantine`）。`AdminThemeProvider` / `AdminThemeToggle` 同步写入 `data-bbg-theme` 与 `data-bbg-scheme`。
- **Agent 套件（Core 抽屉）彻底去 Mantine 化**：新增零框架内部原语 `src/components/linggo/LingGoPrimitives.tsx`，将 `LingGoDrawer`、`LingGoSettingsModal`、`LingGoPendingActionCard`、`LingGoTimelineBlocks` 全部改写为纯 React + `tokens.css` 自包含实现，移除了 `core` 的 `@mantine/core` / `@mantine/hooks` 依赖，任意框架项目均可直接 `add core` 开箱即用。
- **全部 8 个 Addons 100% 零 UI 框架依赖**：`addons/live-viewport/LiveViewportCard.tsx` 改写为纯 React + 原生 Portal Lightbox 实现，移除 `@mantine/core` 依赖。

