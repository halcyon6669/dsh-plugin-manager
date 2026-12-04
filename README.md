# dsh-offline-market

离线插件市场（合并版）：把「从 URL 安装」和「本地 tgz 更新/安装」合到「插件」页的同一个标签页里。远程 tgz 会先下载到本地目录，再用 `file:` 本地路径安装，因此 profile 里的来源显示为本地路径，而不是远程 URL。

## 功能

- 「插件」页新增「离线插件市场」标签页，四个区域：
  1. **从 URL 安装** — 只粘贴远程 `.tgz` 直链。远程 tgz 先下载到 tgz 目录，再用本地路径安装（来源显示本地），来源 URL 会被记住供「更新」使用。
  2. **从 npm 源安装** — 可更改 registry（全局设置，存插件 config），只填包名即从该源安装最新版。
  3. **tgz 目录** — 设置一个本地目录并持久化。远程 tgz 下载到这里；同时也是本地扫描的来源。
  4. **插件列表** — 覆盖所有已安装的 profile 插件（没有 tgz、没有来源的也列出）。右上角「刷新」按钮扫描目录内所有 `*.tgz`、读取包内 `package.json` 得到名称与版本，并检查来源 URL / registry 的最新版本，按判定顺序分五种状态：
     - `可更新 / update` — 目录里有同包更高版本的 tgz → 「更新」从本地 tgz 装
     - `可更新 / source` — 已记录来源 URL、该 URL 现在提供更高版本 → 「更新」重新下载来源包，成功后删除旧版本 tgz
     - `可更新 / registry` — 没有来源 URL、registry 列出更高版本 → 「更新」走 npm 源升级
     - `未安装 / install` — 本机没装、目录里有 tgz → 「安装」
     - `已最新 / current` — 其余情况（含 `ignored` 跳过检查的包），无主按钮
     - registry 最新版本由 `/-/package/<name>/dist-tags` 直接查询（小 JSON，百毫秒级）；未配置 registry 时 npmjs 与 npmmirror 竞速取先返回者。不走 `pluginManager.listVersions`——那条路要下完整 packument 再逐版本取 manifest，单包 16–80 秒。
  - 每一行有「禁用更新 / 禁用·启用 / 删除文件 / 卸载」行内操作（「删除文件」只在有本地 tgz 时出现），卸载保留本地 tgz 便于重装。
  - 列表上方有「全选」+「按插件名称搜索」+ 五个批量操作（批量更新 / 启用 / 禁用 / 删除文件 / 卸载）；过滤时统计行会显示匹配数量。
  - 「批量更新」不勾选任何行时更新**全部可更新行**（一次点完所有升级），勾选了就只动勾选的那些；启用 / 禁用 / 删除文件 / 卸载必须先勾选，避免误伤全部插件。
- 从远程 URL 装的插件，其来源 URL 会记录在 tgz 目录内的 `.dsh-offline-market.json`；刷新时即按该地址检查版本，「从源更新」就是重新下载这个地址（`latest` 或固定 URL 都可用），不必事先把新包放进目录。
- 所有安装/更新都用 `file:<tgz绝对路径>` spec 调用 `pluginManager.installBundle(spec, { enabled: true })`：零网络下载、运行时依赖来自 pnpm 内容寻址 store 的硬链接。
- 升级无需卸载旧版：新版本 `file:` spec 覆盖旧版是 pnpm 原子替换（+1 −1），desktop profile 无 HMR，`installBundle` 允许同包不同 spec 覆盖。
- 安装失败会显示 `error.diagnostic`（pnpm 真实报错），不再只显示裸 `operation-error`。

## 安装

从 npm 安装（`dsh plugin add` 接受包名）：

```
dsh plugin add dsh-offline-market
```

或先 `npm pack` / 从 Releases 下载 tgz，再用 DSH 的「插件 → 添加插件」选本地 tgz/目录：

```
dsh plugin add <tgz 绝对路径>
```

## 使用约定

