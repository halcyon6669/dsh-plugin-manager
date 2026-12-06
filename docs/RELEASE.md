# 发布与升级操作说明

`@halcyon6669/dsh-plugin-manager` 发布在 npm：<https://www.npmjs.com/package/@halcyon6669/dsh-plugin-manager>。
源码与发布流水线在 GitHub：<https://github.com/halcyon6669/dsh-plugin-manager>。

> npm 包名为 `@halcyon6669/dsh-plugin-manager`，源码仓库为 `halcyon6669/dsh-plugin-manager`（v1.2.0 起；旧名 `dsh-offline-market` 已废弃）。`@halcyon6669` 是 halcyon6669 自己的 npm scope，无作用域的 `dsh-plugin-manager` 已被他人占用。

## 一、用户怎么装 / 怎么升级

安装（首次）：

```
dsh plugin add @halcyon6669/dsh-plugin-manager
```

或在 DSH「插件 → 添加插件」对话框里粘贴包名 `@halcyon6669/dsh-plugin-manager`、远程 `.tgz` 直链或本地 tgz/目录后安装。

升级：重新执行同一条命令即可（pnpm 会用新版本覆盖旧版本，无需先卸载）。旧的「离线更新 / 安装」标签页已改为「插件管理」，只做已装插件的启用 / 禁用 / 卸载。

## 二、维护者怎么发新版本

发布走 GitHub Actions + npm OIDC trusted publishing，不需要任何 npm token，日常发版就是「bump 版本 → 提交 → 推 tag」。trusted publisher 已配置好（见第 3 节）；若日后换包名或换仓库，必须重新配置，否则流水线会在 `npm publish` 处拿到 E404（npm 把「无发布权限」也回成 404）。

1. 改代码，跑本地校验：

   ```
   node --check index.js
   node --check client.js
   node test-offline-market.cjs
   ```

2. 更新 `package.json` 的 `version`（遵循 semver；每个版本在 dist-packages 里用独立文件名，不要覆盖旧 tgz —— 覆盖同名 tgz 会触发 pnpm integrity 校验失败）。

3. 提交并推送到 `main`：

   ```
   git add -A
   git commit -m "Release vX.Y.Z" -F <msg文件>   # 中文说明用 -F 文件，避免 -m 拆坏
   git push origin main
   ```

4. 打 annotated tag 并推送，触发发布：

   ```
   git tag -a vX.Y.Z -F <msg文件>
   git push origin vX.Y.Z
   ```

5. GitHub Actions（`.github/workflows/publish.yml`）会：校验 tag 与 package.json 版本一致 → 语法检查 → 跑单测 → `npm pack --dry-run` → `npm publish --access public --provenance` → 轮询 registry 直到确认上线。
   - 若该版本已在 npm 上，流水线会**自动跳过**发布（幂等），重复推 tag 不会报错。
   - 可在 Actions 页面用 `workflow_dispatch` 手动触发；此时 ref 是分支而非 tag，跳过 tag/版本一致性校验，以 `package.json` 的版本为准。

## 三、npm 端一次性配置（已完成，仅换包名时需要重做）

trusted publisher 已配置，`v*` tag 推送即可自动发布，不再需要 token。配置值：

- Provider: **GitHub Actions**
- Owner: **halcyon6669**
- Repository: **dsh-plugin-manager**
- Workflow filename: **publish.yml**（只填文件名，含 `.yml`）
- Environment: **留空**
- Allowed actions: **npm publish** 与 **npm stage publish** 都需勾选（本流水线用 `npm publish`；npm 实际登记了 `createPackage` + `createStagedPackage` 两项权限）

配置命令（需一次安全密钥）：

```
npm trust github @halcyon6669/dsh-plugin-manager \
  --file publish.yml --repo halcyon6669/dsh-plugin-manager --allow-publish
```

注意：新创建的 trusted publisher 配置必须在 **2 天内完成首次发布**，否则过期需删除重建。

## 四、发布历史（备查）

本包账户的 2FA 是 **WebAuthn 安全密钥**（`npm profile get` → `tfa.mode = auth-and-writes`），验证器 App 的 6 位 TOTP 对它无效。需要人工发布时只有一条路：

1. `npm stage publish . --access public --provenance=false --json` —— **这一步不需要 2FA**，tarball 进 registry 暂存区并长期保留。
2. `npm stage approve <stage-id> --json` —— 触发 2FA，报 `EOTP` 并返回 `authUrl` / `doneUrl`（**只有 `--json` 才给明文**，普通输出会打码成 `***`）。
3. 在浏览器打开 `https://www.npmjs.com/auth/cli/<uuid>` 完成安全密钥验证（**不是** `/login/<uuid>`，后者 404）。会话约 5 分钟过期。
4. 轮询 `doneUrl`：200 时返回 16 位 token（`retry-after` 单位是**秒**），立刻 `npm stage approve <stage-id> --otp=<token>`。

踩过的坑：

- npm 把「无发布权限」也回成 `E404 PUT ... Not found`。CI 里看到 404 先查 trusted publisher，不要怀疑包名。
- 无作用域名 `dsh-plugin-manager` / `dsh-plugin-hub` / `dsh-bundle-manager` 都已被他人占用，必须用 `@halcyon6669/` 作用域。
- `npm publish --stage` 是错误用法（未知配置项），正确是 `npm stage publish`。

版本记录：

- `1.1.0`（旧包名 `dsh-offline-market`）：走 stage + approve 上线。registry 里残留占位版本 `0.0.0-stage`，但 `dist-tags.latest` 正常，不影响安装。
- `1.2.0`（新包名 `@halcyon6669/dsh-plugin-manager`，显示名「DSH 插件管理」）：走 stage + approve 上线；当时 OIDC workflow 因 trusted publisher 未配置而 404 失败。
- `1.2.1`：**首次完全走 GitHub Actions OIDC 自动发布**。推 `v1.2.1` tag 后流水线 `npm publish` 成功，registry 带回 SLSA provenance（`predicateType: https://slsa.dev/provenance/v1`）。至此自动发布链路已验证可用，日常发版只需 bump 版本 + 推 tag。
- `1.2.2`：修 `1.2.1` 的致命回归——`client.js` 注册的模块 id 仍是改名前的 `dsh-offline-market`，而加载器按**包名**索引 client 图节点，导致 bundle 被执行两次并抛 `client-modules: duplicate factory registration`，标签页完全不出现。模块 id 与 `TAG_ID` 改回包名，并加两条守护测试（`client.js`、`cordis.patch.yml` 的名字必须等于 `package.json` name）。
- 旧包 `dsh-offline-market` 的残留暂存记录已清空（`npm stage list` 返回 `[]`）。

安全提醒：调试期间在对话里出现过若干 npm access token（含绕过 2FA 的 write token），trusted publisher 配好后这些都不再需要，应全部 revoke，并确认 `~/.npmrc` 只剩必要项。
