---
name: linggo-host
description: 指导 AI 助手在任意宿主项目中接入、扩展或升级 LingGo v1.8（支持标准生产宿主 production-starter 与重宿主纯无头 server + U1/U2/U3 扩展槽），并通过 MCP 或统一 CLI 完成校验。
---

# LingGo 宿主接入与扩展规范（面向宿主项目 AI 助手）

当你在宿主业务项目中接入、定制或升级 LingGo 时，按以下顺序执行。

## 第一步：先探查宿主，再选接入路径

先检查目标宿主仓库现状（不要凭空猜测）：
- 是否已有 `linggo.lock.json` / `linggo.config.json`？
- 是否已有自有聊天 UI、自定义 API 路由目录或自定义状态机？
- `prisma/schema.prisma` 与 `package.json` 的真实结构是什么？

按以下决策二选一（`core-starter` 仅用于本地内存演示，严禁用于多用户生产）：

| 宿主形态 | 安装命令 / MCP 参数 | 说明 |
| :--- | :--- | :--- |
| **标准生产宿主**（使用官方抽屉 UI + 9 个默认 API 路由） | `production-starter`（可选加 `ui-base`） | 开箱拥有 `<LingGoDrawer />`、`LingGoSettingsModal`、生产 API 模板与 Prisma SQL |
| **重宿主 / 无头宿主**（已有自有 UI 或自定义路由） | `server` | 仅落盘零 UI 绑定的 `core-runtime` + `server`，不触碰前端组件目录 |

> 扩展槽 `U1`（`<TExtras>`/`meta`）、`U2`（`use()`/`guards`）、`U3`（`addon-tool-loopback`/`addon-pi-runner`）对两条路径均**按需选配**，不要为了形式把未用到的插槽或插件全装上。

## 第二步：优先使用 LingGo MCP 或统一 CLI（禁止手抄核心源码）

- **若工作区已配置 `linggo` MCP（`scripts/linggo-mcp.mjs`）**：
  1. 用 `linggo_list_items` 查看可用模块；
  2. 用 `linggo_get_item` 查看目标模块依赖与精确文件契约（需要看详情时传 `filePath`）；
  3. 用 `linggo_plan_install` 预演文件写入与缺失 npm 依赖；
  4. 用 `linggo_add_items` 安装（或 `linggo_sync` 升级）；
  5. 若宿主机没有本地 `linggo` Git 仓库，MCP 可通过 `--registry <url>` 或环境变量 `LINGGO_REGISTRY`（私有源加 `LINGGO_REGISTRY_TOKEN`）从静态远程源拉取。
- **使用 CLI（`<LINGGO_REPO>/scripts/linggo.mjs`）**：
  1. 若宿主路由/适配器/迁移不在默认路径，或需绑定远程静态源，先运行 `node <LINGGO_REPO>/scripts/linggo.mjs init --target <HOST_DIR> [--registry <URL>]` 生成 `linggo.config.json`；
  2. 安装：`node <LINGGO_REPO>/scripts/linggo.mjs add <items...> --target <HOST_DIR>`（远程源可传 `--registry <URL>`，或已在 `linggo.config.json` / `LINGGO_REGISTRY` 配置；私有源通过 `LINGGO_REGISTRY_TOKEN` 鉴权），并按输出中的 `下一步指引` 与缺失 npm 依赖处理；
  3. 仅升级后端而不覆盖宿主 UI 改动：`node <LINGGO_REPO>/scripts/linggo.mjs sync --target <HOST_DIR> --items server`；
  4. 静态产物发布由 LingGo 上游仓库执行：`node scripts/linggo.mjs build-registry --out dist/registry`。

## 第三步：严守 `managed` / `owned` 边界

1. **禁止直接修改 `managed` 目录以塞入业务逻辑**：
   - `src/lib/linggo-core/*`、`src/lib/linggo-server/*`、`src/components/linggo/*` 均属上游受控文件；在此加业务代码会导致下次 `sync` 被拦截或覆盖。
2. **业务定制全部留在 `owned` 目录并通过 3 条扩展槽接入**：
   - **U1 上下文槽**：在宿主 `resolveContext` 注入 `LingGoRequestContext<TExtras>`，在消息/确认卡中附带 `meta`。
   - **U2 中间件与原子原语**：用 `LingGoExecutionMiddleware<TExtras>` 挂载 `createConfirmHandler({ middlewares })` 或 `createChatHandler({ middlewares })`（确认拦截务必放在 `await next()` 之前，这样 `claimPendingAction` 不会误锁卡片）；重宿主自定义路由直接组合 `runGuardedChatTurn`、`guardConversationStream`、`guardDeleteConversation`、`guardRewindConversation`。
   - **U3 官方可选插件**：需要确认结果回环写回上下文时安装 `addon-tool-loopback`；需要开箱模型执行器时安装 `addon-pi-runner`。详见 `<LINGGO_REPO>/docs/host-integration-guide.zh.md`。
3. **如确需给上游补通用能力**：先评估是否真属跨项目通用能力，改完后走 `linggo.mjs push-back` 回流到 LingGo 唯一源，不要把分叉留死在宿主里。

## 第四步：生产安全底线与必跑验收

在完成集成或修改后，交付前**必须**满足：
- 真实鉴权与多租户隔离（禁止出现 `allowUnauthenticated`；`LINGGO_ENABLE_TEST_AUTH` 必须仅在 `NODE_ENV !== 'production'` 时生效）。
- 真实数据库持久化（禁止生产使用内存 `__linggoKitStore`；若从 v1.7 4 表升级到 v1.8 6 表，按宿主 `relationMode` 应用 `templates/prisma/upgrades/v17_4_to_6_tables_mysql.sql` 与对应 v1.8 SQL 迁移）。
- 运行确定性生产校验与宿主类型检查：
  ```bash
  node <LINGGO_REPO>/scripts/linggo.mjs verify --target <HOST_DIR> --profile production
  ```
  随后在宿主根目录运行 TypeScript 类型检查（如 `npm run typecheck` / `npx tsc --noEmit`）确认零报错。
