# 离线插件市场 · Offline Plugin Market

一个 DSH 插件：在「插件」页增加「离线插件市场」标签页，提供**从 URL 安装**、**从 npm 源安装**和**本地 tgz 更新/安装**。远程 tgz 会先下载到本地目录，再用 `file:` 本地路径安装，因此插件来源显示为本地路径，而不是远程 URL。

## 工作方式

1. 在标签页里设置一个本地 tgz 目录（例如 `D:\offline-plugins`）。目录路径持久化到插件配置，重载后保留。
2. **从 URL 安装 / 从 npm 源安装**：
   - 远程 `.tgz` 直链 → 先下载到 tgz 目录（按 `包名-版本.tgz` 命名）→ 用本地 `file:` 路径安装（来源显示本地）；来源 URL 会记录在 tgz 目录的 `.dsh-offline-market.json`，供刷新时检查版本与「从源更新」使用。`/install-url` 只收 `.tgz` 直链。
   - 未配置目录时，远程 tgz 安装会报错并提示先配置目录。
   - npm 包名 → 走「从 npm 源安装」（`/install-npm`），按当前 registry（可改）安装最新版，不经下载。
3. **插件列表**：点右上角「刷新」会扫描 tgz 目录里的所有 `*.tgz`，读取包内 `package.json` 得到包名与版本，并实时检查每个已装插件的来源 URL 与 npm registry 的最新版本，与本机已安装插件对比。列表覆盖**所有已安装的 profile 插件**（没有 tgz、没有来源的也列出），共五种状态（按判定顺序，命中即止）：
   - `update`（可更新）— 目录里有同包更高版本的 tgz → 「更新」从本地 tgz 装
   - `source`（可更新）— 已记录来源 URL，且该 URL 现在提供更高版本 → 「更新」点击时从来源下载最新包并安装
   - `registry`（可更新）— 已安装、没有来源 URL，registry 列出了更高版本 → 「更新」走 npm 源升级
   - `install`（未安装）— 本机没装、目录里有 tgz → 「安装」
   - `current`（已最新）— 其余情况（含被 `ignored` 跳过检查的包）→ 无主按钮
   - 每行末尾还有「禁用更新 / 禁用·启用 / 删除文件 / 卸载」行内操作；「删除文件」只在有本地 tgz 的行出现，卸载后保留本地 tgz，便于之后从列表重新安装。顶部工具栏提供全选、按名搜索和五个批量操作（更新 / 启用 / 禁用 / 删除文件 / 卸载）。
4. **从源更新**：通过本插件「从 URL 安装」装的插件，来源 URL 记录在 tgz 目录的 `.dsh-offline-market.json`。点「更新」时重新下载该地址 → 校验包内版本高于已装版本 → 安装 → **成功后删除被替换的旧版本 tgz**（并在 sidecar 更新文件指针）。目录里一开始不需要预先放新包；来源 URL 可以是固定版本，也可以是 `latest` 之类始终指向最新包的地址。是否「有更新」由刷新时的实时检查决定，只有真的更高版本才显示「更新」按钮。
5. 所有安装/更新都用 `file:<本地tgz绝对路径>` 调用安装器（`installBundle`，`enabled:true`），**本地安装零网络下载**；运行时依赖来自 pnpm 内容寻址 store 的硬链接。
6. 升级无需卸载旧版：新版本 `file:` spec 覆盖旧版是 pnpm 原子替换（+1 −1），desktop profile 无 HMR，安装器允许同包不同 spec 覆盖。
7. **从 npm 源安装**：registry 可在本页更改、包名单独填写，「安装最新版」从该 registry 安装；registry 是全局设置，存放在插件 config（`cordis.patch.yml` 的 `config`）里，**不进 sidecar**，因为它不是按包记录的。sidecar `.dsh-offline-market.json` 记录每个包的 `sources`（来源 URL）、`files`（本地 tgz 路径）、`synced`（上次同步到的版本）和新增的 `ignored`（真值表示「禁用更新」、跳过该包的所有更新检查）；缺字段时按空对象处理。
8. **缓存与统计**：版本检查结果在进程内缓存 5 分钟，`GET /bundles?force=1`（刷新按钮）跳过缓存；统计行给出扫描数、可更新数、可安装数以及读取耗时 / 检查数 / 缓存命中数，单个包检查失败不会让整个扫描报错。registry 最新版本直接查 `/<registry>/-/package/<name>/dist-tags`（只取标签里的最高版本）；未配置 registry 时先问 `registry.npmmirror.com`，只有该主机**完全没有应答**时才退到 `registry.npmjs.org`（镜像明确回 404/401 表示这个包镜像里没有，不再白跑一次上游）。不使用 `pluginManager.listVersions`——它会下载完整 packument 再逐版本取 manifest，实测单包 16–80 秒，是之前「读取 23609ms」的根因。点击「更新」时的实际升级仍走 `updateBundle`/`listVersions`，那里需要 DSH 的引擎与 peerDependencies 兼容性判定。

