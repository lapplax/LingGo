# LingGo Kit（灵构 Agent 开箱即用套件）

一套可复制接入 **Next.js App Router** 项目的 AI Agent 完整套件，包含后端多轮工具执行运行时、流式 NDJSON 协议、高危操作二次确认闭环、上下文裁剪/自动压缩、Token 计费统计，以及完整的悬浮侧边栏抽屉与配置弹窗 UI。

---

## 本地候选版

使用 Node 22.19 以上版本。在本仓库运行 `node scripts/check-consumer.mjs`，会在临时目录独立安装、编译、构建并以本机模拟模型测试 HTTP 流程，结束后清理。设置 `LINGGO_CHROME` 为 Chrome 可执行文件的绝对路径可附加浏览器打开抽屉检查。模板为单人内存示例，没有生产鉴权，请只在回环地址试用。

在已准备好依赖和路径别名的空白项目中，运行 `node scripts/install.mjs /path/to/project`。仅安装核心与 UI 可附加 `--core-only`。目标已存在时脚本拒绝覆盖。存量项目先在临时目录安装再比对差异。

## 一、核心分层架构（先看懂这一张表）

套件严格采用 **“通用核心层 + 项目适配层”** 分离设计。接入后，你的项目里会形成以下 4 个目录：

| 目录（目标项目内） | 职责 | 你是否需要修改 | 以后升级套件时会不会覆盖 |
| :--- | :--- | :--- | :--- |
| `src/lib/linggo-core/` | 后端 Agent 运行时、流式协议、计费、上下文压缩 | **不要改** | **会直接覆盖** |
| `src/components/linggo/` | 悬浮按钮、侧边栏抽屉、确认卡片、设置弹窗、样式 | **不要改** | **会直接覆盖** |
| `src/lib/linggo-adapter/` | 你的业务工具、系统提示词、存储适配器、配置读写 | **自由修改** | **不会覆盖** |
| `src/app/api/linggo/` | Next.js API 路由与你的登录/权限校验 | **自由修改** | **不会覆盖** |

> **核心铁律**：永远不要把业务工具、数据库查询或权限校验写进 `src/lib/linggo-core/` 或 `src/components/linggo/`。所有业务代码都放在 `src/lib/linggo-adapter/` 或你项目自己的业务目录里，这样以后升级灵构内核时，只需覆盖两个核心目录即可，升级前须按版本说明核对接口。

---

## 二、套件目录结构

```text
./
├── src/
│   ├── lib/linggo-core/         # 零业务耦合后端运行时（原样拷入 src/lib/linggo-core）
│   └── components/linggo/       # 零业务耦合前端 UI 与样式（原样拷入 src/components/linggo）
├── addons/                    # 【完全可选】通用附带工具包（不用可不拷，详见 addons/README.md）
│   ├── vision-locate/         # 1px 级子图模板匹配与坐标定位（image_match_slices）
│   ├── vision-diff/           # 两张图像素级对比与差异图生成（image_pixel_diff）
│   ├── image-tools/           # 通用看图元数据 + 按像素/百分比裁图（image_inspect / image_crop）
│   ├── doc-parser/            # Excel / Word / PDF / 文本多格式解析器与路由模板
│   └── README.md              # 可选工具包详细接入说明
├── templates/
│   ├── adapter/                 # 项目适配层起步模板（拷入 src/lib/linggo-adapter）
│   │   ├── store.ts             # 零数据库内存存储（1 分钟跑通，上线再换 Prisma）
│   │   ├── config.ts            # LLM 网关配置与自定义模型单价读写
│   │   └── tools.ts             # 3 个示例工具（read / write / destructive）+ 系统提示词
│   ├── api/linggo/              # 9 个 Next.js App Router 路由（拷入 src/app/api/linggo）
│   │   ├── chat/route.ts        # 多轮对话与工具执行主入口（NDJSON 流）
│   │   ├── config/route.ts      # GET/PUT 模型配置、POST 连通性测试
│   │   ├── confirm/route.ts     # 高危操作人工确认 / 取消闭环
│   │   ├── usage/route.ts       # Token 用量、费用账单与模型单价校准
│   │   └── conversations/       # 会话列表、详情、断线重连流、停止生成、消息回溯
│   ├── app/LingGoMount.tsx      # 全局挂载组件示例（拷入 src/components/LingGoMount.tsx）
│   └── prisma/linggo.prisma     # 生产持久化 Prisma 表结构模板
├── scripts/check-consumer.mjs  # 隔离接入检查
└── package.deps.json            # 核心必填依赖 & 可选文档解析依赖清单
```

---

## 三、5 分钟快速上手（零数据库跑通）

### 前置要求
- Next.js `>= 15`（App Router）、React `>= 19`、Tailwind CSS `>= 4`
- 目标项目已配置 `tsconfig.json` 路径别名 `@/*` 指向 `src/*`
- 根布局已包裹 Mantine 的 `<MantineProvider>`（并引入 `@mantine/core/styles.css`）

### 第 1 步：安装核心依赖

安装 `package.deps.json` 中 `requiredDependencies` 列出的全部必填包：

```bash
npm install @earendil-works/pi-agent-core @earendil-works/pi-ai @mantine/core @mantine/hooks lucide-react sharp zod
```

