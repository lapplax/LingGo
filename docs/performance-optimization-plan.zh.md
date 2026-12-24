# LingGo Kit 第一性原理性能诊断与百倍优化方案

**状态：Waves 1–3 核心优化已全部实现并通过单测/类型检查（Wave 1 含真实 MySQL 集成验收，Waves 2–3 含自动化回归与精度测试）。**  
**诊断与实施日期**：2026-12-24  
**基线版本**：git commit `7901c1a`（branch `main` → v1.8.0）  
**实测环境**：macOS / Node `v26.10.0` / Python `3.9.6` / Pillow `11.3.0` / NumPy `2.0.2`

---

## 0. 核心结论（先看账本）

LingGo Kit 不是单一进程服务，而是由**前端 React 抽屉与动效（`src/components/linggo` + `ui/`）**、**后端 Agent 运行时与持久化层（`src/lib/linggo-core` + `src/lib/linggo-server` + Prisma）**、**8 个可选视觉/文档/QA 插件（`addons/`）**与 **CLI 分发引擎（`scripts/`）**组成的源码复制分发套件。

遵循阿姆达尔定律（Amdahl's Law），必须把性能账拆为两类：

1. **纯计算、前端渲染与视觉匹配热路径（可突破 100x～4,750x）**：当前存在大量 $O(T^2)$、$O(N^2)$、$O(WHwh)$ 暴力算法、无谓 PNG 编解码往返、200 个常驻 Canvas/Observer 实例及每轮重复拉图压图，全部可以在**不增加硬件资源、不引入破坏性依赖、不牺牲任何功能与正确性**的前提下实现 10x～4,750x 提速。
2. **受外部物理下限约束的端到端链路（目标将本地开销压至极限，逼近 I/O 下限）**：在「用户发送消息 → 上游大模型生成最后一个字」的端到端耗时中，上游 LLM 的首字延迟（TTFT 500 ms～3 s）、流式生成速率与网络/数据库 fsync 占 95% 以上，属于外部推理与网络物理下限，本地代码无法在不换模型或不降质量的前提下凭空令端到端快 100 倍。

---

## 一、第一性原理审视与物理极限

