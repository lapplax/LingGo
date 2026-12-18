# LingGo Kit 可选附带工具包（Add-ons）

> **重要说明：本目录下的全部 9 个工具包均为「完全可选（Optional）」组件。**
> - **不需要时**：完全不用复制，也不会影响灵构核心运行，不增加任何额外依赖。
> - **需要时**：挑你要的那几个拷进目标项目，按对应目录 `README.md` 启用即可，也可以直接按你的业务改造。

## 一、可选工具包总览

| 工具包目录 | 暴露的工具 / 接口 | 适用场景 | 额外依赖 |
| :--- | :--- | :--- | :--- |
| `addons/vision-locate/` | `image_match_slices`（只读） | 大图找小图、UI 切图 1px 级坐标定位、相对锚点换算、防重叠批量定位 | 无（复用核心 `sharp`） |
| `addons/vision-diff/` | `image_pixel_diff`（只读） | 设计稿 vs 实际截图逐像素比对、UI 回归验收、生成红底差异图并自动看图分析 | `npm install pixelmatch` |
| `addons/image-tools/` | `image_inspect`（只读）<br>`image_crop`（写入） | 让模型主动加载图片看图读尺寸；按像素或百分比精准裁剪图片生成新 PNG | 无（复用核心 `sharp`） |
| `addons/doc-parser/` | `POST /api/linggo/parse-file` | 对话框拖入 `.xlsx` / `.docx` / `.pdf` / `.csv` / `.md` / `.txt` / `.json` 自动提取文本 | 按需装 `exceljs` / `mammoth` / `unpdf` |
| `addons/live-viewport/` | `LiveViewportCard.tsx`<br>`createMjpegStreamResponse` | 浏览器 16:9 实时直播视口（呼吸绿点 LIVE、分段切换、防闪烁底图、坐标拾取、Lightbox）+ 按需 MJPEG 推流（锁让路） | 无 |
| `addons/vision-hybrid/` | `vision_ocr.swift`<br>`pixel_match.py` | macOS 本地简繁英 Vision OCR（纯 CPU、热态约 300ms）+ 红点/色彩占比/1px 模板混合定位 | `Pillow`（Python） |
| `addons/net-observer/` | `net_observer.py` | 只读被动 TCP 抓包、`/dev/bpf0` 权限检测、点击回包校验与协议映射沉淀 | macOS `tcpdump` |
| `addons/game-qa-kit/` | `profile.schema.json`、`state_engine.py`、`case_runner.py`、`gm-commands.example.json` | 标准化手游测试适配器框架（数据驱动状态机、GM 造数驱动接口、四级用例与 `NEEDS_CLARIFY` 留证契约） | Python 3.10+ |
| `addons/admin-controls/` | `DatePicker`、`DateRangePicker`、`GroupedSelect`、`MultiTypeInput`、`MultiLangTabs`、`TimezoneTip`、`controls.css` | 后台通用表单控件（日期/区间多时区选择、多分组防超屏多选、多类型输入、多语言标签与选中微动效） | `@mantine/core`、`lucide-react` |

---

## 二、快速接入（按需挑选，挑哪个拷哪个）

### 第 1 步：把需要的插件拷进目标项目

```bash
mkdir -p <目标项目>/src/lib/linggo-adapter/addons

# 按需选择（不需要的直接跳过）：
cp -R ./addons/vision-locate <目标项目>/src/lib/linggo-adapter/addons/vision-locate
cp -R ./addons/vision-diff   <目标项目>/src/lib/linggo-adapter/addons/vision-diff
cp -R ./addons/image-tools   <目标项目>/src/lib/linggo-adapter/addons/image-tools

# 如需文档解析（额外复制 API 路由）：
cp -R ./addons/doc-parser/parser.ts <目标项目>/src/lib/linggo-adapter/addons/doc-parser/parser.ts
mkdir -p <目标项目>/src/app/api/linggo/parse-file
cp    ./addons/doc-parser/route.ts  <目标项目>/src/app/api/linggo/parse-file/route.ts
```

### 第 2 步：安装对应可选依赖（仅装你选中的）

```bash
# 选了 vision-diff 才装：
npm install pixelmatch

# 选了 doc-parser 按你支持的格式装（只解析 txt/md/csv/json 可一个都不装）：
npm install exceljs mammoth unpdf
```

### 第 3 步：在 `src/lib/linggo-adapter/tools.ts` 中注册启用

把你拷贝的插件 factory 导入后，直接展开拼进 `LINGGO_TOOLS` 数组即可：

