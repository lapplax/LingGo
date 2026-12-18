# Admin Controls (`ui/controls`)

面向运营后台、数据查询与多区服管理场景的通用前端表单控件包（Registry Item：`ui-controls`），与业务数据源完全解耦（零业务依赖），可直接配合 Mantine + Tailwind v4 与 LingGo 极简主题变量使用。

## 包含文件

- `DatePicker.tsx`：单时间点选择器（日历 + 时分秒微调 + 今日开始/结束/此刻快捷项 + 可选多时区实时换算）
- `DateRangePicker.tsx`：时间范围选择器（14 组常用预设区间 + 起止点切换 + 可选多时区实时换算）
- `DateCalendar.tsx`：底层日历与时分秒选择面板
- `datePresets.ts`：日期格式化、解析、月历矩阵与 14 组常用区间预设纯函数
- `TimezoneTip.tsx`：基于 `Intl.DateTimeFormat` 的零依赖多时区换算提示条
- `GroupedSelect.tsx`：多分组标签页单选/多选器（支持横向滚动防超屏、搜索、全选本组、直填 ID 回车追加与计数角标）
- `MultiTypeInput.tsx`：分段切换 + 文本输入组合查询控件（如按玩家 ID / 名称 / 账号切换检索）
- `MultiLangTabs.tsx`：多语言标签页表单容器（带已填圆点提示与必填校验辅助函数）
- `controls.css`：控件选中态回弹、勾选弹出、角标缩放与触发器落位微动效（尊重 `prefers-reduced-motion`）
- `index.ts`：统一导出入口

## 快速接入

1. 在 LingGo 仓库根目录执行统一 CLI 安装至目标项目 `src/controls/`：
   ```bash
   node scripts/linggo.mjs add ui-controls --target <项目路径>
   ```
   并在全局入口 CSS（如 `src/app/globals.css`）中引入 `controls.css`：
   ```css
   @import "../controls/controls.css";
   ```
2. 业务项目在外层编写薄封装（如注入服务器列表、区服时区等元数据）传入 `tabs` / `options` / `zones`，保持 `src/controls/` 目录本身零业务耦合。
3. 后续通过统一锁文件 `linggo.lock.json` 升级与校验：
   ```bash
   node scripts/linggo.mjs sync --target <项目路径>
   node scripts/linggo.mjs verify --target <项目路径>
   ```