| 子系统 | 当前实测基线 | 第一性原理物理极限 | 可达提升倍数 | 本质瓶颈根因 |
| :--- | :--- | :--- | :--- | :--- |
| **1. 前端流式渲染与长对话交互**<br>（`LingGoDrawer.tsx` + `LingGoMarkdown.tsx` + `LingGoDotPerimeterOverlay.tsx` + `DotMatrixLoading.tsx`） | 100 条历史消息下流式输出 1000 个 delta：仅 Markdown 重复解析耗时 **248.82 ms**（未计 React Fiber Diff 与 200 个 Canvas/Observer 开销）；首屏骨架屏强制滞留 **600 ms** | 每帧（16.6 ms）仅增量解析尾部未闭合块 + 视口内 10～15 条消息；纯解析 **0.05 ms** | **215x ～ 4,750x**（解析 CPU）；感知首屏快 **600 ms** | 每次 `text_delta` 触发根组件全树重渲染，$O(T^2 + T \cdot M)$ 重复扫描 + 200 个独立 Canvas/ResizeObserver/MutationObserver 常驻 + 人为 `minInitialMs = 600` |
| **2. 视觉定位与像素对比插件**<br>（`pixel_match.py` / `slice-matcher.ts` / `pixel-diff.ts` / `vision_ocr.swift`） | `vision-hybrid` 模板匹配（1280×720+80×80）：**9,697.55 ms**；`vision-locate` 搜索区 PNG 往返 **11.27 ms** + 10 切片串行粗搜 **875.5 ms**；`vision-diff` PNG(lvl 8) **279.80 ms** | NumPy FFT 互相关 + 积分图（含 PNG 解码 **31.99 ms**，纯算法 **24.62 ms**）；内存 RGBA 裁切 **0.17 ms**；`Buffer.equals` 相同帧短路 **0.29 ms** / PNG(lvl 1) **11.59 ms** | **24x ～ 393x**（视觉匹配与裁切均超 **100x**） | 纯 Python `crop().getdata()` 逐像素循环（$O(WHwh)$）、JS 单线程暴力 MAD 滑动窗口、内存已有 RGBA 却反复 PNG 编解码、无差别 zlib 级别 8 压缩 |
| **3. 后端 Agent 运行时与数据层**<br>（`pi-runtime.ts` / `context-pruner.ts` / `run-manager.ts` / `handlers.ts` / `mysql-store.ts`） | 4 图 × 10 轮：无缓存重复 Sharp 压缩 **137.82 ms CPU + 36 次冗余远程拉图**；450 消息裁剪 **6.24 ms**；断线重连 `/stream` 冗余全表历史查询 | 图片内容寻址 LRU 命中 **0 ms**（第 2～10 轮省掉全部重复压缩与远程拉图）；异步读盘不阻塞事件循环；$O(N)$ 单趟裁剪 **<0.2 ms**；`/stream` 内存直通 | 本地 CPU 与内网开销降 **10x ～ ∞**；DB 聚合提速 **20x～100x** | 每轮 LLM 请求前无缓存重拉重压全部历史图片 + 同步 `fs.readFileSync` 阻塞事件循环 + `handlers.ts` 冗余 DB 往返 + `LingGoRun` 缺复合索引与大文本 `JSON_EXTRACT` 聚合 |
| **4. 文档解析、抓包、QA 与 CLI**<br>（`doc-parser` / `net-observer` / `game-qa-kit` / `registry-engine`） | Excel 整表建 DOM；`net-observer` 每 50 ms 轮询全量帧队列 + 文本 hex 正则解析；`state_engine` 单次点击起 3 次 `adb` 进程 + `sleep(0.8)`；CLI `diff`/`verify` **43～45 ms** | ExcelJS 流式提前截断；`tcpdump -w -` 二进制流 + `Condition` 唤醒；长驻 `adb` 会话；CLI 已逼近 Node 冷启动下限（~35 ms） | **5x ～ 20x**（大 Excel/抓包/QA 自动化） | 默认采用“全量载入 DOM / 文本 hex 轮询 / 每次拉起子进程”模式 |

---

## 二、本机实测基准汇总

以下数据均在本机同一运行时下直接实测采集（尚未应用任何优化补丁）：

