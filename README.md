# LingGo Kit（灵构 Agent & UI 开箱即用套件）

一套面向 **Next.js App Router / React** 项目的源码复制分发套件，按 **UI（视觉底座与后台控件） / Core Runtime（零 UI 运行时内核） / Server（多租户生产服务端骨架） / Addons（10 个按需插件） / Templates（起步模板）** 模块化组织，由根目录 `registry.json` 统一声明依赖与受控边界，通过单一 CLI `scripts/linggo.mjs` 完成安装、同步、差异比对、回流与校验。

---

## 本地候选版与验证

使用 Node 22.19 以上版本。在本仓库运行 `node scripts/check-consumer.mjs`，会在临时目录独立安装、编译、构建并以本机模拟模型测试 HTTP 流程，结束后清理。设置 `LINGGO_CHROME` 为 Chrome 可执行文件的绝对路径可附加浏览器打开抽屉检查。模板为单人内存示例，没有生产鉴权，请只在回环地址试用。

在已准备好依赖和路径别名的空白项目中，推荐使用统一 CLI：

```bash
node scripts/linggo.mjs list
node scripts/linggo.mjs init --target /path/to/project          # 自动探测目录生成 linggo.config.json
node scripts/linggo.mjs add production-starter --target /path/to/project
# 或纯无头重宿主：
node scripts/linggo.mjs add server --target /path/to/project
# 仅本地开发演示（零鉴权）：
node scripts/linggo.mjs add core-starter --target /path/to/project
```

> **快速上手文档**：
> - 开发者接入、选型表与 `U1 / U2 / U3` 扩展槽最小代码模板：见 **[宿主接入与扩展指南](./docs/host-integration-guide.zh.md)**
> - 在宿主项目里使用 AI 助手协作接入/升级：加载 **[`skills/linggo-host/SKILL.md`](./skills/linggo-host/SKILL.md)** 或连接 **`scripts/linggo-mcp.mjs`**

也可继续使用向后兼容的旧入口 `node scripts/install.mjs /path/to/project`（默认等价于 `add core-starter --no-lock`；`--core-only` 安装核心、抽屉与对应的公共 UI 依赖；`--upgrade-core` 升级受控核心并自动备份至 `.linggo-backup/`）。目标已存在时默认拒绝覆盖。

---

## 一、三层架构与受控边界（先看懂这一张表）

套件严格采用 **“受控通用层（`managed`） + 宿主自由改造层（`owned`）”** 分离设计。通过 `registry.json` 声明每个模块的落盘路径与归属权：

| 仓库目录 | 定位 | 下游默认落盘目录 | 归属策略 | 升级时行为 |
| :--- | :--- | :--- | :--- | :--- |
| `ui/` | 主题令牌、点阵按钮/箭头、全屏扫光唯一源 `dot-wipe`、后台表单控件 `ui-controls` | `src/app/globals-custom.css`、`src/components/admin/*`、`src/components/common/*`、`src/components/linggo/LingGoDotWipeOverlay.tsx`、`src/controls/*` | **`managed`** | SHA-256 护栏同步；本地改动默认拦停（`--force` 先备份再覆盖） |
| `src/lib/linggo-core/` | 纯 Agent 运行时内核（`core-runtime`：流式增量、图片 LRU、$O(N)$ 裁剪、计费，零 UI 依赖） | `src/lib/linggo-core/` | **`managed`** | 整目录备份后重建（保留同目录其他受控项） |
| `src/lib/linggo-server/` | 多租户生产服务端骨架（`server`：鉴权/租户隔离、抢占幂等、`use()` 中间件与 `guards` 原语，零 UI 依赖） | `src/lib/linggo-server/` | **`managed`** | 按清单受控同步；可独立于前端 UI 局部升级 |
| `src/components/linggo/` | 悬浮按钮、侧边栏抽屉、确认卡片、设置弹窗、动态骨架屏 | `src/components/linggo/` | **`managed`** | 整目录备份后重建（与 `dot-wipe` 共存不冲突） |
| `addons/` & `src/lib/linggo-server/addons/` | 10 个独立可选插件（8 个前端/工具包 + `addon-tool-loopback` / `addon-pi-runner`） | `src/lib/linggo-adapter/addons/*`、`src/lib/linggo-server/addons/*`、`tools/linggo-addons/*` | **`managed`**（`doc-parser/route.ts` 覆写为 `owned`） | 按需单独安装与升级，互不冲突 |
| `templates/` | 宿主接入起步模板（`core-starter` / `production-starter`、`LingGoMount`、`RouteDotWipe`、`prisma`） | `src/lib/linggo-adapter/`、`src/app/api/linggo/`、`prisma/` 等 | **`owned`** | 拷入后归宿主自由改造，`sync` 永远跳过不覆盖 |