## 为什么每个版本要用不同的文件名

pnpm 会用 tgz 内容做 integrity 校验。同名覆盖（例如始终叫 `my-plugin.tgz` 却换掉内容）会触发 integrity 失配，被当成供应链风险拒绝安装。请为不同版本使用不同文件名：

```
my-plugin-1.0.0.tgz
my-plugin-1.1.0.tgz
my-plugin-2.0.0.tgz
```

远程 tgz 下载时自动按 `包名-版本.tgz` 命名，绝不覆盖。目录里同时存在多个版本时，自动选版本最高的那个；「从源更新」成功后会自动删除旧版本文件。

## 打包插件

请先用 `package-dsh-plugin-tgz` 技能把插件源码打成自包含的 tgz（含运行时依赖、可离线运行），再放进上面的目录。

## 诊断

Host API（本地回环端口 `/plugins/offline-market/api`，JSON 进出、响应均含 `ok`）：

- `GET  /bundles?force=1` — 扫描结果（每行含 `status: update|source|registry|install|current`，以及 `stats:{ms,checked,cached}`），`force=1` 跳过版本检查缓存
- `GET  /updates` — 只返回 `update`/`source`/`registry` 三种有更新的行
- `GET  /config` — 当前配置的目录、registry 与已记录的来源 URL
- `POST /config` — `{"tgzDir":"...","registry":"..."}` 合并写入插件 config（会重启插件）
- `POST /install` — `{"file":"<tgz绝对路径>","name":"..."}` 从本地 tgz 安装/更新
- `POST /install-url` — `{"url":"<远程.tgz直链>","requestId":"..."}` **只收 `.tgz` 直链**（远程 tgz 先下载再本地装，并记录来源）；npm 包名请用 `/install-npm`
- `POST /install-npm` — `{"name":"...","registry":"..."}` 按包名从 registry 安装最新版
- `POST /upgrade` — `{"name":"...","requestId":"..."}` 有来源时重新下载来源包并安装、删旧包（`via:'source'`）；**无来源时回退 registry**（`via:'registry'`）
- `POST /enable` — `{"name":"...","enabled":true|false}` 启用/禁用指定 bundle
- `POST /delete-file` — `{"name":"..."}` 删除该包全部本地 tgz 并清 `files[name]`，返回 `deleted` 列表
- `POST /ignore` — `{"name":"...","ignored":true|false}` 写/清 `ignored[name]`（禁用更新，跳过检查）
- `POST /remove` — `{"name":"..."}` 卸载插件，清除来源/文件/已同步 sidecar 记录但保留本地 tgz
- `POST /batch` — `{"action":"update|enable|disable|delete-file|remove","names":[...]}` 顺序执行、逐行报告 `results`/`okCount`/`failCount`

安装失败会返回 pnpm 的真实报错（`error.diagnostic`），而不是只显示 `operation-error`。