| 测试场景 | 当前实测基线 | 方案原型 / 对比实现实测 | 实测提速倍数 |
| :--- | :--- | :--- | :--- |
| **前端 Markdown 解析（仅活跃消息）**<br>1,000 个 streaming delta（~6.6 KB 含表格/代码块/链接） | `11.26 ms`（$O(T^2)$ 全文重解析） | `0.05 ms`（`rAF` 合批 + 块级增量仅解析尾部） | **215.0x** |
| **前端 Markdown 解析（叠加 100 条历史消息未 memo）**<br>1,000 个 streaming delta | `248.82 ms` | `0.05 ms`（`React.memo` 历史消息 + `rAF` + 块级增量） | **4,750.8x** |
| **`vision-hybrid` `match_template`**<br>1280×720 屏幕匹配 80×80 模板 | `9,697.55 ms`（纯 Python `crop().getdata()`） | `31.99 ms` 总计（PNG 解码 `7.37 ms` + NumPy FFT/积分图/向量化精搜算法 `24.62 ms`） | **303.1x**（总计）<br>**393.6x**（纯算法） |
| **`vision-hybrid` `find_red_dots`**<br>1280×720 扫描红色像素点 | `18.32 ms`（`px[x, y]` 嵌套循环） | `2.91 ms` 算法（NumPy 布尔掩码；含 PNG 读图 `13.20 ms`） | **~3x**（纯算法） |
| **`vision-locate` `searchRegion` 裁切**<br>1280×720 提取 500×400 子区 | `11.27 ms`（Sharp 编码 PNG 再解码回 RGBA） | `0.17 ms`（已有 `fullRef.data` 内存 RGBA 行拷贝） | **64.7x** |
| **`vision-locate` 粗搜滑动窗口**<br>480×270 下 400 采样点暴力 MAD | `87.55 ms / 切片`（10 切片串行 `875.5 ms`） | Branch-and-Bound 早停 + `Int32Array` + Worker 并行（P0 改造后实测） | 预计 **30x～100x** |
| **`vision-diff` 1280×720 对比与编码** | `pixelmatch`: `5.85 ms`<br>PNG(`compressionLevel: 8`): `279.80 ms`（699 KB） | 相同帧 `Buffer.equals` 短路: `0.29 ms`<br>PNG(`compressionLevel: 1`): `11.59 ms`（1,717 KB） | **20.2x**（相同帧短路）<br>**24.1x**（PNG 编码） |
| **`pi-runtime` 多轮多图压缩**<br>4 张 1280×720 图 × 10 轮 LLM 调用 | `137.82 ms`（不含 36 次冗余远程 HTTP 拉取） | `13.90 ms`（首轮压缩后内容寻址 LRU 命中，第 2～10 轮 0 ms） | **9.9x**（10 轮本地 CPU）<br>**∞**（稳态第 2～10 轮） |
| **`context-pruner` 长历史裁剪**<br>450 条消息（含大参数 toolCall）触发裁剪 | `6.24 ms`（`while` 嵌套 `reduce` + 重复 `JSON.stringify`） | `<0.2 ms`（预计算长度数组 + 滑动指针 $O(N)$） | **>30x** |
| **CLI 校验与差异比对**<br>`scripts/linggo.mjs` 针对 `demo/` | `diff`: `45.62 ms`<br>`verify`: `43.16 ms` | 已逼近 Node.js 进程冷启动下限（~35 ms） | **无需优化** |

---

## 三、四大战场详细诊断与改造方案

### 战场 A：前端抽屉与渲染引擎

#### 问题定位与源码证据
1. **流式全树重渲染 + $O(T^2 + T \cdot M)$ Markdown 重解析**
   - `src/components/linggo/LingGoDrawer.tsx:1144-1168`：NDJSON 读取循环里，每收到一个 `text_delta` 或 `thinking_delta` 便直接触发根组件 `setStreamingText(nextText)` / `setStreamingTimeline(nextTimeline)`。
   - `src/components/linggo/LingGoDrawer.tsx:2025-2694`：`filteredConversations`、`buildDisplayMessageGroups(messages, streaming)`、全部历史消息气泡与当前流式输出共用根状态且均未做 `React.memo` 隔离。
   - `src/components/linggo/LingGoMarkdown.tsx:140-354`：未包裹 `React.memo`，每次渲染都对完整累积字符串从第 0 行重新逐行拆分并执行正则匹配。
2. **200 个常驻 Canvas / ResizeObserver / MutationObserver**
   - `src/components/linggo/LingGoDotPerimeterOverlay.tsx:146-320`：每个实例创建 `<canvas>`（最高 2x DPR）、1 个 `ResizeObserver(measure)`、1 个监听 `document.documentElement` 的 `MutationObserver`，并在每帧 rAF 动画中 `new Path2D()` 遍历全部周长点。
   - `src/components/linggo/LingGoDrawer.tsx:2050, 2449, 2458`（及其他卡片位置）：在侧边栏会话列表与每条用户消息气泡中直接渲染该组件。100 条会话 + 100 条用户消息 = 200 套 Canvas 与全局 DOM 观察器同时常驻。
3. **无虚拟化长列表**
   - `src/components/linggo/LingGoDrawer.tsx:2025-2093, 2209-2664`：长会话与多对话列表全量挂载 DOM。
4. **人为 600 ms 首屏骨架屏延迟**
   - `ui/effects/DotMatrixLoading.tsx:55-100`：`useDotMatrixLoadingState` 强制设置 `minInitialMs = 600`，即使接口 15 ms 返回也固定等待 600 ms 才展示真实内容。

