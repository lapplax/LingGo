# LingGo 宿主接入与扩展指南（v1.8）

本手册面向**把 LingGo 接到业务项目（宿主）里的开发者**，按「选型 → 最短跑通路径 → 3 条扩展槽最小示例 → 升级与排障」组织，不讲多余原理，照着抄就能跑通。

---

## 一、30 秒选型决策表

先根据项目阶段选一条起点（**两条生产路径的 `U1 / U2 / U3` 扩展槽均为按需选配，不强制装全**）：

| 场景 | 安装命令 | 落盘范围 | 适用对象 |
| :--- | :--- | :--- | :--- |
| **本地原型 / 演示** | `add core-starter` | `core` + 抽屉 UI + 内存模板路由 | 本地快速验证工具对话（无数据库、无生产鉴权） |
| **标准生产宿主（开箱即用）** | `add production-starter` | `core-runtime` + `server` + 抽屉 UI + 9 组生产 API + Prisma SQL | 新建或常规 Next.js 后台，直接使用官方抽屉与设置弹窗 |
| **重宿主（纯无头自定义）** | `add server` | 仅 `core-runtime` + `server`（零 UI 绑定） | 已有自有 UI、多步工作流状态机或自定义 API 路由的复杂项目 |

> 唯一区别只在「要不要官方抽屉 UI 与 9 个默认路由」；底层鉴权隔离、并发抢占锁、防重确认、崩溃恢复与 3 条扩展槽在两侧完全一致。

---

## 二、两条生产接入最短路径

### 路径 A：标准生产宿主（推荐起步）

```bash
# 1. 一键落盘生产模板、服务端骨架、抽屉 UI 与 MySQL 迁移脚本
node <LINGGO_REPO>/scripts/linggo.mjs add production-starter --target <宿主目录>

# 2. 按需补齐 npm 依赖（CLI 会自动提示缺失项）
npm install @earendil-works/pi-agent-core @earendil-works/pi-ai lucide-react sharp zod
```

接下来只需改宿主的 **2 处 `owned` 文件** + 跑迁移：
1. 实现 `src/lib/linggo-adapter/context.ts` 中的 `resolveLingGoContext`（接入你自己的登录态与 `scopeId` 权限判权，完整示例见 `examples/nextjs-production`）。
2. 将 `prisma/linggo-production.mysql.prisma` 合并进宿主 `prisma/schema.prisma` 并执行 `prisma/migrations/` 下的 SQL，使用数据库 `LingGoProductionStore` 实现。
3. 运行上线校验：
   ```bash
   node <LINGGO_REPO>/scripts/linggo.mjs verify --target <宿主目录> --profile production
   ```

### 路径 B：重宿主（纯无头 `server`，自有 UI 与自定义路由）

```bash
# 1. 只装零 UI 绑定的服务端与运行时底座（不落盘抽屉组件）
node <LINGGO_REPO>/scripts/linggo.mjs add server --target <宿主目录>

# 2. （可选）如果路由/适配器/迁移目录不在默认路径，自动探测生成 linggo.config.json
node <LINGGO_REPO>/scripts/linggo.mjs init --target <宿主目录> --profile headless
```

接下来在你自己的路由入口中按需调用 `createChatHandler` / `createConfirmHandler`（或 `guards.ts` 中的原子原语），最后同样运行：

```bash
node <LINGGO_REPO>/scripts/linggo.mjs verify --target <宿主目录> --profile production
```

---

## 三、3 条通用扩展槽最小可复制示例（均可选）

> 所有业务扩展代码一律放在宿主 `owned` 目录（如 `src/lib/linggo-adapter/` 或你的路由层），不要改 `src/lib/linggo-server/` 或 `src/lib/linggo-core/` 内的 `managed` 文件。

### 槽位 U1：上下文与字段透传（`<TExtras>` + `meta`）

适合透传设备 ID、当前页面、工单号或租户扩展字段：