```ts
import { createVisionLocateTools } from './addons/vision-locate/tool';
import { createVisionDiffTools } from './addons/vision-diff/tool';
import { createImageTools } from './addons/image-tools/tool';

const BASE_TOOLS: LingGoDemoTool[] = [
  // 你自己项目的业务工具...
];

export const LINGGO_TOOLS: LingGoDemoTool[] = [
  ...BASE_TOOLS,
  // 按需启用，不用的直接删掉对应一行即可：
  ...createVisionLocateTools(),
  ...createVisionDiffTools(),
  ...createImageTools(),
];
```

---

## 三、各工具包详细用法与自定义扩展

### 1. `vision-locate`（子图模板匹配定位）

- **底层算法**：`slice-matcher.ts`（零业务耦合，纯 `sharp` 实现），支持忽略 PNG 透明通道、粗到精 1px 精度搜索、锚点区域限定和防重叠排除。
- **Agent 工具**：`image_match_slices`
  - `referenceUrl`：参考大图 URL 或 `public/` 下站内路径（如 `/uploads/design.png`）。
  - `sliceUrls`：待定位小切图 URL 列表。
  - `anchorUrl`（可选）：锚点底板切图，传入后会额外输出每个小切图相对底板的 `rectInAnchorPct`。
  - `nonOverlapping`（可选）：多个并排按钮/图标防重叠匹配。
- **自定义私有图片存储（OSS / S3 / 鉴权读取）**：
  ```ts
  createVisionLocateTools({
    loadImageBuffer: async (url) => myPrivateStorage.fetchBuffer(url),
  })
  ```
- **对话测试示例**：「帮我在 `/uploads/design.png` 里定位 `/uploads/btn_start.png` 和 `/uploads/btn_rule.png` 的精确百分比坐标。」

---

### 2. `vision-diff`（两张图像素级对比）

- **底层算法**：`pixel-diff.ts`（`runPixelmatchOnBuffers` + `computeVisibleTrimBox`）。
- **Agent 工具**：`image_pixel_diff`
  - 自动对齐两张图尺寸，逐像素比对，输出 `mismatchPixels`、`totalPixels`、`mismatchPct`。
  - 默认会把红底高亮差异图保存到 `public/uploads/linggo-diffs/`，并通过 `inspectImageUrl` **自动注入模型视觉上下文**，让模型直接“看着差异图”告诉你哪一块偏了。
- **自定义差异图上传到 OSS / S3**：
  ```ts
  createVisionDiffTools({
    saveDiffPng: async (buffer, filename) => {
      const uploaded = await uploadToOss(buffer, `diffs/${filename}`);
      return uploaded.url;
    },
  })
  ```
- **对话测试示例**：「帮我像素级对比 `/uploads/design.png` 和 `/uploads/screenshot.png`，告诉我差异率和偏差在哪。」

---

### 3. `image-tools`（看图 + 精准裁图）

包含 2 个工具：
- **`image_inspect`（只读）**：读取图片真实宽高、格式、透明通道与宽高比，并通过 `inspectImageUrl` 把图片加载进当前多模态模型的视觉上下文（需在灵构设置中开启「多模态识图」）。
- **`image_crop`（写入）**：支持 `unit: "px"`（像素）或 `unit: "pct"`（0~100 百分比）精准裁剪源图生成新 PNG，默认保存到 `public/uploads/linggo-crops/`，并自动返回新 URL 与宽高比。
- **自定义裁剪结果保存**：
  ```ts
  createImageTools({
    saveCroppedPng: async (buffer, filename) => myUpload(buffer, filename),
  })
  ```
- **对话测试示例**：
  - 「先看一眼 `/uploads/banner.png`，告诉我尺寸和画面内容。」
  - 「把 `/uploads/page.png` 顶部 0% 到 12% 高度裁剪出来保存为 `header.png`。」

---

### 4. `doc-parser`（多格式文档解析）

- 拷入 `parser.ts` 与 `src/app/api/linggo/parse-file/route.ts` 后，前端抽屉拖入或选择 `.xlsx` / `.docx` / `.pdf` / `.csv` / `.md` / `.txt` / `.json` 文件时，会自动调用 `${apiBasePath}/parse-file` 提取纯文本并作为上下文发给模型。
- 单文件默认上限 `10 MB`，提取文本上限 `24,000` 字（超出自动截断并提示分批上传）。
- 上线前记得在 `src/app/api/linggo/parse-file/route.ts` 的 `POST` 顶部加上你的项目鉴权逻辑。