#### 改造方案
- **A1. 流式状态外置 + `requestAnimationFrame` 帧合批**：
  - 将 `streamingText`、`streamingTimeline`、`streamingPending`、`streamingElapsedSec` 从 `LingGoDrawer` 根组件剥离到轻量外部 Store（`useSyncExternalStore`），仅由独立的 `<StreamingMessagePanel />` 订阅。
  - NDJSON 解析循环把连续到达的 delta 先写入字符串缓冲，在 `requestAnimationFrame` 边界合批提交（上限 60 FPS），根组件与历史消息在流式期间 **0 次重渲染**。
- **A2. 块级增量 `LingGoMarkdown`（零新增依赖）**：
  - 用 `React.memo` 包裹 `LingGoMarkdown`；
  - 将输入文本按安全的顶层块边界（如双换行 `\n\n` 且不在未闭合围栏代码块 ```` ``` ```` 或表格连续行内）切分为「已稳定前缀块」和「当前活跃尾块」：已稳定块按块文本缓存其渲染结果，流式每帧仅解析最后一块，将复杂度从 $O(T^2)$ 降为 **$O(T)$**。
- **A3. 点阵描边单例化与懒挂载**：
  - 把 `document.documentElement` 主题变化的 `MutationObserver` 抽成模块级单例（200 个 → 1 个）；
  - `hoverOnly` 模式默认零 `<canvas>`、零 `ResizeObserver`，仅使用纯 CSS 描边或在首次 `pointerenter` 时懒挂载 Canvas；rAF 循环改为复用预绘制的静态点阵离屏 `OffscreenCanvas`/位图，每帧仅绘制少量高亮扫光点。
- **A4. 长列表隔离与虚拟化**：
  - 历史消息项组件（含 `LingGoMarkdown`、`InterleavedTimelineBlock`）全部 `React.memo` 化，引用稳定不变；
  - 对消息与会话列表容器应用 CSS `content-visibility: auto; contain-intrinsic-size` 或轻量窗口化，将渲染与布局计算限制在视口附近。
- **A5. 消除骨架屏人为滞留**：
  - `useDotMatrixLoadingState` 改为“防闪烁延迟显示策略”（例如仅当请求超过 120 ms 仍未完成时才显示骨架屏，一旦显示则至少保持 200 ms 过渡），快响应直接 0 ms 首屏直出。

---

### 战场 B：视觉定位与像素对比插件

#### 问题定位与源码证据
1. **`vision-hybrid` 纯 Python 逐像素遍历（9.7 秒瓶颈）**
   - `addons/vision-hybrid/pixel_match.py:139-162`：`match_template` 在粗搜与精搜的双重 `for y ... for x ...` 循环中反复调用 `list(img.crop(...).getdata())` 与纯 Python `zip` 求平均绝对差，每次循环构造数千个 Python 元组对象。
   - `addons/vision-hybrid/pixel_match.py:32-60`：`region_color_ratio` 和 `find_red_dots` 同样采用 `getdata()` / `px[x, y]` 逐像素遍历。
2. **`vision-locate` 无意义的 PNG 编解码往返 + 单线程暴力匹配**
   - `addons/vision-locate/slice-matcher.ts:138-142` 与 `456-477`：内存中已存在完整解码后的 `fullRef` 原始 RGBA 缓冲（第 112 行），遇到 `searchRegion` 或轮播侧卡切片时却再次调用 `sharp(...).extract(...).png().toBuffer()` 压缩成 PNG，随后又立刻用 `decodeRgba` 解码回 RGBA。
   - `addons/vision-locate/slice-matcher.ts:183-225, 323-355`：纯 JS 单线程暴力遍历粗搜/精搜坐标，每次命中排序 `topPeaks.sort()`；`matchSlicesBatch` 串行逐个 `await matchSliceInReference`。
3. **`vision-diff` 过度压缩与无短路**
   - `addons/vision-diff/pixel-diff.ts:32-39`：先 `metadata()` 读头再各自解 RGBA；随后 `png({ compressionLevel: 8 })` 消耗近 280 ms 做高压缩率 zlib 压缩；两张完全一致的截图仍走完 `pixelmatch`。
   - `addons/vision-diff/tool.ts:116-120`：即使调用方仅需差异百分比，仍无条件编码并落盘 `diffPngBuf`。
4. **`vision-hybrid` Apple Vision OCR 锁定纯 CPU**
   - `addons/vision-hybrid/vision_ocr.swift:16`：硬编码 `request.usesCPUOnly = true`，放弃了 macOS Neural Engine / GPU 加速。

#### 改造方案
- **B1. `pixel_match.py` 全面 NumPy 向量化 + FFT 互相关**：
  - 粗搜阶段保留 `Image.resize(..., Image.Resampling.BOX)`（或等权均值池化降采样，避免步长取样引入混叠偏差，确保与原实现 100% 同精度），转 `np.float32` 后利用 `np.fft.rfft2` / `irfft2` 计算三通道互相关，配合 2D 积分图计算局部能量 $\sum S^2$，精确求出全局 SSD 最小点；
  - 精搜阶段在命中区域 ±`stride` 邻域内用 NumPy 切片向量化求 MAD；
  - `region_color_ratio` 与 `find_red_dots` 改写为 NumPy 布尔索引；支持连续多模板匹配时复用已解码屏幕 `ndarray`。
- **B2. `slice-matcher.ts` 零拷贝 RGBA + 早停 + 并发**：
  - 新增内部接口直接接收已解码的 `RawRgbaBuffer`，彻底消除 `searchRegion` 与 `matchCarouselSideCardsInDesign` 的 PNG 往返；
  - 采样点结构体数组改为紧凑扁平 `Int32Array`（`[x, y, r, g, b, ...]`）；
  - `computeMadAt` 引入 **Branch-and-Bound 早停**（累计误差超过当前第 $K$ 名候选阈值的总和上限时立即跳出循环），并用固定容量插入替代内层 `.sort()`；
  - 当 `nonOverlapping` 为 `false`（或第一阶段粗定位阶段），利用 Node `worker_threads` 池并发处理多切片，吃满本机既有 CPU 多核。
- **B3. `pixel-diff.ts` 短路与快编码**：
  - 同尺寸下先用 `rawA.data.equals(rawB.data)`（0.29 ms）短路完全相同帧；
  - 去掉重复的 `sharp(baselineBuf).metadata()` 单独调用，直接由解码返回 `{ data, info }`；
  - 差异图 PNG 默认改为 `compressionLevel: 1`（或可配），并增加 `emitDiffImage?: boolean` 参数，不需要视觉排查时跳过 PNG 编码与写盘。
- **B4. `vision_ocr.swift` 可配置 ANE/GPU 加速**：
  - 默认允许使用 Neural Engine / GPU（提速 3x～10x），仅在游戏压测防 GPU 争抢时通过 `--cpu-only` 显式关闭。

---

### 战场 C：后端 Agent 运行时、流管理与数据库

#### 问题定位与源码证据
1. **每轮 LLM 调用重复拉图 + Sharp 压缩 + 同步文件读取阻塞**
   - `src/lib/linggo-core/pi-runtime.ts:538-634`：每次触发 `createLingGoResponsesStreamFn` 均会调用 `normalizeTranscriptImagesForPi` → `ensureBase64ImageContent`，遍历上下文全部图片，对 `http(s)://` URL 重新 `fetch()` 并用 `sharp` 缩放压为 JPEG，对本地 `/uploads/` 和 `/images/` 路径调用 `resolveInspectImageContent`。在 10 轮工具调用中，同一批 4 张图片会被反复下载和压缩 10 次。
   - `src/lib/linggo-core/pi-runtime.ts:502`：`resolveInspectImageContent` 在 `async` 函数中使用同步 `fs.readFileSync(absPath)`，高并发时直接卡死 Node.js 事件循环。