> **核心铁律**：永远不要把业务工具、数据库查询或权限校验写进 `src/lib/linggo-core/`、`src/lib/linggo-server/`、`src/components/linggo/` 或 `ui/`。所有业务代码都放在 `src/lib/linggo-adapter/`、`src/app/api/linggo/` 或你项目自己的业务目录里，并通过 `U1/U2/U3` 扩展槽接入，这样后续执行 `linggo.mjs sync` 升级时不会与业务冲突。

### 架构总览与核心请求流（v1.8）

![LingGo v1.8 可插拔骨架总览](./docs/assets/linggo-v18-architecture.svg)

![LingGo v1.8 文件落盘目录树与归属边界](./docs/assets/linggo-v18-file-tree.svg)

![LingGo v1.8 核心请求流时序](./docs/assets/linggo-v18-request-flow.svg)

---

## 二、套件目录结构

```text
./
├── registry.json                    # 统一分发清单（23 个 Item、拓扑依赖、落盘路径、managed/owned 边界）
├── package.deps.json                # 核心必填与可选依赖版本参考清单
├── ui/                              # 【UI 层】视觉底座、点阵动效与通用后台表单控件（全仓唯一源）
│   ├── styles/                      # tokens.css、mantine-overrides.css 与兼容入口 globals-custom.css
│   ├── components/                  # AdminThemeProvider / AdminThemeToggle / AdminDotArrowIcon / AdminDotButton / BrandDotLogo
│   ├── effects/                     # DotMatrixLoading / LingGoDotWipeOverlay（dot-wipe 唯一源）
│   ├── controls/                    # 6 个通用后台表单控件（ui-controls，原 addons/admin-controls）
│   └── assets/                      # logo-mark.png / brand-dot-logo.svg
├── src/                             # 【Core & Server 层】零业务耦合内核、多租户服务端与可选抽屉 UI
│   ├── lib/linggo-core/             # core-runtime：纯运行时、增量流、图片 LRU 与上下文裁剪
│   ├── lib/linggo-server/           # server：鉴权、抢占幂等、use() 中间件、guards 与 addons/
│   └── components/linggo/           # core 专属抽屉、消息流、确认卡片、设置弹窗、动态骨架屏
├── addons/                          # 【Addons 层】8 个完全可选工具与 QA 插件（详见 addons/README.md）
│   ├── image-tools/                 # 看图元数据 + 像素/百分比裁图（image_inspect / image_crop）
│   ├── vision-locate/               # 1px 级子图模板匹配定位（image_match_slices）
│   ├── vision-diff/                 # 两张图像素级对比与差异图生成（image_pixel_diff）
│   ├── doc-parser/                  # 多格式文档解析器（parser.ts 受控，route.ts 归宿主 owned）
│   ├── live-viewport/               # 16:9 实时直播视口 + 按需 MJPEG 推流
│   ├── vision-hybrid/               # macOS Apple Vision 本地 OCR + Pillow 混合定位
│   ├── net-observer/                # 只读被动 TCP 抓包与点击回包校验
│   ├── game-qa-kit/                 # 手游测试标准化状态机与用例契约
│   └── README.md
├── templates/                       # 【Templates 层】拷走后归宿主自由改动的起步模板
│   ├── adapter/                     # store.ts / config.ts / tools.ts
│   ├── api/linggo/                  # 9 个 Next.js App Router 路由
│   ├── app/LingGoMount.tsx          # 全局挂载组件示例
│   ├── route-dot-wipe/              # Next.js / React Router 路由扫光封装模板
│   └── prisma/linggo.prisma         # 生产持久化 Prisma 表结构片段
├── scripts/
│   ├── linggo.mjs                   # 统一 CLI（list / init / add / sync / diff / push-back / verify / build-registry，支持 --registry）
│   ├── linggo-mcp.mjs               # stdio MCP 服务，共 6 个工具（支持本地源码与 --registry 远程源）
│   ├── build-registry-dist.mjs      # 生成静态可托管 Registry 产物（index.json / items/*.json / llms.txt + SHA-256）
│   ├── lib/remote-registry.mjs      # 远程静态 Registry 拉取与 SHA-256 完整性校验
│   ├── dot-logo-tool.py             # 点阵 Logo 制作 CLI（sample / eval / emit，对齐 LingGoMark 语言）
│   ├── lib/registry-engine.mjs      # 统一分发引擎（依赖展开、双锁联动、整目录备份回退）
│   ├── install.mjs                  # 旧版核心安装/升级入口（薄封装，100% 向后兼容）
│   ├── sync-ui.mjs                  # 旧版 UI 同步/校验入口（薄封装，兼容 linggo-ui.lock.json）
│   ├── sync-from-host.mjs           # 旧版组件回流入口（自动排除 dot-wipe 防重复文件复活）
│   ├── check-consumer.mjs           # 独立消费者与插件类型检查
│   └── check-upgrade.mjs            # 老项目升级与备份回退演练
├── skills/
│   ├── linggo-host/SKILL.md         # 宿主项目接入、扩展槽集成与生产校验 AI 规范
│   ├── linggo-ui/SKILL.md           # LingGo UI 起盘与多项目安全同步规范
│   └── dot-matrix-logo/SKILL.md     # 品牌图标高保真点阵化与导出规范
└── demo/                            # 交互式全能力展厅（左侧目录导航 + 右侧单主题画廊）
```