```ts
import type { LingGoContextResolver, LingGoRequestContext } from '@/lib/linggo-server';

export interface MyHostExtras {
  deviceId?: string;
  tenantTier: 'free' | 'pro';
}

export const resolveMyContext: LingGoContextResolver<MyHostExtras> = async (req, body) => {
  const session = await requireMySession(req);
  return {
    requestId: req.headers.get('x-request-id') ?? crypto.randomUUID(),
    actor: { sub: session.userId, displayName: session.name, roles: session.roles },
    scopeId: String(body?.scopeId ?? session.defaultScopeId),
    permissions: new Set(['agent:use', 'agent:chat', 'agent:tool:execute']),
    extras: {
      deviceId: typeof body?.deviceId === 'string' ? body.deviceId : undefined,
      tenantTier: session.tier,
    },
  };
};

// 在任意工具或 handler 里强类型读取：
function readDeviceId(ctx: LingGoRequestContext<MyHostExtras>) {
  return ctx.extras?.deviceId;
}
```

### 槽位 U2：洋葱中间件与原子原语（`use()` + `guards`）

**示例 2a：确认前风控/归档锁拦截（拦截后不触发 `claimPendingAction`，卡片保持 `pending`）**

```ts
import {
  LingGoHttpError,
  createConfirmHandler,
  type LingGoExecutionMiddleware,
} from '@/lib/linggo-server';
import type { MyHostExtras } from './context';

const archiveGuard: LingGoExecutionMiddleware<MyHostExtras> = async (mwCtx, next) => {
  if (mwCtx.kind === 'confirm' && mwCtx.ctx.extras?.deviceId === 'archived-01') {
    throw new LingGoHttpError('DEVICE_ARCHIVED', '目标设备已归档，禁止执行高危操作', 409);
  }
  await next();
  // 在 next() 之后可向回包追加业务回执字段：
  mwCtx.extraReceipt.auditSynced = true;
};

export const confirmHandler = createConfirmHandler<MyHostExtras>({
  resolveContext: resolveMyContext,
  store: myMysqlStore,
  tools: myTools,
  middlewares: [archiveGuard],
});
```

**示例 2b：直接复用底层原语嵌进重宿主自定义路由**

当宿主路由自己已经校验过参数或拥有自定义响应格式时，可直接组合 `@/lib/linggo-server` 导出的原语：
- `runGuardedChatTurn`（抢占 `activeRunId` + `clientRequestId` 幂等 + 流式/异步执行）
- `guardConversationStream`（内存活跃 run 0-SQL 重连 + `afterSeq` 增量重放 + 兜底查库）
- `guardDeleteConversation` / `guardRewindConversation`
- `recoverInterruptedRuns`（服务启动时将遗留 `running` / `executing` 自动收敛为 `interrupted`）

### 槽位 U3：官方可选插件（按需加装，与 `server` 零路径冲突）

```bash
# 按需安装一个或两个，不装也不影响 server 编译
node <LINGGO_REPO>/scripts/linggo.mjs add addon-tool-loopback --target <宿主目录>
node <LINGGO_REPO>/scripts/linggo.mjs add addon-pi-runner --target <宿主目录>
```

1. **`addon-tool-loopback`**：高危确认执行完后自动以 `role: "tool"` 写回会话，让下一轮对话模型知道执行结果：
   ```ts
   import { createToolLoopbackMiddleware } from '@/lib/linggo-server/addons/tool-loopback';

   export const confirmHandler = createConfirmHandler({
     resolveContext: resolveMyContext,
     store: myMysqlStore,
     tools: myTools,
     middlewares: [archiveGuard, createToolLoopbackMiddleware()],
   });
   ```
2. **`addon-pi-runner`**：直接复用标准 `pi-agent-core` + `C1/C2` 视觉与上下文裁剪能力：
   ```ts
   import { createPiAgentChatRunner } from '@/lib/linggo-server/addons/pi-runner';

   const generateReply = createPiAgentChatRunner({
     resolveRuntimeConfig: async (ctx) => myLoadModelConfig(ctx),
     buildInstructions: () => '你是宿主的业务助手…',
     tools: myTools,
   });
   ```

---

## 四、日常升级、4→6 表迁移与排障速查

### 1. 日常升级（支持“只升后端不碰 UI”）

```bash
# 只读查看受控文件相对上游的差异
node <LINGGO_REPO>/scripts/linggo.mjs diff --target <宿主目录>

# 常规全量同步受控文件（若改过 UI/受控文件默认退出码 2 拦停）
node <LINGGO_REPO>/scripts/linggo.mjs sync --target <宿主目录>

# 重宿主或自定义 UI 的标准宿主：只同步服务端与纯运行时，完全跳过前端抽屉 UI
node <LINGGO_REPO>/scripts/linggo.mjs sync --target <宿主目录> --items server
```