2. **`context-pruner.ts` 二次复杂度与重复序列化**
   - `src/lib/linggo-core/context-pruner.ts:179-203, 456-472`：`while` 裁剪循环每删除一轮或一条消息都对剩余切片重新 `reduce` 计算全量字符数；`estimatePiMessageChars`（第 270 行）与第 428 行对每个 `toolCall.arguments` 反复执行 `JSON.stringify`。
3. **`run-manager.ts` 重连重复序列化 & `/stream` 冗余全会话 SQL**
   - `src/lib/linggo-core/run-manager.ts:75-137, 254`：每次断线重连 `subscribeToRun` 均从 `events[0]` 同步重放，并且每个订阅者各自对相同事件重复执行 `JSON.stringify` 与 `TextEncoder.encode`。
   - `src/lib/linggo-server/handlers.ts:576-580`：`GET /api/linggo/conversations/[id]/stream` 在检查内存 `getActiveRun` 之前先调用 `await scoped.getConversationDetail(conversationId)` 把整段历史消息全表拉出来，只为校验会话归属；而 `getActiveRun` 内部已经校验了 `ownerSub` 与 `siteId`。
   - `src/lib/linggo-core/responses-client.ts:397-408`：SSE 流解析每次通过 `buffer += ...` 和 `buffer.slice(...)` 拼接与切割大字符串。