---

## 三、5 分钟快速上手（统一 CLI，零数据库跑通）

### 前置要求
- Next.js `>= 15`（App Router）、React `>= 19`、Tailwind CSS `>= 4`
- 目标项目已配置 `tsconfig.json` 路径别名 `@/*` 指向 `src/*`
- 仅使用 `ui-base`、`ui-mantine` 或 `ui-controls` 时，安装对应的 Mantine 依赖，在根布局包裹 `<MantineProvider>`（或接入 `ui-base` 中的 `<AdminThemeProvider>`）并引入 `@mantine/core/styles.css`

### 第 1 步：使用统一 CLI 安装模块

在 LingGo 仓库根目录下执行（把 `<目标项目>` 换成你的实际路径）：

```bash
# 查看全部 23 个可分发模块
node scripts/linggo.mjs list

# 一键安装 Agent 起步模板（自动拓扑展开 dot-wipe -> ui-tokens -> core -> core-starter）
node scripts/linggo.mjs add core-starter --target <目标项目>

# 按需叠加 UI 底座、后台表单控件或可选插件
node scripts/linggo.mjs add ui-base --target <目标项目>
node scripts/linggo.mjs add ui-controls --target <目标项目>
node scripts/linggo.mjs add addon-doc-parser addon-image-tools --target <目标项目>
```

CLI 会在安装结束后自动检查目标项目 `package.json`，并打印缺失的 `npm install ...` 安装命令（不会静默修改目标 `package.json`）。核心必填依赖如下（对应 `package.deps.json`）：

```bash
npm install @earendil-works/pi-agent-core @earendil-works/pi-ai lucide-react sharp zod
```

> 说明：`sharp` 用于视觉看图与大图自动压缩，因 `pi-runtime.ts` 顶层直接引用，属于必填依赖。

### 第 2 步：在布局中挂载 `<LingGoMount />`

打开目标项目的 `src/app/layout.tsx`（或后台专属 `layout.tsx`），在布局中挂载组件：

