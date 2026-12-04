# 离线插件市场 UI 对齐（参考截图）— 设计说明

参考图：`docs/ui-reference.jpg`（1076×819，用户提供）。

本文件是 `docs/superpowers/plans/2026-12-04-offline-market-ui.md` 的 Spec。计划从本文件出发，执行者需要同时读两份。

## 1. 目标

把 `dsh-offline-market` 的「插件」页从当前的「离线更新 / 安装」单卡片列表，改成参考截图里的**离线插件市场**：

1. 顶部只有一行说明，没有大标题。
2. 三个来源区：**从 URL 安装**（远程 .tgz 直链）、**从 npm 源安装**（可改 registry + 只填包名）、**tgz 目录**（一行路径 + 更改）。
3. 统计行给出扫描数、可更新数、可安装数，以及**读取耗时 / 检查数 / 缓存命中数**。
4. 工具栏：全选 + 按插件名搜索 + 五个批量操作（更新 / 启用 / 禁用 / 删除文件 / 卸载）。
5. 列表覆盖**所有已安装的 profile 插件**（不只是目录里有 tgz 的那些），每行给出状态胶囊、`已装 x（已是最新）`、本地 tgz 文件名，以及四个行内操作：**禁用更新 / 禁用·启用 / 删除文件 / 卸载**。

## 2. 非目标

- 不引入依赖、不引入构建步骤、不拆文件（见 Global Constraints 的「单文件」理由）。
- 不做版本历史选择、不做降级、不做详情面板（参考图里没有）。
- 不接管 DSH 官方插件的启用禁用（只处理 profile 自有插件）。
- 不改插件 id、slot、`plugins.tab` 的注册方式与 order=20。

## 3. 参考 UI 逐字规格

### 3.1 顶部

| 位置 | 文案 | 形态 |
| --- | --- | --- |
| 左上 | `远程 tgz 先下载到本地再用本地路径安装 · 更新会重新下载来源包并安装、删除旧包` | 小号次要色，无标题 |
| 右上 | — | 参考图有两个极淡控件，分辨率不足以辨认；本设计只保留一个 `刷新` 幽灵按钮（见 §9） |

### 3.2 卡片「从 URL 安装」

- 标题：`从 URL 安装`
- 输入框 placeholder：`只填远程 .tgz 直链`
- 按钮：`下载并安装`（浅底 + 细描边，**不是**深色实心）
- 说明：`远程 tgz 会先下载到下方 tgz 目录，再用本地路径安装（来源显示为本地）。来源 URL 会被记住，供「更新」使用。`

### 3.3 卡片「从 npm 源安装」

- 标题：`从 npm 源安装`
- 第一行：registry 输入框（等宽字体），当前值；右侧 `更改` 按钮（浅底描边）
- 第二行：包名输入框，placeholder `只填包名，例如 dsh-db-mcp`；右侧 `安装最新版`（**深色实心**）
- 说明：`将从 <registry> 源安装该插件的最新版本。`（`<registry>` 是当前生效值；生效值为空时整句替换为 `将从 pnpm 默认源安装该插件的最新版本。`）

### 3.4 tgz 目录行

- 窄条（不是卡片）：等宽字体路径，例如 `D:\Program Files (x86)\dsh-plugin`，右侧 `更改` 按钮。
- 未配置时：一行卡片，输入框 placeholder `本地 tgz 目录，例如 D:\offline-plugins` + `保存目录`；有值时编辑态额外给 `取消`。

### 3.5 统计行

`扫描 {scanned} 个 tgz · 可更新 {updateCount} · 可安装 {installCount} · 读取 {ms}ms（检查 {checked} 个 · 缓存命中 {cached}）`

- 目录未配置时省略「读取 …（检查 …）」这一段。
- 有搜索词时在末尾追加 ` · 匹配 {visible}`。

### 3.6 工具栏

顺序固定：`☐ 全选` → 搜索框（placeholder `按插件名称搜索`）→ `批量更新` → `批量启用` → `批量禁用` → `批量删除文件` → `批量卸载`。

按钮形态（参考图）：

| 按钮 | 形态 |
| --- | --- |
| 批量更新 | 深色实心（主按钮） |
| 批量启用 | 绿色描边 + 绿字 |
| 批量禁用 | 灰/淡紫描边 + 淡字（无适用行时禁用） |
| 批量删除文件 | 橙色描边 + 橙字 |
| 批量卸载 | 红色描边 + 红字 |

作用对象：

- `批量更新`：未勾选任何行时作用于**全部可更新行**（`可更新` / `需从源升级` / `npm 源有新版`），
  有勾选时只作用于勾选行；只要还有可更新行，未勾选状态下它保持可点。
- 其余四个批量按钮（启用 / 禁用 / 删除文件 / 卸载）只在**有勾选**时可点，
  未勾选时禁用，避免误伤全部插件。

### 3.7 列表行

三行文本：

1. `☐` + 包名（加粗）+ 状态胶囊
2. 版本行（见 §6）
3. 本地 tgz 文件名（等宽小字）——**没有本地文件时不渲染这一行**