- 每个版本用**不同文件名**（`my-plugin-1.0.0.tgz` / `my-plugin-1.1.0.tgz`）。远程 tgz 下载时自动按 `包名-版本.tgz` 命名，绝不覆盖；同名覆盖会触发 pnpm integrity 校验失败（被当作供应链风险拒绝）。
- 目录里同时有多个版本时，自动选最高版本。
- 无效 tgz（无 package.json / 缺 name/version）会被跳过，不显示。
- 安装远程 tgz 前必须配置 tgz 目录，否则会提示先在 设置 → 通用 或本页配置。
- 「从源更新」要求该插件当初是通过本插件的「从 URL 安装」装的（这样才有来源记录）；npm 源安装的插件没有来源 URL，更新时回退 registry（见 `/upgrade`）。

## 文件

- `index.js` — Host 半侧：下载远程 tgz、扫描目录、版本比较、来源记录、REST API、调用安装器。
- `client.js` — Client 半侧：注册 `plugins.tab`，渲染 URL 安装框、目录设置、插件列表与卸载按钮。
- `cordis.patch.yml` — bundle 注入声明，配置字段 `tgzDir` 与 `registry`（registry 是全局设置，放 config 而非 sidecar）。
- `.dsh-offline-market.json`（运行时生成于 tgz 目录）— 记录每个包的 `sources`（来源 URL）、`files`（本地 tgz 路径）、`synced`（已同步版本）与 `ignored`（「禁用更新」标记）。
- `locale/`、`icon.svg`、`docs/DETAIL.md` — 元数据与详情。
- `test-offline-market.cjs` — 无 DSH 实例的 headless 单元校验脚本。

## REST 端点（Host，`/plugins/offline-market/api`）

全部端点 JSON 进出，响应体都含 `ok`。

| 方法 + 路径 | 请求体 | 说明 |
| --- | --- | --- |
| `GET /bundles?force=1` | — | 扫描结果：`{ok, configured, dir, registry, rows, count, scanned, skipped, stats:{ms, checked, cached}}`。每行含 `status: 'update'|'source'|'registry'|'install'|'current'`；`force=1` 跳过 5 分钟版本检查缓存。 |
| `GET /updates` | — | 同 `/bundles`，但 `rows` 只留 `update`/`source`/`registry` 三种有更新的行。 |
| `GET /config` | — | `{ok, tgzDir, registry, sources}`，`sources` 为已记录的来源 URL。 |
| `POST /config` | `{tgzDir?, registry?}` | 经 `configEditor.edit` 合并写入插件 config；两字段都可选、至少给一个。保存后插件重启，返回 `restarting:true`。registry 存在插件 config 而非 sidecar。 |
| `POST /install` | `{file, name?}` | 从本地 tgz 文件安装/更新。 |
| `POST /install-url` | `{url, requestId?}` | **只接受远程 `.tgz` 直链**；其它输入（含 npm 包名、Git 地址）返回 400，npm 包名请用 `/install-npm`。远程 tgz 先下载到 tgz 目录、再用本地 `file:` 路径安装并记录来源。 |
| `POST /install-npm` | `{name, registry?}` | 按包名从 registry（缺省为当前配置值）安装最新版，内部调用 `installBundle(name, { enabled:true, registry, requestId })`；`name` 为空返回 400。 |
| `POST /upgrade` | `{name, requestId?}` | 有 sidecar 来源时走「重新下载来源包 → 安装 → 删旧包」（`via:'source'`）；**没有来源时回退到 registry**（`updateBundle`，`via:'registry'`）。响应含 `via`。 |
| `POST /enable` | `{name, enabled}` | `setBundleEnabled(name, enabled)`；`enabled` 非布尔返回 400，且不能操作本插件自身。 |
| `POST /delete-file` | `{name}` | 删除该包在 tgz 目录里的全部本地 tgz 并清 `files[name]`，返回 `{ok, deleted:[...]}`；没有文件返回 400。 |
| `POST /ignore` | `{name, ignored}` | 写/清 `ignored[name]`（「禁用更新」），返回 `{ok, ignored}`；真值表示该包跳过更新检查。 |
| `POST /remove` | `{name}` | 卸载插件，清除其来源/文件/已同步 sidecar 记录但保留本地 tgz。 |
| `POST /batch` | `{action, names}` | 顺序执行 `action` ∈ `update`\|`enable`\|`disable`\|`delete-file`\|`remove`，逐行报告：`{ok, action, results:[{name, ok, message}], okCount, failCount}`。单行失败不影响后续行。 |

## 本地校验

```
node --check index.js
node --check client.js
node test-offline-market.cjs
```