```tsx
import './globals.css';
import LingGoMount from '@/components/LingGoMount';

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>
        {children}
        <LingGoMount />
      </body>
    </html>
  );
}
```

> 单独安装核心时，在全局 CSS 中加入 `@import "./tokens.css";`。使用 `ui-base` 时由 `globals-custom.css` 引入。`LingGoMount.tsx` 内部已经自动 `import '@/components/linggo/linggo.css'`，不需要重复在全局 CSS 中引入。若接入了 `ui-controls`，记得在 `globals.css` 中 `@import "../controls/controls.css";`。

### 第 3 步：配置模型并验证跑通

启动目标项目（`npm run dev`），有两种方式配置模型（任选其一，弹窗配置优先级高于环境变量）：

- **方式 A（推荐，界面配置）**：点击页面上的「灵构」悬浮按钮 → 打开右上角齿轮「设置」→ 填入支持 `/v1/responses` 的 **API Base URL**（如 `https://your-gateway.com/v1`）、**API Key** 和 **默认模型名** → 点击「测试连通性」通过后点「保存并生效」。
- **方式 B（环境变量兜底）**：在目标项目 `.env.local` 中写入：
  ```env
  AI_API_BASE_URL=https://your-gateway.com/v1
  AI_API_KEY=sk-xxxx
  AI_MODEL=gpt-5
  ```

**验证清单**：
1. 点击欢迎卡片上的快捷提示「查看当前工作区概览」→ 应看到调用 `workspace_get_summary` 工具并返回当前时间。
2. 发送「帮我删除 ID 为 demo-001 的记录」→ 应触发 `workspace_delete_record` 并弹出**高危操作待确认卡片**，点击「确认执行」后完成执行。

---

## 四、如何编写与组织你的业务工具

### 1. 工具应该放在哪里？

入口文件固定为 **`src/lib/linggo-adapter/tools.ts`**。建议按项目体量分两种方式组织：

- **小型项目 / 起步阶段（10 个工具以内）**
  直接全写在 `src/lib/linggo-adapter/tools.ts` 的 `LINGGO_TOOLS` 数组里，工具定义、执行函数和同文件的 `buildSystemPrompt` 放在一起，改一个文件即可生效。
- **中大型项目（超过 10 个工具，或涉及复杂业务逻辑）**
  把 `tools.ts` 保持为轻量的**“总注册表/接线板”**，把真正干活的业务代码拆分到你自己的目录中：
  ```text
  src/lib/linggo-adapter/
  ├── config.ts          # 模型与计费配置
  ├── store.ts           # 存储层（内存或 Prisma）
  ├── prompt.ts          # 复杂系统提示词（工具多了可从 tools.ts 拆出）
  ├── tools.ts           # 工具总注册表（只做声明、风险分级和调用转发）
  └── handlers/          # 按业务域拆分的工具实现（也可直接复用 src/lib/services/*）
      ├── orders.ts
      └── users.ts
  ```

### 2. 三级风险机制（`risk` 字段）

每个注册工具都必须声明 `risk`，运行时会自动按风险级别处理：

| 风险级别 | 执行方式 | 适用场景 |
| :--- | :--- | :--- |
| `read` | 自动**并行**执行，不打断用户 | 查询列表、读取详情、状态诊断、搜索 |
| `write` | 自动**顺序**执行，防止并发写冲突 | 新增/修改记录、保存草稿、更新配置 |
| `destructive` | **自动挂起并弹出前端人工确认卡片**，用户点「确认执行」后由 `/api/linggo/confirm` 真正触发 | 删除数据、批量覆盖、回滚、发版、扣款等不可逆操作 |

### 3. 新增一个业务工具的完整示例

打开 `src/lib/linggo-adapter/tools.ts`，往 `LINGGO_TOOLS` 数组追加一项：

