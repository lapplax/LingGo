# Live Viewport Addon (`addons/live-viewport`)

面向真机测试、模拟器自动化与实时画面观测场景的可选插件，与普通后台的核心 `ui/` 视觉底座（`ui-base`）完全解耦。

## 包含文件

- `LiveViewportCard.tsx`：通用 16:9 直播/静态视口卡片
  - 呼吸绿点 `LIVE` / `连接直播中` / `截图模式` / `已降级截图` 低饱和胶囊徽标
  - 单按钮切换直播与截图并自动记住 `localStorage` 偏好
  - 静态最新帧作为底图防重连闪烁，断流自动降级到静态截图
  - 内置全屏 Lightbox 放大预览
  - 支持点击画面精确拾取逻辑坐标（默认 `1920×1080`）并绘制轻量十字准星
- `mjpeg-stream.ts`：Next.js App Router 服务端按需 MJPEG 直播流工厂
  - 客户端连上才抓帧，断开立刻停止
  - 首帧读磁盘秒开
  - 支持 `isBusy()` 自动让路（例如检测到 `pending.json` 输入锁时不抢 ADB）

## 快速复用

1. 执行统一 CLI 一键安装（自动落盘 `src/components/common/LiveViewportCard.tsx` 与 `src/lib/device/mjpeg-stream.ts`）：
   ```bash
   node scripts/linggo.mjs add addon-live-viewport --target <目标项目>
   ```
2. 在 `src/app/api/device/stream/route.ts` 中调用 `createMjpegStreamResponse(req.signal, { ... })`。
