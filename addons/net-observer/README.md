# Net Observer Addon (`addons/net-observer`)

只读被动 TCP 抓包与点击回包校验插件，基于 macOS `tcpdump` 与 `/dev/bpf0`，**绝不修改、注入或重放任何网络流量**。

## 包含文件

- `net_observer.py`：
  - `is_bpf_readable()` / `--check-bpf`：检测当前用户是否具备免提权抓包权限（`/dev/bpf0`）
  - `NetObserver`：后台被动监听指定端口/主机，提供 `wait_for_click_ack()` 验证点击是否真实触发 C2S 请求并收到 S2C 回包与推送
  - `parse_pcap_file()` / `--pcap`：离线解析 `.pcap` 抓包文件
  - `record_action_protocol()` / `--record`：按操作名录制并沉淀 `protocol-map.json`

## 换游戏适配方式

不同游戏只需调整：
1. `--port <游戏长连接端口>`（及可选 `--host <目标服 IP>`）
2. 若目标游戏的 TCP 帧头长度/字段排列不同，仅覆写 `decode_frames_from_payload()` 与 `HEARTBEAT_MSG_IDS` 即可，其余监听、配对与协议沉淀逻辑完全复用。