```ts
{
  name: 'order_get_detail',
  title: '查询订单详情',
  description: '根据订单号查询订单状态、金额与物流进度（只读）',
  risk: 'read',
  schema: {
    type: 'function',
    name: 'order_get_detail',
    description: '根据订单号查询订单详情',
    parameters: {
      type: 'object',
      properties: {
        orderNo: { type: 'string', description: '订单号，例如 ORD-20260001' },
      },
      required: ['orderNo'],
    },
  },
  execute: async (args) => {
    const orderNo = String(args.orderNo || '').trim();
    if (!orderNo) {
      return {
        ok: false,
        summary: '缺少订单号',
        outputText: JSON.stringify({ ok: false, error: 'orderNo 不能为空' }),
      };
    }

    // 调用你项目自己的数据库或服务层
    const order = await findOrderByNo(orderNo);
    return {
      ok: true,
      summary: `已查询订单 ${orderNo}`,
      outputText: JSON.stringify({ ok: true, order }, null, 2),
      // 如果是写工具并希望通知前端刷新页面数据，可返回：
      // writtenToDraft: true,
    };
  },
}
```

**写好工具的 3 条经验**：
1. `summary` 给用户看（显示在工具执行时间线里），尽量简短明确；`outputText` 给模型看，建议返回结构化 JSON 字符串。
2. 涉及精确计算、坐标/金额换算、状态汇总时，务必在工具代码里算好再返回，不要让大模型心算。
3. 同步在同文件的 `buildSystemPrompt()` 里补充 1~2 句业务规则（比如“查询订单前先确认订单号，删除操作必须说明影响范围”）。

---

## 五、生产环境上线改造清单

默认模板为了让你 1 分钟跑通，使用的是**纯内存存储 + 无鉴权**。上线前按顺序完成下面 4 项即可：

### 1. 接入权限校验与多用户/多租户隔离
打开 `src/app/api/linggo/**/route.ts` 的 9 个路由文件，在每个 `GET` / `POST` / `PUT` / `DELETE` 顶部加上你项目的鉴权函数：

```ts
const session = await requireAuth(req);
if (!session) {
  return NextResponse.json({ ok: false, message: '未登录' }, { status: 401 });
}
```

如果系统有多个工作区、站点或用户隔离，把 `session.userId` 或 `session.workspaceId` 作为 `scopeId` 传给 `linggoStore`（并在 `GET/DELETE /conversations/[id]`、`rewind`、`confirm` 中校验归属权）。

### 2. 切换为 Prisma 数据库持久化
内存版 `store.ts` 在服务重启或 Serverless 冷启动时会清空历史会话。上线持久化只需两步：
1. 把 `./templates/prisma/linggo.prisma`（或通过 `node scripts/linggo.mjs add prisma-schema --target <目标项目>` 安装）中的 4 张表（`LingGoConversation`、`LingGoMessage`、`LingGoPendingAction`、`LingGoKvSetting`）合并进你的 `prisma/schema.prisma`（SQLite 去掉 `@db.Text`），执行 `npx prisma migrate dev`。
2. 保持 `src/lib/linggo-adapter/store.ts` 的对外方法名不变，将内部 `Map` / 数组读写替换为 `prisma.lingGo*` 查询（并将方法改为 `async`，同步在 API 路由调用处加上 `await`）。

### 3. 定制悬浮抽屉外观与上下文
编辑 `src/components/LingGoMount.tsx`，通过 `<LingGoDrawer />` 的 props 定制你的品牌与业务上下文：
- `apiBasePath`：API 路由前缀，默认 `"/api/linggo"`。
- `brandTitle` / `wakeLabel` / `headerSubtitle`：品牌名、悬浮唤醒按钮文案与副标题。
- `welcomeCard`：空对话状态下的欢迎卡片标题、能力清单和快捷提问按钮。
- `showScopeFilter`：是否显示“按站点/工作区筛选”，单租户项目设为 `false`。
- `uploadUrl`：如果你希望支持对话上传图片/附件，指向你自己的上传接口（需返回 `{ ok: true, url, filename, contentType, size }`）；不需要上传功能时可不传。
- `pageContext`：把当前页面路由、选中记录 ID 等实时状态传进去，模型就能自动感知“用户正在看哪一页”。

