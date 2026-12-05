# Offline Market → 纯插件管理器（设计）

日期：2026-12-05
状态：已获用户批准（m05032「按你的来」）

## Intent / why
用户（m05002）：「行上面的 更新禁用更新 以及更新相关的展示 都不要了，插件就只做启用 卸载 禁用的功能」。
随后在范围确认里选择「严格只留 启用/禁用/卸载」（m05016 答案），即连「安装」「删除文件」以及从 URL/npm 安装卡片也一并去掉。该 tab 不再是离线市场，而是已装插件的启用/禁用/卸载管理器。

## Goals
- tab 只列已安装插件，每行仅提供 禁用/启用 与 卸载。
- 勾选后批量启用/禁用/卸载保留。
- 搜索框、全选、刷新保留（用户批准消息未要求删除这些）。
- 行第二行显示「已启用 / 已禁用」，不再出现版本/更新来源。

## Non-goals
- 不做安装、更新、禁用更新、删除文件、tgz 目录、registry 配置。
- 不改服务端 `index.js`（端点保留无人调用，避免动大量服务端测试）。
- 不改 sidecar 结构。

## Approaches
1. **（采用）只重写客户端 `client.js`**：删掉卡片、更新/安装/删除文件相关 state 与函数、更新态胶囊/版本行，行内只留两个动作；服务端原样保留。代价：`/bundles` 响应里的 update/install/status/stats 字段客户端不再用，但无害。
2. 客户端 + 服务端一起删端点。否决：会动几十个服务端测试，收益为零，且用户没要求删后端能力。
3. 只隐藏按钮、保留状态与函数。否决：用户明确「都不要了」「只做启用/禁用/卸载」，留死代码与隐藏卡片不符合意图。

## Decisions（我替用户做的，已在批准消息里说明）
1. tab 标签 `离线更新 / 安装` → `插件管理`。
2. 服务端不动。
3. 客户端测试同步删掉卡片/更新/安装/删除文件断言，新增精简后 UI 断言。

## Design
- `client.js`：CSS 只保留工具栏/按钮/行/复选框/胶囊（胶囊仅「已启用」「已禁用」两态）/空态/消息样式；删 `.om-card*`、`.om-dir*`、`.om-rowline`、`.om-input`、`.om-mono`、`.om-btn-update/ignore/danger`、`.om-tag*`、`.om-file` 等不再使用的规则。
- 保留 state：`rows`、`loading`、`query`、`selected`、`batchBusy`、`busyName`、`msg`、`msgKind`、`selectAllRef`。删除其余。
- `refresh()` 只 `api('/bundles')`（不再拉 `/config`、不再 force 参数）；刷新按钮仍调 `refresh()`。
- `statusLabel(row)` 改为 `row.enabled ? '已启用' : '已禁用'`；版本行改为直接返回同一文案（row 第二行只显示状态）。
- 行渲染：复选框 + 名称+状态胶囊 + `禁用/启用` 按钮 + `卸载`（仅 `row.removable`）。install 行（未安装）没有 enabled 状态，但仍显示「已禁用」并按 `/enable` 处理——其实 `/enable` 对未安装包会失败；计划：未安装行不渲染启用按钮，也不渲染卸载按钮，只显示状态「未安装」。这是唯一新增的小分支，理由：对未安装包点启用/禁用/卸载必失败。
- 批量：`runBatch` 仍 POST `/batch`，label 只保留 enable/disable/remove。
- `test-offline-market.cjs`：客户端段删除与新 UI 无关的断言，新增：`only enable/disable/uninstall actions remain`、`no install/update/ignore/delete-file/card/tgz UI`、`row shows enabled/disabled state`、`tab label is 插件管理`。服务端测试全部保留。