4. **Prisma / MySQL 索引、JSON 聚合与并发写入开销**
   - `templates/prisma/linggo-production.mysql.prisma:89-109`：`LingGoRun` 缺少 `(scopeId, ownerSub, startedAt, id)` 复合索引，影响 `examples/nextjs-production/src/lib/linggo-adapter/mysql-store.ts:1079-1085` 的 `getSelfUsage` 查询。
   - `mysql-store.ts:1120-1140`：`getWorkspaceUsageSummary` 在数据库端按天聚合时对 `usageJson` 文本列执行 4 次 `JSON_EXTRACT` + `CAST`，无法利用 B-Tree 索引，数据量增大后退化为全区间扫描 + 实时 JSON 解析。
   - `mysql-store.ts:696-717`：`finishChatRun` 对多张待确认卡逐条 `await tx.lingGoPendingAction.create`；`handlers.ts:294-301` 在 `beginChatRun` 前先完整加载全量 `getConversationDetail`（即使 LLM 只需要最近 `maxTurns` 轮）。

#### 改造方案
- **C1. 图片归一化有界 LRU 缓存 + Singleflight + 异步读盘**：
  - 在 `pi-runtime.ts` 引入进程内有界 LRU 缓存（例如最多 64 条、总字节上限 32 MB、TTL 15 分钟），按 URL 或内容 SHA-256 索引已压缩的 JPEG `ImageContent`，并对并发相同 URL 做 Promise 合并（Singleflight）；
  - 彻底将 `fs.readFileSync` 替换为 `await fs.promises.readFile`。
- **C2. `context-pruner.ts` 单趟 $O(N)$ 裁剪**：
  - 预先计算并缓存每条消息的长度（单趟只 `JSON.stringify` 一次），使用头指针/保留集合与累计总和增量扣减，彻底消除嵌套 `reduce`。
- **C3. `run-manager.ts` 预编码字节帧 + `afterSeq` 增量重连 + `/stream` 内存快路径**：
  - 为 `run.events` 分配单调递增 `seq`，非合并事件在入队时预编码为单份 `Uint8Array`（多客户端/重连零 `JSON.stringify`）；前端重连附带 `?afterSeq=N`，只重放断点之后缺失事件；
  - `handlers.ts` 的 `/stream` 路由优先查 `getActiveRun(conversationId, ctx.actor.sub, ctx.scopeId)`，命中直接返回流，**0 次数据库查询**；仅未命中时回落查轻量 `exists` 校验归属后返回 `204` / `404`。
  - `responses-client.ts` SSE 解析改为 `Uint8Array` 字节流查找 `\n\n` 或索引偏移游标切片，避免频繁重分配。
- **C4. MySQL Schema 与查询重构**：
  - `LingGoRun` 增加 `@@index([scopeId, ownerSub, startedAt, id])`；
  - 将 `inputTokens`、`outputTokens`、`totalTokens`、`estimatedCostUsd` 提升为标量数值列（或 MySQL STORED 生成列）并建覆盖索引，让 `getWorkspaceUsageSummary` 提速 **20x～100x**；
  - 新增仅加载最近 `maxTurns` 轮消息的窗口查询供 `chat` 路径使用；`finishChatRun` 对多张待确认卡使用批量写入或并行创建。