### 4. 可选附带工具包（Add-ons）
套件的 `addons/` 目录额外附带了 **8 套完全可选**的通用工具与 QA 插件（`image-tools`、`vision-locate`、`vision-diff`、`doc-parser`、`live-viewport`、`vision-hybrid`、`net-observer`、`game-qa-kit`）。不需要时可以完全忽略；需要哪一套就用 `node scripts/linggo.mjs add addon-<名称> --target <目标项目>` 单独接入。通用后台表单控件已归入 UI 层的 `ui/controls/`（Item ID：`ui-controls`）。完整安装命令、代码示例与自定义存储回调见 **[`addons/README.md`](./addons/README.md)**。

---

## 六、同步、回流、校验与旧脚本向后兼容

使用统一 CLI 管理已接入项目的日常生命周期：

```bash
# 只读对比宿主与上游差异（自动跳过 owned 文件）
node scripts/linggo.mjs diff --target <目标项目>

# 安全升级受控文件（遇到本地改动默认退出码 2 拦停；--force 先整目录备份至 .linggo-backup/ 再升级）
node scripts/linggo.mjs sync --target <目标项目>
node scripts/linggo.mjs sync --target <目标项目> --force

# 若宿主改了通用 UI/核心并希望回流至本仓库（默认预览，加 --apply 写入唯一源）
node scripts/linggo.mjs push-back --target <目标项目>
node scripts/linggo.mjs push-back --target <目标项目> --apply

# 确定性校验（锁文件哈希、CSS 引入、AdminThemeProvider、原版 LingGoDrawer、持久化规范）
node scripts/linggo.mjs verify --target <目标项目>

# 构建静态远程 Registry（供无本地 clone 宿主通过 --registry <url> 或 LINGGO_REGISTRY 拉取）
node scripts/linggo.mjs build-registry --out dist/registry
```