右侧按钮，顺序固定：`禁用更新`（琥珀/黄）→ `禁用`/`启用`（靛蓝）→ `删除文件`（橙）→ `卸载`（红）。
`删除文件` 只在第 3 行存在时渲染；`禁用更新`/`禁用`/`卸载` 只在已安装的行渲染。

## 4. 数据模型

### 4.1 sidecar 状态文件 `.dsh-offline-market.json`

```json
{
  "sources":  { "<包名>": "<远程 tgz URL>" },
  "files":    { "<包名>": "<绝对路径，正斜杠>" },
  "synced":   { "<包名>": "<上次从来源同步到的版本>" },
  "ignored":  { "<包名>": true }
}
```

`ignored` 为新增字段：真值表示该包**跳过更新检查**（「禁用更新」）。读写仍走 `readState` / `writeState`，缺字段时按空对象处理（与现有三个字段一致）。

**registry 不进 sidecar**，进插件 config（`cordis.patch.yml` 的 `config`），因为它是全局设置而不是按包记录。

### 4.2 行（Row）

```ts
{
  name: string
  installed: string | null
  available: string | null
  file: string | null          // 绝对路径
  basename: string             // '' 表示没有本地文件
  spec: string                 // 'file:' + 正斜杠路径，无文件时 ''
  status: 'update' | 'source' | 'registry' | 'install' | 'current'
  enabled: boolean             // bundle 层是否在跑
  removable: boolean
  source: string | null
  ignored: boolean
}
```

### 4.3 行的来源集合

`rows` = 已安装 profile 插件 ∪ 目录里所有可读 tgz 的包名。

- **已安装 profile 插件**：`bundle.installed && bundle.availability !== 'installation'`，且 `bundle.name !== 'dsh-offline-market'`（不列出自己，避免自我卸载）。
- **目录 tgz**：每个包名只取版本最高的一个文件。
- `availability === 'installation'`（DSH 自带）一律不列。

与当前实现的差别：**没有 tgz、没有来源的已安装插件也要列出**（参考图里 `@local/dsh-doc-reader` 就是这种行）。目录未配置时仍然列出已安装插件（`configured: false`，`scanned: 0`）。

### 4.4 状态判定（按顺序，命中即止）

| status | 条件 |
| --- | --- |
| `update` | 目录里有同包更高版本 tgz |
| `source` | 已记录来源 URL，且该 URL 现在提供更高版本 |
| `registry` | 已安装、来源 URL 为空、registry 列出了更高版本 |
| `install` | 未安装、目录里有 tgz |
| `current` | 其余（含 `ignored` 跳过的包） |

`ignored` 的包不做 `source` / `registry` 检查，直接落到 `current`。

排序：`rank = { source: 0, registry: 0, update: 1, install: 2, current: 3 }`，同 rank 按包名 `localeCompare`。

## 5. HTTP 接口

全部在 `/plugins/offline-market/api` 前缀下，JSON 进出。返回体一律含 `ok`。

| 方法 + 路径 | 请求 | 响应要点 |
| --- | --- | --- |
| `GET /bundles?force=1` | — | `{ok, configured, dir, registry, rows, count, scanned, skipped, stats:{ms, checked, cached}}`；`force` 跳过缓存 |
| `GET /updates` | — | 同 `collectBundles`，`rows` 只留 `update`/`source`/`registry` |
| `GET /config` | — | `{ok, tgzDir, registry, sources}` |
| `POST /config` | `{tgzDir?, registry?}` | 经 `configEditor.edit` 合并写入，`{ok, tgzDir, registry, restarting:true}`；两个字段都可选，至少给一个 |
| `POST /install` | `{file, name?}` | 本地 tgz 安装（现有行为） |
| `POST /install-url` | `{url, requestId?}` | **只接受远程 .tgz 直链**；其它输入 400：`只支持远程 .tgz 直链，npm 包名请用「从 npm 源安装」。` |
| `POST /install-npm` | `{name, registry?}` | `installBundle(name, {enabled:true, registry, requestId})`；`name` 为空 400 |
| `POST /upgrade` | `{name, requestId?}` | 有 sidecar 来源走「重下 → 安装 → 删旧包」；否则走 `updateBundle(name, newest, {registry})`。响应含 `via:'source'\|'registry'` |
| `POST /enable` | `{name, enabled}` | `setBundleEnabled(name, enabled)`；`enabled` 非布尔 400 |
| `POST /delete-file` | `{name}` | 删除该包的本地 tgz 并清 `files[name]`，`{ok, deleted:[...]}`；没有文件 400 |
| `POST /ignore` | `{name, ignored}` | 写/清 `ignored[name]`，`{ok, ignored}` |
| `POST /remove` | `{name}` | 现有行为（卸载 + 清 sidecar 记录，保留 tgz） |
| `POST /batch` | `{action, names}` | 顺序执行，`{ok, action, results:[{name, ok, message}], okCount, failCount}` |

`action` ∈ `update` | `enable` | `disable` | `delete-file` | `remove`。`update` 按行状态分别走本地安装或来源/registry 升级。批量**顺序**执行（pnpm 不能并发跑同一个 profile）。