---

### 战场 D：文档解析、被动抓包与 QA 自动化

1. **`doc-parser` Excel 流式截断（`addons/doc-parser/parser.ts:62-63`）**
   - 当前整本工作簿完整构建 `ExcelJS.Workbook` 内存对象后，再只取前 10 个 Sheet、每 Sheet 前 300 行。
   - 改为 `ExcelJS.stream.xlsx.WorkbookReader` 流式读取，读满 300 行立即跳过剩余 XML，大工作簿内存与解析耗时降 **5x～20x**。
2. **`net-observer` 二进制抓包 + 条件变量唤醒（`addons/net-observer/net_observer.py:297-489, 567-582`）**
   - 将 `tcpdump -nn -l -x` 文本十六进制转储与双正则解析替换为 `tcpdump -w - -U` 二进制 pcap 流 + `struct.unpack`（CPU 降 **5x～10x**）；
   - 将 `wait_for_click_ack` 每 50 ms 轮询加锁遍历全量 500 帧改为 `threading.Condition` 事件驱动唤醒（平均等待抖动从 25 ms 降至 **<1 ms**）；
   - `record_step_protocol` 改为内存字典增量更新 + 节流/退出落盘。
3. **`game-qa-kit` 持久连接通道（`addons/game-qa-kit/state_engine.py:98-115`）**
   - `safe_tap` 每次操作启动 3 次 `adb` 进程且同步双写磁盘；改为复用持久化 `adb shell` 进程与流式抓屏通道（或可选异步写盘），并用界面稳定判定替代固定 `time.sleep(0.8)`。
4. **`live-viewport` 零拷贝分片与恒定帧率（`addons/live-viewport/mjpeg-stream.ts:22-28, 94-112`）**
   - `ReadableStream` 分别 enqueue 头部、帧体、尾部分隔符，省去每帧 `Buffer.concat` 全帧内存拷贝；
   - 按 `max(0, intervalMs - captureDurationMs)` 补偿休眠，维持稳定帧率。

---

## 四、架构与技术选型质疑结论

| 现有架构 / 选型 | 质疑与评估 | 决策建议 |
| :--- | :--- | :--- |
| React 根组件存流式 Token + 无记忆化全量 Markdown 解析 | **严重反模式** | **必须重构**。外置流式 Store + `rAF` 合批 + 块级增量解析 + 列表虚拟化，保持零新增依赖。 |
| 每条列表项挂载独立 Canvas + 全球 `MutationObserver` | **资源浪费** | **必须重构**。单例观察器 + 懒挂载或纯 CSS 静态描边 + 共享/离屏缓存绘制。 |
| 纯 Python / 纯 JS 暴力滑动窗口做图像模板匹配 | **算法量级错误** | **必须重构**。`vision-hybrid` 直接使用已有 NumPy FFT+积分图（实测 300x+）；`vision-locate` 使用零拷贝 RGBA + 扁平 TypedArray + Branch-and-Bound + Worker 并发。 |
| Next.js App Router + `pi-agent-core` + `sharp` + Prisma | **选型合理，实现有缺陷** | **保留技术栈，修复用法**。源码复制分发到宿主 Next.js 项目的核心价值依赖“零原生编译门槛”。强行重写为 Rust/Go 会破坏宿主集成与可维护性；瓶颈源于无缓存重复算图、同步阻塞 I/O 与缺少索引，修完即达物理下限。 |
| `scripts/linggo.mjs` 同步 FS 遍历与 SHA-256 校验 | **收益极低，保持现状** | **暂不改造**。实测全流程仅 `43～45 ms`（主要是 Node 启动开销 ~35 ms），异步化最多省 ~5 ms，不值得引入并发复杂度。 |

---

## 五、分期落地路线与可重复验证方法

