# Game QA Kit Addon (`addons/game-qa-kit`)

面向手游 Agent 测试平台的标准化适配器框架插件，把**引擎与标准契约**沉淀在 `linggo`，具体游戏只需填配置、GM 指令表和测试用例集即可开跑。

## 包含文件

- `profile.schema.json`：标准化游戏适配器配置 Schema（包名、分辨率、安全护栏、目标测试服、抓包端口）。
- `gm-commands.example.json`：统一 GM 造数命令映射模板，抽象 `client_gm` / `server_gm` / `lua` 三种驱动模式。
- `state_engine.py`：数据驱动状态机引擎 + `GuardedDeviceRunner`（强制 `pending_<serial>.json` 未决输入锁与点击前后双截屏留证）。
- `case_runner.py`：四级分层用例（`TIER_1`~`TIER_4`）执行结果与 `NEEDS_CLARIFY` 强制留证裁决契约。

## 推荐搭配插件

- `addons/live-viewport/`：浏览器 16:9 实时直播视口 + 按需 MJPEG 推流（带 `pending.json` 自动让路）
- `addons/vision-hybrid/`：简繁英本地 Vision OCR + 红点/色彩/模板混合定位
- `addons/net-observer/`：被动只读 TCP 抓包与点击回包校验