内部复用：把每个动作写成 `apply(ctx)` 作用域内的 `async function runXxx(...)`（`runEnable` / `runDeleteFile` / `runRemove` / `runUpdateRow`），路由只做参数校验与 JSON 封装，`/batch` 直接循环调用，不走 HTTP。

## 6. 状态与按钮矩阵

| status | 胶囊 | 版本行（第 2 行） | 主按钮 | 禁用更新 | 禁用/启用 | 删除文件 | 卸载 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `update` | `可更新` | `已装 {installed} → 本地有 {available}` | `更新` | ✓ | ✓ | 有文件时 | ✓ |
| `source` | `可更新` | `已装 {installed} → 来源有 {available}` | `更新` | ✓ | ✓ | 有文件时 | ✓ |
| `registry` | `可更新` | `已装 {installed} → npm 源有 {available}` | `更新` | ✓ | ✓ | 有文件时 | ✓ |
| `install` | `未安装` | `版本 {available}（未安装）` | `安装` | — | — | 有文件时 | — |
| `current` | `已最新` | `已装 {installed}（已是最新）` | — | ✓ | ✓ | 有文件时 | ✓ |
| `current` + `ignored` | `已最新` | `已装 {installed}（已禁用更新）` | — | `启用更新` | ✓ | 有文件时 | ✓ |

- 已安装但 `enabled === false`：胶囊文字换成 `已禁用`，版本行不变，`禁用` 按钮变 `启用`。
- `removable === false` 时不渲染 `卸载`。

批量按钮的可用性：至少选中 1 行，且选中行里至少 1 行适用该动作。
`全选` 复选框在部分选中时显示 indeterminate。

## 7. 缓存与统计

- 进程内缓存：`Map`，键 `${name}|${registry||''}|${installed}`，值 `{version, at}`，TTL `5 * 60 * 1000`。
- 命中缓存不发起网络请求；`GET /bundles?force=1` 忽略缓存并回写。
- `stats.ms`：`collectBundles` 整体耗时的整数毫秒。
- `stats.checked`：本轮**解析过更新状态的已安装插件数**（含缓存命中）。
- `stats.cached`：其中由缓存直接回答的数量。
- 单个包的检查失败（network / not-updatable）不得让 `/bundles` 失败：该行按 `current` 处理。

## 8. 主题与样式约束

只用下列 14 个 token（`cordis_inspect_query` 主题提供者给出的权威列表），全部需在浅色与深色下可读：

`--dsw-alias-bg-base`、`--dsw-alias-bg-layer-1`、`--dsw-alias-bg-layer-2`、`--dsw-alias-bg-overlay`、`--dsw-alias-border-l1`、`--dsw-alias-border-l2`、`--dsw-alias-brand-primary`、`--dsw-alias-label-primary`、`--dsw-alias-label-secondary`、`--dsw-alias-state-error-primary`、`--dsw-alias-state-idle-primary`、`--dsw-alias-state-success-primary`、`--dsw-alias-state-warn-primary`、`--dsw-specific-sidebar-fill`。

当前 `client.js` 里引用了 6 个**不存在**的 token（`--dsw-alias-border-l3`、`--dsw-alias-label-on-color`、`--dsw-alias-button-primary-fill`、`--dsw-alias-button-primary-hover`、`--dsw-alias-label-dimmed`、`--dsw-alias-interactive-bg-hover`），必须全部替换。

深色实心按钮用 `background: var(--dsw-alias-label-primary); color: var(--dsw-alias-bg-base)`（互为反色，两个主题都成立），不用硬编码十六进制。

描边彩色按钮：`background: transparent; border: 1px solid currentColor; color: <状态 token>`。

## 9. 与截图的偏差（显式决策）

1. **右上角控件**：参考图两个极淡控件无法辨认。只实现一个 `刷新` 幽灵按钮（`GET /bundles?force=1`）。理由：更新检查有 5 分钟缓存，没有强制刷新的入口，用户无法主动看到新版本。
2. **`禁用` 按钮的另一个状态**：参考图只出现 `禁用`。已禁用的行显示 `启用`。
3. **`已禁用` 胶囊**：参考图没有；用于解释第 2 点。
4. **`启用更新` 文案**：参考图只出现 `禁用更新`；`ignored` 的行显示 `启用更新`。

## 10. 验收

1. `node --check index.js`、`node --check client.js`、`node test-offline-market.cjs` 全绿。
2. 装上后「插件」页的文案、按钮顺序、颜色与参考图一致（对照 `docs/ui-reference.jpg`）。
3. 目录里放一个比已装版本高的 tgz → 该行变 `可更新`，`批量更新` 可点，执行后 `已装` 版本变化、旧 tgz 被删。
4. 把某行「禁用」→ 该插件的 bundle 层消失（重启后仍生效），再「启用」恢复。
5. 「删除文件」删掉 tgz 后该行第 3 行消失、`删除文件` 按钮消失、`可安装` 计数不变（已安装行不计可安装）。
6. 断网时 `/bundles` 仍返回 200，`已最新` 行照常渲染，`读取` 耗时与检查数正常显示。
