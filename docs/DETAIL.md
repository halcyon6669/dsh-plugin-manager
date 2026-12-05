# 插件管理 · Plugin Manager

一个 DSH 插件：在「插件」页增加「插件管理」标签页，列出当前 profile 已安装的插件，提供逐行**禁用 / 启用 / 卸载**与勾选后的**批量启用 / 批量禁用 / 批量卸载**。

> npm 包名为 `@halcyon6669/dsh-plugin-manager`，源码仓库为 `halcyon6669/dsh-plugin-manager`（v1.2.0 起；旧名 `dsh-offline-market` 已废弃）。

## 工作方式

1. 打开「插件 → 插件管理」标签页，插件会列出当前 profile 中所有已安装的插件，每行显示包名与「已启用 / 已禁用」状态。
2. 行内操作：
   - **禁用 / 启用**：取反插件的启用状态，界面即时反映结果（调用 Host `POST /enable`）。
   - **卸载**：调用 DSH 自身的 `pluginManager` 卸载该插件（Host `POST /remove`）；不可卸载的插件不显示此按钮。
3. 工具栏：
   - **全选** 与 **按插件名称搜索** 快速定位目标行。
   - **批量启用 / 批量禁用 / 批量卸载**：必须先勾选至少一行；三个按钮按当前勾选状态自动启用/禁用，未满足条件的按钮显示为灰色。
   - 勾选的行有明显选中态（深色描边 + 底色），避免看不出是否已勾选。
4. 顶部 **刷新** 按钮重新读取插件列表；操作成功显示确认信息，失败时逐条列出出问题的包名与原因（例如 `dsh-connect-trae：operation-error`），不再只显示裸错误码。
5. 部分操作需要重启 DSH 才能完全生效，界面会提示「需重启生效」。

## 界面使用的端点（Host，`/plugins/offline-market/api`，JSON 进出、响应均含 `ok`）

- `GET /bundles?force=1` — 已安装插件列表（每行含 `name`、`enabled`、`installed`、`removable` 等）；`force=1` 跳过缓存。
- `POST /enable` — `{"name":"...","enabled":true|false}` 启用/禁用指定插件；`enabled` 必须是布尔值，不能操作本插件自身。
- `POST /remove` — `{"name":"..."}` 卸载插件，调用 DSH 的 `pluginManager.removeBundle`（底层 pnpm remove，会按 DSH 自身策略处理锁文件与供应链校验）。
- `POST /batch` — `{"action":"enable|disable|remove","names":[...]}` 顺序执行、逐行报告 `results`/`okCount`/`failCount`。

Host 侧仍保留历史端点（`/config`、`/install`、`/install-url`、`/install-npm`、`/upgrade`、`/delete-file`、`/ignore`、`/updates`）以兼容旧调用，但当前界面已不再使用。

## 关于卸载失败

卸载由 DSH 的 `pluginManager` 执行 pnpm remove。如果失败，界面会展示 pnpm 的真实报错（例如 `ERR_PNPM_EPERM`、`ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION`），这类错误来自 profile 环境（文件占用、锁文件漂移或供应链冷却期），不是本插件自身的逻辑错误。常见处理：

- `ERR_PNPM_EPERM`：某插件的可执行文件正被 DSH 后台进程占用，退出相关宿主进程或重启 DSH 后重试。
- `ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION`：某包版本太新，等过 24 小时冷却期，或在 profile 的 `pnpm-workspace.yaml` 中把该版本加入 `minimumReleaseAgeExclude`。