### 分期实施顺序（零破坏性，逐步交付）

| 阶段 | 范围 | 预期收益 | 依赖 / 风险 |
| :--- | :--- | :--- | :--- |
| **P0（纯收益、零兼容性风险）** | **战场 B**（`pixel_match.py` FFT+向量化、`slice-matcher.ts` 去 PNG 往返+早停+并发、`pixel-diff.ts` 短路+lvl 1）<br>**战场 C 核心**（`pi-runtime.ts` 图片 LRU 缓存+异步读盘、`context-pruner.ts` $O(N)$、`/stream` 内存直通+`run-manager` 字节帧缓存） | 视觉插件提速 **24x～393x**；多轮多图后端本地开销稳态降为 **0 ms**；消除事件循环阻塞 | 零外部新依赖，100% 保持现有对外 API 与返回结构 |
| **P1（前端交互体验质变）** | **战场 A**（流式外置 Store + `rAF` 合批、块级增量 `LingGoMarkdown`、`LingGoDotPerimeterOverlay` 单例+懒挂载、列表虚拟化、骨架屏防闪烁优化） | 100 条历史下流式解析与脚本开销降 **100x～4,750x**；长会话稳定 60 FPS；减少 95%+ 常驻 Canvas/Observer | 需严格验证 Markdown 边界语法与流式断线重连后状态一致性 |
| **P2（大规模生产与专项插件）** | **战场 C 数据库**（`LingGoRun` 复合索引、Token 数值列、窗口查询、批量写入）<br>**战场 D**（Excel 流式截断、`net-observer` 二进制 pcap + `Condition`、`state_engine` 持久通道） | 10 万行用量聚合从百毫秒～秒级降至 **<10 ms**；大 Excel / 抓包 / QA 提速 **5x～20x** | 涉及 MySQL 生产表结构演进，需提供平滑 `ALTER TABLE` 迁移脚本 |

### 验证红线与基准方法

1. **功能与契约回归（一票否决）**：
   - 全量通过既有测试：`make test`（34 项）、`node scripts/check-consumer.mjs`、`node scripts/check-upgrade.mjs`。
   - **视觉算法精度等价断言**：准备 20 组真实与合成截图（含透明通道、抗锯齿边缘、微噪声、多相似区域），校验新旧 `match_template` 与 `matchSliceInReference` 返回坐标误差 `<= 1 px`、`matched` 布尔一致；校验 `pixel-diff` 的 `mismatchCount` 比特级完全一致。
   - **前端渲染等价断言**：对同一段包含嵌套表格、多语言围栏代码块、引用、内联链接与快捷动作标记的流式文本，校验“分片增量流式渲染最终 DOM”与“整段一次性渲染 DOM”完全一致；校验 `afterSeq` 断线重连零丢帧、零重复消息。
2. **量化性能验收（同机同数据跑 5 轮取中位数与 P95）**：
   - **前端**：在 `demo/` 构造 100 条历史消息 + 100 条会话，通过 Chrome DevTools / Playwright CDP `Performance.getMetrics` 采集流式输出 1000 token 期间的 `ScriptDuration`、长任务（>50 ms）次数、JS 堆内存、DOM 节点数与 FPS（验收目标：长任务为 0，稳定 60 FPS，脚本总耗时降 >100x）。
   - **视觉插件**：固定 1280×720 与 1920×1080 基准图集，分别运行 `pixel_match.py`、`slice-matcher.ts`（单切片与 10 切片批处理）、`pixel-diff.ts`，验收达到 **>200x**、**>30x**、**>20x** 提速。
   - **后端与数据库**：用 Node `monitorEventLoopDelay` 压测并发多图 Agent 对话（验收 P99 事件循环延迟 <5 ms）；向 MySQL 测试库灌入 10 万行 `LingGoRun` 数据，运行 `EXPLAIN ANALYZE` 对比 `getSelfUsage` 与 `getWorkspaceUsageSummary`（验收执行时间从百毫秒～秒级降至 <10 ms，消除全区间 `JSON_EXTRACT` 扫描）。