> 说明：`sharp` 用于视觉看图与大图自动压缩，因 `pi-runtime.ts` 顶层直接引用，属于必填依赖。

### 第 2 步：复制文件到目标项目

在 LingGo 仓库根目录下执行（把 `<目标项目>` 换成你的实际路径）：

```bash
# 1) 核心运行时 & UI（零业务耦合，原样复制）
cp -R ./src/lib/linggo-core           <目标项目>/src/lib/linggo-core
cp -R ./src/components/linggo         <目标项目>/src/components/linggo

# 2) 项目适配层 & API 路由模板
cp -R ./templates/adapter             <目标项目>/src/lib/linggo-adapter
cp -R ./templates/api/linggo          <目标项目>/src/app/api/linggo
cp    ./templates/app/LingGoMount.tsx <目标项目>/src/components/LingGoMount.tsx
```

### 第 3 步：在布局中挂载 `<LingGoMount />`

打开目标项目的 `src/app/layout.tsx`（或后台专属 `layout.tsx`），在 `<MantineProvider>` 内部挂载组件：

```tsx
import LingGoMount from '@/components/LingGoMount';

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>
        <MantineProvider>
          {children}
          <LingGoMount />
        </MantineProvider>
      </body>
    </html>
  );
}
```

> 说明：`LingGoMount.tsx` 内部已经自动 `import '@/components/linggo/linggo.css'`，不需要重复在全局 CSS 中引入。

### 第 4 步：配置模型并验证跑通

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
1. 把 `./templates/prisma/linggo.prisma` 中的 4 张表（`LingGoConversation`、`LingGoMessage`、`LingGoPendingAction`、`LingGoKvSetting`）合并进你的 `prisma/schema.prisma`（SQLite 去掉 `@db.Text`），执行 `npx prisma migrate dev`。
2. 保持 `src/lib/linggo-adapter/store.ts` 的对外方法名不变，将内部 `Map` / 数组读写替换为 `prisma.lingGo*` 查询（并将方法改为 `async`，同步在 API 路由调用处加上 `await`）。

### 3. 定制悬浮抽屉外观与上下文
编辑 `src/components/LingGoMount.tsx`，通过 `<LingGoDrawer />` 的 props 定制你的品牌与业务上下文：
- `apiBasePath`：API 路由前缀，默认 `"/api/linggo"`。
- `brandTitle` / `wakeLabel` / `headerSubtitle`：品牌名、悬浮唤醒按钮文案与副标题。
- `welcomeCard`：空对话状态下的欢迎卡片标题、能力清单和快捷提问按钮。
- `showScopeFilter`：是否显示“按站点/工作区筛选”，单租户项目设为 `false`。
- `uploadUrl`：如果你希望支持对话上传图片/附件，指向你自己的上传接口（需返回 `{ ok: true, url, filename, contentType, size }`）；不需要上传功能时可不传。
- `pageContext`：把当前页面路由、选中记录 ID 等实时状态传进去，模型就能自动感知“用户正在看哪一页”。

### 4. 可选附带工具包（视觉定位 / 像素对比 / 裁图看图 / 文档解析）
套件的 `addons/` 目录额外附带了 4 套**完全可选**的通用工具包（`vision-locate`、`vision-diff`、`image-tools`、`doc-parser`）。不需要时可以完全忽略、不拷贝也不装额外依赖；需要哪一套就拷哪一套进 `src/lib/linggo-adapter/addons/`，在 `tools.ts` 中一行展开即可启用。完整安装命令、代码示例与自定义存储回调见 **[`addons/README.md`](./addons/README.md)**。

---

## 六、版本与升级

维护者在独立仓库修改核心及 UI。执行 `node scripts/check-consumer.mjs` 检查独立样例。发布前记录版本、变更和旧版接入验证结果。候选版本见 [CHANGELOG](CHANGELOG.md)。

存量项目先备份原始版本。升级仅替换核心与 UI，保留各项目的适配器、鉴权和 API 路由。若使用了 1.0 的模板，请先对照本版模板迁移旧接口，验证通过后再切换。新动态路由和配置操作须按接入者的权限模型逐项校验。不要直接把内存示例挂到公网。

## 七、常见问题排查（FAQ）

- **构建报 `Cannot find module 'sharp'`**
  `pi-runtime.ts` 顶层静态引入了 `sharp`，请确认已执行 `npm install sharp`。
- **打开抽屉报错或样式错乱**
  检查 `<LingGoMount />` 是否放在 `<MantineProvider>` 内部，以及项目根布局是否已引入 `@mantine/core/styles.css`。
- **配置测试连通性失败**
  检查网关是否支持 OpenAI **`/v1/responses`** 协议（非旧版 `/v1/chat/completions`），以及 Base URL 结尾是否填写正确（如 `https://xxx/v1`，无需手动拼接 `/responses`）。
- **刷新或重启服务后历史对话消失**
  默认模板使用内存版 `store.ts`（存储在 `globalThis.__linggoKitStore`），服务进程重启会清空。请按「第五章第 2 节」切换为 Prisma 持久化。
- **高危工具没有弹出确认卡片**
  检查 `src/lib/linggo-adapter/tools.ts` 中该工具的 `risk` 是否明确设置为 `'destructive'`。
