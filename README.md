# DSH 插件管理

在 DeepSeek Harness 的「插件」页增加一个「插件管理」标签页：列出当前 profile 已安装的插件，逐行**禁用 / 启用 / 卸载**，并可勾选后批量操作。

> npm 包名为 `@halcyon6669/dsh-plugin-manager`，源码仓库为 `halcyon6669/dsh-plugin-manager`（v1.2.0 起；旧名 `dsh-offline-market` 已废弃）。

## 功能

- 「插件」页新增「插件管理」标签页，列出所有已安装的插件（每行显示包名与「已启用 / 已禁用」状态）。
- 行内操作只有三项：**禁用 / 启用**（取反并即时反映到界面）与**卸载**。不可卸载的插件不显示卸载按钮。
- 工具栏：**全选**、**按插件名称搜索**、**批量启用**、**批量禁用**、**批量卸载**。三个批量操作都必须先勾选行，避免误伤全部插件。
- 勾选的行有明显选中态（深色描边 + 底色）；不可用的批量按钮显示为灰色，与可用状态区分。
- 顶部「刷新」按钮重新扫描插件列表；操作成功/失败都有明确的中文提示，失败时逐条列出出问题的包名与原因。
- 卸载、启用、禁用直接调用 DSH 自身的 `pluginManager`（pnpm），不引入任何新依赖。

## 安装

从 npm 安装（`dsh plugin add` 接受包名）：

```
dsh plugin add @halcyon6669/dsh-plugin-manager
```

或在 DSH「插件 → 添加插件」对话框里粘贴包名 `@halcyon6669/dsh-plugin-manager` 安装。

## 升级

重新执行同一条命令即可（pnpm 用新版本覆盖旧版本，无需先卸载）：

```
dsh plugin add @halcyon6669/dsh-plugin-manager
```

## 使用约定

- 禁用 / 启用 / 卸载只对已安装的插件生效。
- 部分操作需要重启 DSH 才能完全生效，界面会提示「需重启生效」。
- 卸载是否会移除插件的本地文件由 DSH 的 `pluginManager` 决定，本插件不做额外文件清理。

## 文件

- `index.js` — Host 半侧：扫描已安装插件、暴露 REST API、调用 DSH 的启用/禁用/卸载能力。
- `client.js` — Client 半侧：注册 `plugins.tab`，渲染插件列表、行内操作、选择态与批量工具栏。
- `cordis.patch.yml` — bundle 注入声明。
- `locale/`、`icon.svg`、`docs/DETAIL.md` — 元数据与详情。
- `test-offline-market.cjs` — 无 DSH 实例的 headless 单元校验脚本。

## REST 端点（Host，`/plugins/offline-market/api`）

全部端点 JSON 进出，响应体都含 `ok`。界面只使用下面四个端点：

| 方法 + 路径 | 请求体 | 说明 |
| --- | --- | --- |
| `GET /bundles?force=1` | — | 已安装插件列表：`{ok, rows, count, ...}`；`force=1` 跳过缓存。 |
| `POST /enable` | `{name, enabled}` | 启用/禁用指定插件；`enabled` 非布尔返回 400，不能操作本插件自身。 |
| `POST /remove` | `{name}` | 卸载插件。 |
| `POST /batch` | `{action, names}` | `action` ∈ `enable`\|`disable`\|`remove`，顺序执行并逐行报告 `{ok, results, okCount, failCount}`。 |

Host 侧仍保留历史端点（`/config`、`/install`、`/install-url`、`/install-npm`、`/upgrade`、`/delete-file`、`/ignore`、`/updates`）以兼容旧调用，但「插件管理」界面已不再使用它们。

## 本地校验

```
node --check index.js
node --check client.js
node test-offline-market.cjs
```
