# Vision Hybrid Addon (`addons/vision-hybrid`)

跨游戏/真机自动化通用视觉感知插件，结合 Apple Vision 本地 OCR 与纯 Pillow 像素/模板匹配，零 OpenCV 依赖。

## 包含文件

- `vision_ocr.swift`：macOS Apple Vision 本地 OCR（纯 CPU 模式，不抢模拟器 GPU），支持 `zh-Hans` / `zh-Hant` / `en-US`，提供 `--json` 与 `--server` 常驻热模式（热态约 `300ms`），自动换算左上角像素坐标 `(px, py, pw, ph)` 与中心点 `(cx, cy)`。
- `pixel_match.py`：混合像素 + 模板匹配工具：
  - `find_red_dots()`：通知红点连通域检测与中心坐标输出
  - `region_color_ratio()`：矩形区域 RGB 阈值占比（判断按钮置灰/激活/品质框）
  - `match_template()`：粗到精 `1px` 小图模板定位（无字图标、关闭叉号等）
  - `hybrid_locate()`：优先 OCR 文字定位，未命中自动回退模板匹配

## 快速使用

```bash
swiftc -O vision_ocr.swift -o vision_ocr
./vision_ocr --json screenshot.png
python3 pixel_match.py red-dots --image screenshot.png
python3 pixel_match.py match --image screenshot.png --template icon.png
```