### 2. 从 v1.7 4 张表升级到 v1.8 6 张表（MySQL）

- 若旧项目只有 4 张表，先执行 `templates/prisma/upgrades/v17_4_to_6_tables_mysql.sql` 补齐 `LingGoRun` 与 `LingGoToolExecution`；
- 再按你的 Prisma `relationMode` 二选一应用 v1.8 增量脚本（补充 `thinking`、`metaJson` 与 `LingGoRun` 标量统计索引）：
  - Prisma 模式（`relationMode = "prisma"`）：`templates/prisma/migrations/20261224000000_linggo_v18_mysql_prisma_mode/migration.sql`
  - 原生外键模式：`templates/prisma/migrations/20261224000000_linggo_v18_mysql_fk/migration.sql`

### 3. `verify --profile production` 必查 4 项

1. 已安装 `server` 核心，且未混装开发模板 `core-starter`。
2. `adapterDir`（默认 `src/lib/linggo-adapter`）与 `routeDirs`（默认 `src/app/api/linggo`）中**不得出现** `allowUnauthenticated`，`LINGGO_ENABLE_TEST_AUTH` 必须有 `NODE_ENV === 'production'` 硬熔断。
3. `store.ts` 不得残留内存版 `__linggoKitStore`。
4. 若存在 `prismaMigrationsDir` 下的 `.sql`，必须包含 `utf8mb4_bin` 与 `activeBizOpKey` 防重定义。

---

## 五、无本地 Clone：静态托管与 `--registry` 远程拉取

如果宿主机器没有拉取 `linggo` Git 仓库，可以把 LingGo 构建成纯静态 JSON 目录（无需后端服务），托管在公司内网静态站、OSS/S3、CDN 或 GitHub Pages 上，通过 CLI 或 MCP 直接远程安装与升级。

### 1. 发布静态 Registry（在 LingGo 仓库执行）

```bash
node scripts/build-registry-dist.mjs --out dist/registry
# 或通过统一 CLI：
node scripts/linggo.mjs build-registry --out dist/registry --base-url https://registry.example.com/linggo
```

产物包含 `index.json`、`registry.json`、`llms.txt` 与逐模块 `items/<id>.json`（文本按 UTF-8、图片按 Base64 打包，并附带每个文件的 `sha256`）。将 `dist/registry/` 目录整体部署到任意静态 Web 服务即可。

### 2. 宿主远程初始化与安装

```bash
# 1) 初始化宿主配置并记住远程源（之后 add / sync / diff / verify 可省略 --registry）
node linggo.mjs init --target <宿主目录> --registry https://registry.example.com/linggo

# 2) 拉取并安装模块（会逐文件校验 SHA-256）
node linggo.mjs add production-starter --target <宿主目录>
# 纯无头重宿主：
node linggo.mjs init --target <宿主目录> --profile headless --registry https://registry.example.com/linggo
node linggo.mjs add server --target <宿主目录>
```

- 若静态源需要私有鉴权（如内网 Nginx / OSS Bearer 校验），在宿主终端设置环境变量：
  ```bash
  export LINGGO_REGISTRY_TOKEN=your-bearer-token
  ```
- **注意**：`push-back` 需要把改动回写到上游仓库，因此只能在拥有本地 LingGo Git 仓库的环境下运行，不支持远程 `--registry` URL。

### 3. MCP 远程模式

只需要在客户端配置中为 `linggo-mcp.mjs` 传入 `--registry` 或设置 `LINGGO_REGISTRY`（私有源加配 `LINGGO_REGISTRY_TOKEN`），AI 助手即可在无本地 `linggo` 源码的宿主工程中直接调用 `linggo_list_items` / `linggo_get_item` / `linggo_add_items` / `linggo_sync`：

```json
{
  "mcpServers": {
    "linggo": {
      "command": "node",
      "args": ["/path/to/linggo-mcp.mjs", "--registry", "https://registry.example.com/linggo"],
      "env": {
        "LINGGO_REGISTRY_TOKEN": "your-bearer-token"
      }
    }
  }
}
```