> 若宿主机器未克隆本仓库，可先执行 `node linggo.mjs init --target <目标项目> --registry <静态源URL>`，之后 `add` / `sync` / `diff` / `verify` 会自动读取 `linggo.config.json` 中的远程地址（私有源配合 `LINGGO_REGISTRY_TOKEN`）并逐文件校验 SHA-256；详见 [宿主接入与扩展指南](docs/host-integration-guide.zh.md#五无本地-clone静态托管与---registry-远程拉取)。

### 局部同步与历史项目回退

追加安装和局部同步只刷新本次检查过的受控文件及其依赖的哈希。其他模块的本地修改仍会在下次同步时触发拦截。旧版本已经错误记录的本地修改无法自动识别，升级前请先检查 `git diff` 和 `linggo.mjs diff`，保存需要保留的改动。

对旧项目执行 `install.mjs <项目> --upgrade-core` 或 `linggo.mjs sync --items core --force --no-lock --target <项目>` 时，有变更才生成 `.linggo-backup/<时间戳>/core-upgrade.json`。使用同一版套件，传入输出中的备份目录名即可回退。

```bash
node scripts/install.mjs /path/to/project --rollback-core <备份时间戳>
```

回退前会校验全部待恢复的文件与备份。它会恢复被覆盖、被清理的文件，移除本次新增且未修改的文件，跳过已还原文件。发现升级后的新修改时以退出码 2 停止，先保存或合并修改再重试。旧格式备份和普通有锁同步不适用这条命令。

### 通过 MCP 接入

在客户端配置 stdio 服务，命令为 `node`，参数为本机 `scripts/linggo-mcp.mjs` 的绝对路径（无本地仓库的宿主可加传 `"--registry", "https://..."` 或设置环境变量 `LINGGO_REGISTRY` / `LINGGO_REGISTRY_TOKEN`）。先用 `linggo_list_items` 选模块，再用 `linggo_get_item` 查看依赖、文件映射和源码（含 `docs` 接入提示）。需要目标项目的工具请传 `targetDir` 绝对目录，`force` 等开关使用布尔值。

- `linggo_plan_install` 只读预演。`files` 对应安装时的 `plannedWrites`，已安装且未变的传递依赖会跳过。若存在文件冲突，工具返回 `isError`。`depCheck` 分别列出缺少的必填依赖、可选依赖和系统要求。`hasPackageJson` 为 `false` 时未检查 npm 依赖。
- `linggo_add_items` 的 `written` 列出实际写入的相对路径，预演时为空。`linggo_sync` 升级已安装模块。两个工具都支持 `dryRun`。`linggo_verify_and_diff` 返回校验结果与差异列表，检查本地改动时请同时查看 `diff.dirty`。

### 配套点阵 Logo 制作工具（`scripts/dot-logo-tool.py` + `skills/dot-matrix-logo`）

需要将新品牌图标还原为对齐 `LingGoMark`（`#141413` 深炭底、`#f5f5f3` 亮白点、`#30302d` 底纹点、零 Mantine 依赖）的 N×N 点阵 SVG 与 React 组件时，配合 `skills/dot-matrix-logo/SKILL.md` 执行以下 3 条命令（依赖本机 Python 3 + `Pillow` + `numpy`）：

```bash
# 1. 多阶 7×7 面积采样 + 窄缝侦测 + 多尺寸双底预览图
python3 scripts/dot-logo-tool.py sample ui/assets/logo-mark.png --grids 15,19,21,23 --out-dir /tmp/dot-work

# 2. 手修 ASCII 矩阵后复评宽高比与保比例 IoU/Dice（支持直接传入 .tsx）
python3 scripts/dot-logo-tool.py eval ui/assets/logo-mark.png /tmp/dot-work/grid_23.txt --out /tmp/dot-work/eval.png

# 3. 确定性导出独立 SVG 与零 Mantine 依赖 React TSX 组件
python3 scripts/dot-logo-tool.py emit /tmp/dot-work/grid_23.txt --svg ui/assets/brand-dot-logo.svg --tsx ui/components/BrandDotLogo.tsx --name BrandDotLogo --label "BBGame Logo"
```

### 兼容与验证

- 原 `scripts/install.mjs`、`scripts/sync-ui.mjs` 与 `scripts/sync-from-host.mjs` 共用同一引擎，保留原有参数、退出码和 `linggo-ui.lock.json` 格式。
- `linggo.lock.json` 与 `linggo-ui.lock.json` 共存时自动继承 `pathMap`、`verifyPaths`、`mode` 并联动刷新哈希；无锁老项目可通过 `linggo.mjs sync --target <项目> --items core --force --no-lock`（或 `install.mjs <项目> --upgrade-core`）无痛接管升级。
- 维护者在发版前运行 `make test`、`node scripts/check-consumer.mjs` 与 `node scripts/check-upgrade.mjs`。本地已有版本标签时执行 `bash scripts/verify-release.sh v1.6.2`，从标签归档运行全套检查。升级演练需要本地 `v1.1.0-rc.1` 历史标签。候选版本见 [CHANGELOG](CHANGELOG.md)。

---

## 七、常见问题排查（FAQ）

- **构建报 `Cannot find module 'sharp'`**
  `pi-runtime.ts` 顶层静态引入了 `sharp`，请确认已执行 `npm install sharp`。
- **打开抽屉报错或样式错乱**
  先检查全局 CSS 是否引入 `tokens.css` 或 `globals-custom.css`，以及挂载组件是否引入 `linggo.css`。使用 Mantine 适配层时，再检查 `<MantineProvider>` 和 `@mantine/core/styles.css`。
- **配置测试连通性失败**
  检查网关是否支持 OpenAI **`/v1/responses`** 协议（非旧版 `/v1/chat/completions`），以及 Base URL 结尾是否填写正确（如 `https://xxx/v1`，无需手动拼接 `/responses`）。
- **刷新或重启服务后历史对话消失**
  默认模板使用内存版 `store.ts`（存储在 `globalThis.__linggoKitStore`），服务进程重启会清空。请按「第五章第 2 节」切换为 Prisma 持久化。
- **高危工具没有弹出确认卡片**
  检查 `src/lib/linggo-adapter/tools.ts` 中该工具的 `risk` 是否明确设置为 `'destructive'`。
