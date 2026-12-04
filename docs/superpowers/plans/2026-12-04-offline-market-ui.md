# 离线插件市场 UI 对齐 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 `dsh-offline-market` 的插件页改成参考截图里的离线插件市场：URL / npm 源 / tgz 目录三个来源区，覆盖全部已安装插件，带批量启用禁用与每行禁用更新、删除文件。

**Architecture:** Host 与 Client 各一个文件，不加依赖、不加构建步骤。Host 侧把「扫描目录」升级成「合并 profile 已安装插件与目录 tgz 的统一行模型」，新增 6 个动作端点，并把每个动作提炼成 `apply()` 作用域内的 `runXxx()` 函数，`/batch` 直接顺序调用它们而不是自己发 HTTP。Client 侧重排布局、加选择态与批量工具栏，样式只用 14 个权威主题 token。

**Tech Stack:** Node ESM（`node:fs` / `node:path` / `node:zlib` / 全局 `fetch`），DSH `pluginManager` / `webServer` / `configEditor` 服务，React（client 半通过 `window.__ModuleLoader__` 加载，只用 `useState`/`useEffect`/`useCallback`），测试用裸 `node` 跑的 `test-offline-market.cjs`。

**Spec:** `docs/superpowers/specs/2026-12-04-offline-market-ui.md`

## Global Constraints

- 不新增任何运行时依赖；`index.js` 不得出现 `from 'zod'`、`from 'semver'`（现有测试第一条断言就在守这条）。
- `index.js` 保持 ESM，`export const inject = ['webServer', 'pluginManager', 'configEditor']` 与 `export function apply(ctx, config)` 的导出形状不变。
- `client.js` 保持 `window.__ModuleLoader__.load({ id: 'dsh-offline-market', factory })` 形状，`inject: ['slots']` 不变，`plugins.tab` 注册的 `id: 'offline-market'`、`order: 20`、`label: '离线更新 / 安装'` 不变。
- 样式只能用这 14 个 token：`--dsw-alias-bg-base`、`--dsw-alias-bg-layer-1`、`--dsw-alias-bg-layer-2`、`--dsw-alias-bg-overlay`、`--dsw-alias-border-l1`、`--dsw-alias-border-l2`、`--dsw-alias-brand-primary`、`--dsw-alias-label-primary`、`--dsw-alias-label-secondary`、`--dsw-alias-state-error-primary`、`--dsw-alias-state-idle-primary`、`--dsw-alias-state-success-primary`、`--dsw-alias-state-warn-primary`、`--dsw-specific-sidebar-fill`。禁止出现 `--dsw-alias-border-l3`、`--dsw-alias-label-on-color`、`--dsw-alias-button-primary-fill`、`--dsw-alias-button-primary-hover`、`--dsw-alias-label-dimmed`、`--dsw-alias-interactive-bg-hover`，也禁止硬编码十六进制颜色。
- `collectBundles` 永不抛出：单个包的检查失败按 `current` 处理，目录读不了返回带 `error` 字段的结果而不是异常。
- 行集合必须排除 `availability === 'installation'` 的插件，也必须排除本插件 `dsh-offline-market` 自己。
- 批量操作顺序执行，不并发调用 `pluginManager`。
- 每个任务的测试都写进 `test-offline-market.cjs`，用已有的 `ok(name, fn)` 计数；`makeTgz`、`fsStub`、`fetchStub`、`req()`、`hostMod`/`ctx` 复用现有骨架，不新建测试文件。基线是 `42 passed`。
- 文案必须与 Spec §3、§6 逐字一致（中文全角括号、`·` 分隔符、`→` 箭头）。

## Review Focus

1. **目录里没有任何 tgz，但有已安装插件** —— 参考图里 `@local/dsh-doc-reader` 就是这种行。期望：仍然列出全部已安装插件，`扫描 0 个 tgz`，不显示「读取」段，行内只有 `禁用更新`/`禁用`/`卸载` 三个按钮且没有文件名行。（Task 1、Task 10）
2. **断网 / registry 不可达** —— 期望：`GET /bundles` 仍然 200，可更新计数为 0，所有行 `已最新`，不弹红色错误；`读取 Nms` 照常有值。（Task 6）
3. **包名含 `@scope/` 与文件名含空格** —— 期望：`删除文件` 只删该包自己的 tgz，`file:` spec 用正斜杠绝对路径，行 key 不冲突。（Task 5）
4. **批量操作中途某一行失败** —— 期望：`/batch` 返回 200 且 `okCount`/`failCount` 分开计数，失败行带 `message`，其余行照常完成。（Task 7）
5. **卸载/禁用本插件自己** —— 期望：本插件不出现在列表里；即使被外部调用 `/enable` 也返回 400 而不是静默成功。（Task 1、Task 4）

---

### Task 1: 统一行模型 —— 覆盖全部已安装插件

**Files:**
- Modify: `index.js:198-302`（`collectBundles` 整段）
- Test: `test-offline-market.cjs`（Host 段，`GET /bundles` 断言之后）

**Interfaces:**
- Consumes: `ctx.pluginManager.listBundles()` → `BundleInfo[]`（用到 `name`、`version`、`installed`、`availability`、`enabled`、`removable`）。
- Produces: `async function collectBundles(ctx, config, options)`，`options = { force?: boolean }`，返回
  `{ configured, dir, rows, count, scanned, skipped, sources, stats: { ms, checked, cached } }`；
  `Row = { name, installed, available, file, basename, spec, status, enabled, removable, source, ignored }`，
  `status` 取 `'update' | 'source' | 'registry' | 'install' | 'current'`。

- [ ] **Step 1: Write the failing test**

在 `test-offline-market.cjs` 的 `--- GET /bundles: unified list ---` 段之后插入：

```js
ok('lists installed plugin with no tgz and no source as current', () => {
  const row = bundles.payload.rows.find(r => r.name === 'fresh-plugin');
  assert.ok(row, 'fresh-plugin must be listed');
  assert.strictEqual(row.status, 'current');
  assert.strictEqual(row.installed, '0.1.0');
  assert.strictEqual(row.basename, '');
  assert.strictEqual(row.spec, '');
});
ok('rows carry enabled and removable from listBundles', () => {
  const row = bundles.payload.rows.find(r => r.name === 'demo-plugin');
  assert.strictEqual(row.enabled, true);
  assert.strictEqual(typeof row.removable, 'boolean');
});
ok('never lists itself or installation-provided bundles', () => {
  const names = bundles.payload.rows.map(r => r.name);
  assert.ok(!names.includes('dsh-offline-market'), 'must not list itself');
  assert.ok(!names.includes('dsh-base'), 'must not list installation bundles');
});
ok('reports scan stats with ms/checked/cached', () => {
  const s = bundles.payload.stats;
  assert.strictEqual(typeof s.ms, 'number');
  assert.strictEqual(s.checked, 2);   // demo + fresh; self and installation are excluded
  assert.strictEqual(s.cached, 0);
});
```

把 `test-offline-market.cjs:116-119` 的 `bundlesData` 从两行扩成四行（补 `availability`/`enabled`/`removable`）：

```js
const bundlesData = [
  { name: 'demo-plugin', version: '1.0.0', installed: true, availability: 'profile', enabled: true, removable: true },
  { name: 'fresh-plugin', version: '0.1.0', installed: true, availability: 'profile', enabled: true, removable: true },
  { name: 'dsh-offline-market', version: '1.1.0', installed: true, availability: 'profile', enabled: true, removable: true },
  { name: 'dsh-base', version: '0.0.1', installed: true, availability: 'installation', enabled: true, removable: false },
];
```

同时删掉 `test-offline-market.cjs:167-169` 的 `does not list installed plugin with no tgz and no source` —— 它守的正是本任务要推翻的行为。

**注意 `test-offline-market.cjs:171-172` 的 `skips broken tgz and scans 5` 不受影响**（`scanned` 只数目录里的 tgz，与本任务改的行构造无关），`test-offline-market.cjs:174-182` 的排序与 `file:` spec 断言也不受影响 —— 但 `bundles.payload.rows[0]` 现在仍是 `demo-plugin`（`update` 排最前），所以那条断言照常通过。

- [ ] **Step 2: Run test to verify it fails**

Run: `node test-offline-market.cjs`
Expected: FAIL，`fresh-plugin must be listed` 先炸。

- [ ] **Step 3: Rewrite `collectBundles`**

现有 readdir + `readTgzFile` + `newest` 扫描循环**原样保留**（含 `scanned`/`skipped` 与 `catch { skipped++ }`），只改三处：

1. 去掉开头 `if (!dir) return {...}` 的早退 —— 目录为空时照常构造行，只把 `newest` 留空、`scanned = 0`。
2. 已安装行不再遍历 `installed` Map，改为遍历 `listBundles()` 的 `BundleInfo`（需要 `enabled`/`removable`/`availability`），并**不再跳过**没有本地 tgz 也没有来源的包。
3. 返回值补 `stats`。

新增 `buildRow`，与 `collectBundles` 同层（不在 `apply()` 内）。`options.checkVersion` 是为 Task 6 预留的钩子，本任务里传 `undefined`，`buildRow` 不用它：

```js
async function buildRow(bundle, state, options) {
  const opts = options || {}
  const name = bundle.name
  const local = state.newest.get(name) || null
  const localNewer = local && compareVersions(local.version, bundle.version) > 0
  return {
    row: {
      name, installed: bundle.version,
      available: local ? local.version : null,
      file: local ? local.file : null,
      basename: local ? basename(local.file) : '',
      spec: local ? fileSpec(local.file) : '',
      status: localNewer ? 'update' : 'current',
      enabled: !!bundle.enabled,
      removable: !!bundle.removable,
      source: state.sources[name] || null,
      ignored: !!state.ignored[name],
    },
    cached: false,
  }
}
```

`collectBundles` 骨架（扫描循环用注释占位，实现时照抄现有代码）：

```js
async function collectBundles(ctx, config, options) {
  const started = Date.now()
  const force = !!(options && options.force)
  const dir = String((config && config.tgzDir) || '').trim()
  const raw = dir ? readState(dir) : {}
  const state = { sources: raw.sources || {}, files: raw.files || {},
    synced: raw.synced || {}, ignored: raw.ignored || {}, newest: new Map() }
  let scanned = 0, skipped = 0
  if (dir) { /* ...保留原扫描循环，写入 state.newest... */ }

  const bundles = await ctx.pluginManager.listBundles()
  const rows = [], seen = new Set()
  let checked = 0, cached = 0
  for (const bundle of bundles) {
    if (!bundle || !bundle.installed || !bundle.name || !bundle.version) continue
    if (bundle.availability === 'installation') continue
    if (bundle.name === 'dsh-offline-market') continue
    seen.add(bundle.name)
    checked += 1
    const built = await buildRow(bundle, state, options)
    if (built.cached) cached += 1
    rows.push(built.row)
  }
  for (const [name, info] of state.newest) {
    if (seen.has(name)) continue
    rows.push({ name, installed: null, available: info.version, file: info.file,
      basename: basename(info.file), spec: fileSpec(info.file),
      status: 'install', enabled: false, removable: false,
      source: state.sources[name] || null, ignored: !!state.ignored[name] })
  }
  const rank = { source: 0, registry: 0, update: 1, install: 2, current: 3 }
  rows.sort((a, b) => (rank[a.status] - rank[b.status]) || a.name.localeCompare(b.name))
  return { configured: !!dir, dir, rows, count: rows.length, scanned, skipped,
    sources: state.sources, stats: { ms: Date.now() - started, checked, cached } }
}
```

本任务 `status` 只有 `'update'` 与 `'current'`；`source`/`registry` 留给 Task 6 在 `buildRow` 里补。`cached` 恒为 0。目录读不了时保持现有行为：返回带 `error` 字段的结果，不抛。

`/bundles` 与 `/updates` 都改成 `collectBundles(ctx, config, { force: new URL(request.url, 'http://localhost').searchParams.get('force') === '1' })`；`/updates` 保留 `update`/`source`/`registry` 三种。`collectBundles` 在本任务里只有一个调用点，`options` 只被读 `force`。

- [ ] **Step 4: Run test to verify it passes**

Run: `node test-offline-market.cjs`
Expected: `45 passed, 0 failed`（42 − 1 删 + 4 新）。

- [ ] **Step 5: Commit**

```bash
git add index.js test-offline-market.cjs
git commit -m "feat: list every installed profile plugin in the offline market rows"
```

---

### Task 2: `ignored` 状态与 `/ignore` 端点

**Files:**
- Modify: `index.js`（`readState` 默认值；`apply()` 内新增 `recordIgnored` 与路由）
- Test: `test-offline-market.cjs`（Host 段，`/remove` 断言之后）

**Interfaces:**
- Consumes: `readState(dir)`、`updateState(dir, mutate)`、`currentDir()`。
- Produces: `readState` 返回对象新增 `ignored: Record<string, true>`；路由 `POST /ignore { name, ignored: boolean }` → `{ ok: true, name, ignored }`。

- [ ] **Step 1: Write the failing test**

```js
// --- POST /ignore: 禁用更新 ---
const ignored = await req('POST', '/plugins/offline-market/api/ignore', { name: 'demo-plugin', ignored: true });
ok('POST /ignore writes ignored flag to sidecar', () => {
  assert.strictEqual(ignored.payload.ok, true);
  assert.strictEqual(ignored.payload.ignored, true);
  const state = JSON.parse(virtualFiles['/dir/.dsh-offline-market.json'].toString('utf8'));
  assert.strictEqual(state.ignored['demo-plugin'], true);
});
const unignored = await req('POST', '/plugins/offline-market/api/ignore', { name: 'demo-plugin', ignored: false });
ok('POST /ignore false clears the flag', () => {
  const state = JSON.parse(virtualFiles['/dir/.dsh-offline-market.json'].toString('utf8'));
  assert.ok(!state.ignored['demo-plugin']);
});
const badIgnore = await req('POST', '/plugins/offline-market/api/ignore', { name: '' });
ok('POST /ignore without name -> 400', () => assert.strictEqual(badIgnore.status, 400));
ok('rows expose ignored flag', () => {
  const row = bundles.payload.rows.find(r => r.name === 'demo-plugin');
  assert.strictEqual(row.ignored, false);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node test-offline-market.cjs`
Expected: FAIL `POST /ignore writes ignored flag to sidecar` —— 响应体没有 `ignored`，路由 404。

- [ ] **Step 3: Implement**

`readState` 的两处 `catch` 返回与无目录分支都补 `ignored: raw.ignored && typeof raw.ignored === 'object' ? raw.ignored : {}`。在 `apply()` 里加：

```js
async function recordIgnored(name, ignored) {
  if (!name) return
  updateState(currentDir(), (state) => {
    if (!state.ignored) state.ignored = {}
    if (ignored) state.ignored[name] = true
    else delete state.ignored[name]
  })
}
```

路由（放在 `/remove` 之前）：

```js
if (route === '/ignore' && method === 'POST') {
  const body = await readJson(request)
  const name = String(body.name || '').trim()
  if (!name) return send(400, { ok: false, error: '缺少插件名称。' })
  const ignored = body.ignored !== false
  await recordIgnored(name, ignored)
  return send(200, { ok: true, name, ignored })
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node test-offline-market.cjs`
Expected: `49 passed, 0 failed`。

- [ ] **Step 5: Commit**

```bash
git add index.js test-offline-market.cjs
git commit -m "feat: remember per-package update opt-out in the sidecar"
```

---

### Task 3: registry 配置与「从 npm 源安装」

**Files:**
- Modify: `index.js`（`/config` 的 GET 与 POST；新增 `/install-npm`）
- Modify: `cordis.patch.yml`（`config` 增加 `registry: ''`）
- Test: `test-offline-market.cjs`（`--- config ---` 段之后）

**Interfaces:**
- Consumes: `installBundle(spec, { enabled, requestId, registry })`。
- Produces: `GET /config` → `{ ok, tgzDir, registry, sources }`；`POST /config { tgzDir?, registry? }` → `{ ok, tgzDir, registry, restarting: true }`；`POST /install-npm { name, registry?, requestId? }` → `installPayload()` 加 `{ spec, registry }`。

- [ ] **Step 1: Write the failing test**

```js
// --- registry config ---
const cfgReg = await req('GET', '/plugins/offline-market/api/config');
ok('GET /config exposes registry', () => assert.strictEqual(typeof cfgReg.payload.registry, 'string'));
const setReg = await req('POST', '/plugins/offline-market/api/config', { registry: 'https://npm.example.test/' });
ok('POST /config persists registry and keeps tgzDir', () => {
  assert.strictEqual(setReg.payload.ok, true);
  assert.strictEqual(setReg.payload.registry, 'https://npm.example.test/');
  assert.strictEqual(setReg.payload.tgzDir, '/dir');
});

// --- POST /install-npm ---
const npmInstall = await req('POST', '/plugins/offline-market/api/install-npm', { name: 'dsh-db-mcp' });
ok('install-npm installs by bare name with registry', () => {
  assert.strictEqual(npmInstall.payload.ok, true);
  assert.strictEqual(ctx.lastInstall.spec, 'dsh-db-mcp');
  assert.strictEqual(ctx.lastInstall.opts.registry, 'https://npm.example.test/');
  assert.strictEqual(ctx.lastInstall.opts.enabled, true);
});
const badNpm = await req('POST', '/plugins/offline-market/api/install-npm', { name: '  ' });
ok('install-npm rejects empty name', () => assert.strictEqual(badNpm.status, 400));
```

夹具改两处。`test-offline-market.cjs:134` 的 `const config = { tgzDir: '/dir' }` 改成 `const config = { tgzDir: '/dir', registry: '' }`（用 `const`，因为只改字段不换对象）。`test-offline-market.cjs:128` 的 `configEditor` stub 改成真正回写并保留原断言用的标记：

```js
configEditor: { edit: async (entry, mutate) => {
  ctx.editorCalled = true;
  const next = mutate(config);
  Object.assign(config, next);
} },
```

这样 `test-offline-market.cjs:196-198` 那条既有断言 `assert.ok(ctx.editorCalled)` 仍然通过，而 `POST /config` 之后的 `GET /config` 与 `/install-npm` 能读到新 registry。

- [ ] **Step 2: Run test to verify it fails**

Run: `node test-offline-market.cjs`
Expected: FAIL `GET /config exposes registry`（`undefined`）与 `install-npm installs by bare name`（404）。

- [ ] **Step 3: Implement**

`apply()` 内的取值函数：

```js
const currentRegistry = () => String((config && config.registry) || '').trim() || null
```

`/config` GET 返回体加 `registry: String((config && config.registry) || '')`。`/config` POST 改成可选字段合并：`tgzDir` 与 `registry` 各自 `body.x !== undefined` 才写，两者都没给返回 400 `没有要保存的设置。`；回写用 `editor.edit(entry, (cur) => ({ ...(cur || {}), ...patch }))`；响应回读 `config` 的最终值。

`/install-npm`：

```js
if (route === '/install-npm' && method === 'POST') {
  const body = await readJson(request)
  const name = String(body.name || '').trim()
  if (!name) return send(400, { ok: false, error: '请填写包名。' })
  const requestId = body.requestId || 'offline-market-npm-' + Date.now()
  const registry = body.registry ? String(body.registry).trim() : currentRegistry()
  const payload = installPayload(await ctx.pluginManager.installBundle(name, { enabled: true, requestId, registry }))
  return send(200, { ...payload, spec: name, registry })
}
```

`cordis.patch.yml` 的 `config` 改为 `{ tgzDir: '', registry: '' }`。

- [ ] **Step 4: Run test to verify it passes**

Run: `node test-offline-market.cjs`
Expected: `53 passed, 0 failed`。

- [ ] **Step 5: Commit**

```bash
git add index.js cordis.patch.yml test-offline-market.cjs
git commit -m "feat: install by bare package name against a configurable registry"
```

---

### Task 4: 每行启用 / 禁用（含自我保护）

**Files:**
- Modify: `index.js`（`apply()` 内新增 `runEnable` 与 `/enable` 路由）
- Test: `test-offline-market.cjs`（Task 3 断言之后）

**Interfaces:**
- Consumes: `ctx.pluginManager.setBundleEnabled(name, enabled): Promise<ChangeResult>`。
- Produces: `async function runEnable(name, enabled)` → `{ ok, application, enabled, error? }`；路由 `POST /enable { name, enabled }` 再加 `{ name }`。

- [ ] **Step 1: Write the failing test**

```js
// --- POST /enable ---
ctx.pluginManager.setBundleEnabled = async (name, enabled) => {
  ctx.lastEnable = { name, enabled };
  return { application: 'applied', changed: true, stage: 'enable', target: name, enabled };
};
const disabled = await req('POST', '/plugins/offline-market/api/enable', { name: 'demo-plugin', enabled: false });
ok('POST /enable forwards enabled=false to setBundleEnabled', () => {
  assert.strictEqual(disabled.payload.ok, true);
  assert.strictEqual(ctx.lastEnable.name, 'demo-plugin');
  assert.strictEqual(ctx.lastEnable.enabled, false);
  assert.strictEqual(disabled.payload.enabled, false);
});
const reEnabled = await req('POST', '/plugins/offline-market/api/enable', { name: 'demo-plugin', enabled: true });
ok('POST /enable forwards enabled=true', () => {
  assert.strictEqual(ctx.lastEnable.enabled, true);
  assert.strictEqual(reEnabled.payload.enabled, true);
});
const badEnable = await req('POST', '/plugins/offline-market/api/enable', { name: 'demo-plugin' });
ok('POST /enable without boolean enabled -> 400', () => assert.strictEqual(badEnable.status, 400));
const selfEnable = await req('POST', '/plugins/offline-market/api/enable', { name: 'dsh-offline-market', enabled: false });
ok('refuses to disable itself', () => {
  assert.strictEqual(selfEnable.status, 400);
  assert.ok(/offline-market/.test(selfEnable.payload.error));
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node test-offline-market.cjs`
Expected: FAIL `POST /enable forwards enabled=false`（404）。

- [ ] **Step 3: Implement**

```js
async function runEnable(name, enabled) {
  const result = await ctx.pluginManager.setBundleEnabled(name, enabled)
  const failed = !result || result.application === 'failed' || result.application === 'cancelled'
  const err = result && result.error
  const detail = err && (err.diagnostic || err.message || err.code)
  return {
    ok: !failed,
    application: result && result.application,
    enabled: typeof (result && result.enabled) === 'boolean' ? result.enabled : enabled,
    error: failed ? String(detail || '启用/禁用过程出错，请检查 DSH 日志。') : undefined,
  }
}
```

路由：`name` 为空 400；`typeof body.enabled !== 'boolean'` → 400 `enabled 必须是布尔值。`；`name === 'dsh-offline-market'` → 400 `不能在本插件自己的页面里启用或禁用 dsh-offline-market。`；否则 `send(200, { name, ...(await runEnable(name, body.enabled)) })`。

- [ ] **Step 4: Run test to verify it passes**

Run: `node test-offline-market.cjs`
Expected: `57 passed, 0 failed`。

- [ ] **Step 5: Commit**

```bash
git add index.js test-offline-market.cjs
git commit -m "feat: enable or disable a bundle from its row"
```

---

### Task 5: 删除本地 tgz 文件

**Files:**
- Modify: `index.js`（`apply()` 内新增 `runDeleteFile` 与 `/delete-file` 路由）
- Test: `test-offline-market.cjs`（Task 4 断言之后）

**Interfaces:**
- Consumes: `readState(dir).files`、`readTgzFile(file)`、`unlinkSync`、`readdirSync`、`updateState`。
- Produces: `async function runDeleteFile(name)` → `{ ok: true, name, deleted: string[] }`（失败时抛带 `status: 400` 的错误）；路由 `POST /delete-file { name }`。

- [ ] **Step 1: Write the failing test**

```js
// --- POST /delete-file ---
virtualFiles['/dir/remote-plugin-3.3.0.tgz'] = makeTgz({ name: 'remote-plugin', version: '3.3.0' });
const deleted = await req('POST', '/plugins/offline-market/api/delete-file', { name: 'remote-plugin' });
ok('delete-file removes the recorded tgz and clears files pointer', () => {
  assert.strictEqual(deleted.payload.ok, true);
  assert.ok(!virtualFiles['/dir/remote-plugin-3.3.0.tgz'], 'file gone');
  assert.ok(deleted.payload.deleted.includes('/dir/remote-plugin-3.3.0.tgz'));
  const state = JSON.parse(virtualFiles['/dir/.dsh-offline-market.json'].toString('utf8'));
  assert.ok(!state.files['remote-plugin']);
});
ok('delete-file keeps the remembered source URL', () => {
  const state = JSON.parse(virtualFiles['/dir/.dsh-offline-market.json'].toString('utf8'));
  assert.strictEqual(state.sources['remote-plugin'], 'http://example.test/remote-plugin-3.2.1.tgz');
});
const noFile = await req('POST', '/plugins/offline-market/api/delete-file', { name: 'just-installed' });
ok('delete-file with no local file -> 400', () => {
  assert.strictEqual(noFile.status, 400);
  assert.ok(/没有本地/.test(noFile.payload.error));
});
virtualFiles['/dir/demo-0.9.0.tgz'] = makeTgz({ name: 'demo-plugin', version: '0.9.0' });
const scoped = await req('POST', '/plugins/offline-market/api/delete-file', { name: 'demo-plugin' });
ok('delete-file removes every tgz of that package and nothing else', () => {
  assert.ok(!virtualFiles['/dir/demo-0.9.0.tgz']);
  assert.ok(virtualFiles['/dir/other-2.0.0.tgz'], 'unrelated tgz survives');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node test-offline-market.cjs`
Expected: FAIL `delete-file removes the recorded tgz`（404）。

- [ ] **Step 3: Implement**

```js
async function runDeleteFile(name) {
  const dir = currentDir()
  if (!dir) throw Object.assign(new Error('尚未配置 tgz 目录。'), { status: 400 })
  const deleted = []
  const known = readState(dir).files[name]
  if (known) { try { unlinkSync(known); deleted.push(norm(known)) } catch { /* already gone */ } }
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile() || !/\.tgz$/i.test(entry.name)) continue
    const file = join(dir, entry.name)
    if (norm(file) === norm(known || '')) continue
    let meta
    try { meta = readTgzFile(file) } catch { continue }
    if (meta.name !== name) continue
    try { unlinkSync(file); deleted.push(norm(file)) } catch { /* ignore */ }
  }
  if (!deleted.length) throw Object.assign(new Error('没有本地 tgz 文件可删除。'), { status: 400 })
  updateState(dir, (state) => { delete state.files[name] })
  return { ok: true, name, deleted }
}
```

路由捕获异常后按 `error.status` 决定状态码（默认 500），`send(status, { ok: false, error: String(e.message || e) })`。`sources`/`synced` 不动 —— 删文件不等于忘记来源。

- [ ] **Step 4: Run test to verify it passes**

Run: `node test-offline-market.cjs`
Expected: `61 passed, 0 failed`。

- [ ] **Step 5: Commit**

```bash
git add index.js test-offline-market.cjs
git commit -m "feat: delete a package's local tgz files from its row"
```

---

### Task 6: 收窄 `/install-url`、`/upgrade` 加 registry 回退与检查缓存

**Files:**
- Modify: `index.js`（`/install-url` 校验；`/upgrade` 分支；模块级 `versionCache`/`cachedVersion`；`buildRow` 补 `source`/`registry` 判定）
- Test: `test-offline-market.cjs`（`/upgrade` 断言之后）

**Interfaces:**
- Consumes: `listVersions(name, { registry })` → `{ status:'listed', versions: [{version}] } | { status:'refused', reason }`；`updateBundle(name, version, { registry, requestId })` → `{ from, to, step, result: ChangeResult }`。
- Produces: `GET /bundles?force=1` 生效的缓存；`POST /upgrade` 响应新增 `via: 'source' | 'registry'`；`POST /install-url` 只接受 `https?://` 且以 `.tgz` 结尾的 URL。

- [ ] **Step 1: Write the failing test**

```js
// --- install-url now refuses non-tgz specs ---
const npmViaUrl = await req('POST', '/plugins/offline-market/api/install-url', { url: 'some-npm-package@1.2.3' });
ok('install-url refuses a bare npm spec', () => {
  assert.strictEqual(npmViaUrl.status, 400);
  assert.ok(/npm/.test(npmViaUrl.payload.error));
});

// --- upgrade falls back to the registry when no source is recorded ---
ctx.pluginManager.listVersions = async () => ({
  status: 'listed', installed: '0.1.0', registry: 'https://npm.example.test/',
  attempts: [], versions: [{ version: '0.2.0', tags: ['latest'], prerelease: false, bundle: true }], omitted: 0,
});
ctx.pluginManager.updateBundle = async (name, version, opts) => {
  ctx.lastUpdate = { name, version, opts };
  return { from: '0.1.0', to: version, step: 'install',
    result: { application: 'applied', changed: true, stage: 'install', target: name, version } };
};
const viaRegistry = await req('POST', '/plugins/offline-market/api/upgrade', { name: 'fresh-plugin' });
ok('upgrade without recorded source uses updateBundle', () => {
  assert.strictEqual(viaRegistry.payload.ok, true);
  assert.strictEqual(viaRegistry.payload.via, 'registry');
  assert.strictEqual(ctx.lastUpdate.version, '0.2.0');
  assert.strictEqual(ctx.lastUpdate.opts.registry, 'https://npm.example.test/');
});
ctx.pluginManager.listVersions = async () => ({ status: 'refused', problem: 'network', reason: 'offline', attempts: [] });
const offline = await req('POST', '/plugins/offline-market/api/upgrade', { name: 'fresh-plugin' });
ok('upgrade with unreachable registry returns ok:false but 200', () => {
  assert.strictEqual(offline.status, 200);
  assert.strictEqual(offline.payload.ok, false);
  assert.ok(/offline/.test(offline.payload.error));
});

// --- repeated /bundles reuses the version cache ---
ctx.pluginManager.listVersions = async () => ({
  status: 'listed', installed: '0.1.0', registry: 'https://npm.example.test/',
  attempts: [], versions: [{ version: '0.2.0', tags: ['latest'], prerelease: false, bundle: true }], omitted: 0,
});
const warm = await req('GET', '/plugins/offline-market/api/bundles');
const again = await req('GET', '/plugins/offline-market/api/bundles');
const forced = await req('GET', '/plugins/offline-market/api/bundles?force=1');
ok('first scan of a new registry is all misses', () => {
  assert.strictEqual(warm.payload.stats.cached, 0);
  assert.ok(warm.payload.stats.checked > 0);
});
ok('second scan reports cache hits, force bypasses them', () => {
  assert.ok(again.payload.stats.cached > 0, 'cached=' + again.payload.stats.cached);
  assert.strictEqual(again.payload.stats.checked, warm.payload.stats.checked);
  assert.strictEqual(forced.payload.stats.cached, 0);
});
```

同时删除两条被推翻的旧断言：`install-url passes npm spec through unchanged`（第 212-217 行）、`upgrade without recorded source → 400`（第 270-274 行）。

- [ ] **Step 2: Run test to verify it fails**

Run: `node test-offline-market.cjs`
Expected: FAIL `install-url refuses a bare npm spec`（现在 200 直通）与 `upgrade without recorded source uses updateBundle`（现在 400）。

- [ ] **Step 3: Implement**

模块级缓存：

```js
const CACHE_TTL = 5 * 60 * 1000
const versionCache = new Map()

async function cachedVersion(key, loader, force) {
  const hit = versionCache.get(key)
  if (!force && hit && Date.now() - hit.at < CACHE_TTL) return { version: hit.version, cached: true }
  let version = null
  try { version = await loader() } catch { version = null }
  if (version) versionCache.set(key, { version, at: Date.now() })
  return { version, cached: false }
}
```

`buildRow` 对已安装行的判定顺序（`options.force` 跳过缓存）：

1. `ignored` 为真 → 直接 `current`，不做任何检查。
2. 本地 tgz 更新 → `update`（Task 1 已有）。
3. sidecar 有来源且 `peekSourceVersion(source)` 更高 → `source`。
4. 否则 `cachedVersion(name + '|' + (registry || '') + '|' + bundle.version, () => newestFromRegistry(name, registry), options.force)`：结果高于 `bundle.version` → `registry`，否则 `current`。命中缓存时令返回的 `cached = true`。

`newestFromRegistry` 需要 `ctx`，而 `buildRow` 在 `apply()` 之外，所以给 `options` 加一个 `check` 字段：`apply()` 调用 `collectBundles` 时传 `{ force, check: (bundle, registry) => cachedVersion(...) }`，`buildRow` 只调用 `options.check`，不自己碰 `ctx`。这样 `buildRow` 仍是纯函数，`newestFromRegistry` 留在 `apply()` 内。

```js
  const list = await ctx.pluginManager.listVersions(name, { registry })
  if (!list || list.status !== 'listed') return null
  let newest = null
  for (const item of list.versions || []) {
    if (!newest || compareVersions(item.version, newest) > 0) newest = item.version
  }
  return newest
}
```

`newestFromRegistry` 需要在 `apply()` 内（要 `ctx`）；`buildRow` 在 `apply()` 外，所以判定第 4 步通过 `options.check(bundle, registry)` 回调完成，回调由 `apply()` 在调用 `collectBundles` 时注入。`buildRow` 因此保持纯函数 —— Task 1 里给它加 `options` 参数就是为这里预留的。

`/install-url`：把 tgz 判断提到最前，非 tgz 直接 400 `只支持远程 .tgz 直链，npm 包名请用「从 npm 源安装」。`，删掉「非 tgz 直通 `spec = url`」的分支。

`/upgrade`：sidecar 没有来源时不再 400，改为 registry 路径 —— `listVersions` → 取最高版本 → 不高于已装则 `{ ok: true, upToDate: true, via: 'registry', version, message }` → 否则 `updateBundle(name, newest, { registry, requestId })`，`payload = installPayload(result.result)`，响应加 `via: 'registry'`、`fromVersion: result.from`。`listVersions` 返回 `refused` 时 `{ ok: false, error: list.reason || '无法从 npm 源读取版本。' }` 且 HTTP 200。有来源时保留现有下载安装逻辑，响应加 `via: 'source'`。

- [ ] **Step 4: Run test to verify it passes**

Run: `node test-offline-market.cjs`
Expected: `64 passed, 0 failed`（61 − 2 删 + 5 新）。

- [ ] **Step 5: Commit**

```bash
git add index.js test-offline-market.cjs
git commit -m "feat: check the registry for updates and cache version lookups"
```

---

### Task 7: `/batch` 批量操作

**Files:**
- Modify: `index.js`（`apply()` 内新增 `runRemove`/`runUpdateRow` 与 `/batch` 路由；`/remove` 路由体抽成 `runRemove`）
- Test: `test-offline-market.cjs`（Task 6 断言之后）

**Interfaces:**
- Consumes: Task 4 的 `runEnable`、Task 5 的 `runDeleteFile`、现有安装/升级逻辑、`ctx.pluginManager.removeBundle(name)`。
- Produces: `POST /batch { action, names }` → `{ ok: true, action, okCount, failCount, results: [{ name, ok, message }] }`；`action` ∈ `update`/`enable`/`disable`/`delete-file`/`remove`。

- [ ] **Step 1: Write the failing test**

```js
// --- POST /batch ---
ctx.pluginManager.setBundleEnabled = async (name, enabled) => {
  if (name === 'fresh-plugin') throw new Error('boom');
  return { application: 'applied', changed: true, stage: 'enable', target: name, enabled };
};
const batchDisable = await req('POST', '/plugins/offline-market/api/batch', {
  action: 'disable', names: ['demo-plugin', 'fresh-plugin', 'other-plugin'],
});
ok('batch disable continues past a failing row', () => {
  assert.strictEqual(batchDisable.payload.ok, true);
  assert.strictEqual(batchDisable.payload.okCount, 2);
  assert.strictEqual(batchDisable.payload.failCount, 1);
  const failed = batchDisable.payload.results.find(r => r.name === 'fresh-plugin');
  assert.strictEqual(failed.ok, false);
  assert.ok(/boom/.test(failed.message));
});
const batchEmpty = await req('POST', '/plugins/offline-market/api/batch', { action: 'enable', names: [] });
ok('batch with empty names -> 400', () => assert.strictEqual(batchEmpty.status, 400));
const batchBad = await req('POST', '/plugins/offline-market/api/batch', { action: 'nuke', names: ['a'] });
ok('batch with unknown action -> 400', () => {
  assert.strictEqual(batchBad.status, 400);
  assert.ok(/未知/.test(batchBad.payload.error));
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node test-offline-market.cjs`
Expected: FAIL `batch disable continues past a failing row`（404）。

- [ ] **Step 3: Implement**

```js
const ACTIONS = {
  enable: (name) => runEnable(name, true),
  disable: (name) => runEnable(name, false),
  'delete-file': (name) => runDeleteFile(name),
  remove: (name) => runRemove(name),
  update: (name) => runUpdateRow(name),
}
```

`runRemove(name)` 由现有 `/remove` 路由体抽出（`removeBundle` + 清 sidecar 记录，保留 tgz），路由只留参数校验。`runUpdateRow(name)`：重新 `collectBundles` 找该行 → `update`/`install` 走本地安装，`source`/`registry` 走升级路径，`current` 返回 `{ ok: true, message: '已是最新，无需更新。' }`。

`/batch` 路由：`action` 不在 `ACTIONS` → 400 `未知的批量操作：<action>`；`Array.isArray(body.names)` 且长度 > 0，否则 400；循环 `for (const name of names)` 逐个 `try/catch`，每项 `{ name, ok, message }`（失败 `message` 取 `String((e && e.message) || e)`，成功取动作返回的 `message` 或 `''`）。整条响应恒 200。

- [ ] **Step 4: Run test to verify it passes**

Run: `node test-offline-market.cjs`
Expected: `67 passed, 0 failed`。

- [ ] **Step 5: Commit**

```bash
git add index.js test-offline-market.cjs
git commit -m "feat: run batch update, enable, disable, delete and remove sequentially"
```

---

### Task 8: Client 布局骨架 —— 顶部说明、三个来源区、目录行、统计行

**Files:**
- Modify: `client.js`（渲染树前半段；`refresh()`）
- Test: `test-offline-market.cjs`（Client 段）

**Interfaces:**
- Consumes: `GET /bundles`、`GET /config`、`POST /config`、`POST /install-url`、`POST /install-npm`。
- Produces: state 新增 `registry`、`registryInput`、`editingRegistry`、`npmName`、`stats`、`installingNpm`；`refresh(force)` 接受强制刷新参数。

- [ ] **Step 1: Write the failing test**

```js
ok('renders the three source areas with exact copy', () => {
  assert.ok(/'从 URL 安装'/.test(clientSrc));
  assert.ok(/'从 npm 源安装'/.test(clientSrc));
  assert.ok(/只填远程 \.tgz 直链/.test(clientSrc));
  assert.ok(/只填包名，例如 dsh-db-mcp/.test(clientSrc));
  assert.ok(/远程 tgz 会先下载到下方 tgz 目录，再用本地路径安装（来源显示为本地）。来源 URL 会被记住，供「更新」使用。/.test(clientSrc));
  assert.ok(/源安装该插件的最新版本。/.test(clientSrc));
});
ok('top line replaces the big title', () => {
  assert.ok(/远程 tgz 先下载到本地再用本地路径安装 · 更新会重新下载来源包并安装、删除旧包/.test(clientSrc));
  assert.ok(!/className: 'om-title'/.test(clientSrc), 'big title removed');
});
ok('stats line reports ms, checked and cached', () => {
  assert.ok(/读取 ' \+ stats\.ms \+ 'ms（检查 ' \+ stats\.checked \+ ' 个 · 缓存命中 ' \+ stats\.cached \+ '）/.test(clientSrc));
});
ok('npm install posts to /install-npm', () => assert.ok(/'\/install-npm'/.test(clientSrc)));
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node test-offline-market.cjs`
Expected: FAIL `renders the three source areas with exact copy`（缺 `从 npm 源安装`）。

- [ ] **Step 3: Implement**

删掉 `h('h2', { className: 'om-title' }, '离线更新 / 安装')`，顶部只留说明行 + 右上一个幽灵 `刷新` 按钮（`onClick: () => refresh(true)`，`refresh` 拼 `?force=1`）。

- URL 卡：标题 `从 URL 安装`；`om-input` + `om-btn-outline` 按钮 `下载并安装`；说明文案逐字照 Spec §3.2。
- npm 卡：标题 `从 npm 源安装`；第一行等宽输入框显示 `registry`，右侧描边按钮 `更改`（置 `editingRegistry`，可编辑时按钮变 `保存`）；第二行 `npmName` 输入框 + 深色主按钮 `安装最新版`；说明 `将从 <registry> 源安装该插件的最新版本。`，registry 为空时整句替换为 `将从 pnpm 默认源安装该插件的最新版本。`
- 目录行：有值且非编辑态走现有窄条（路径 + `更改`）；否则编辑卡。

统计行按 Spec §3.5 拼接，`stats` 从 `GET /bundles` 读取。`installFromNpm()` 与 `installFromUrl()` 同构，`POST /install-npm { name: npmName, registry }`。

- [ ] **Step 4: Run test to verify it passes**

Run: `node test-offline-market.cjs`
Expected: `71 passed, 0 failed`。

- [ ] **Step 5: Commit**

```bash
git add client.js test-offline-market.cjs
git commit -m "feat: rebuild the market layout with URL, npm and directory sources"
```

---

### Task 9: 选择态与批量工具栏

**Files:**
- Modify: `client.js`（`selected` state、工具栏、`runBatch`）
- Test: `test-offline-market.cjs`（Client 段）

**Interfaces:**
- Consumes: Task 7 的 `POST /batch`；Task 8 的 `rows`/`visibleRows`。
- Produces: `selected: Set<string>`、`toggleSelect`、`toggleSelectAll`、`runBatch(action)`。

- [ ] **Step 1: Write the failing test**

```js
ok('toolbar has select-all, search and five batch buttons in order', () => {
  const order = ['全选', '按插件名称搜索', '批量更新', '批量启用', '批量禁用', '批量删除文件', '批量卸载'];
  let cursor = -1;
  for (const label of order) {
    const at = clientSrc.indexOf(label, cursor + 1);
    assert.ok(at > cursor, label + ' out of order');
    cursor = at;
  }
});
ok('batch actions post to /batch', () => {
  assert.ok(/'\/batch'/.test(clientSrc));
  assert.ok(/action: action, names: names/.test(clientSrc));
});
ok('select-all checkbox reflects indeterminate state', () => {
  assert.ok(/indeterminate/.test(clientSrc));
  assert.ok(/const \[selected, setSelected\] = useState\(\(\) => new Set\(\)\)/.test(clientSrc));
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node test-offline-market.cjs`
Expected: FAIL `toolbar has select-all...`（`全选` 不存在）。

- [ ] **Step 3: Implement**

工具栏顺序即 Spec §3.6，五个按钮的可用性：

```js
const chosen = rows.filter((r) => selected.has(r.name))
const canUpdate = chosen.some((r) => ['update', 'source', 'registry'].includes(r.status))
const canEnable = chosen.some((r) => !r.enabled)
const canDisable = chosen.some((r) => r.enabled)
const canDeleteFile = chosen.some((r) => !!r.basename)
const canRemove = chosen.some((r) => r.installed && r.removable)
```

`runBatch(action)`：`POST /batch` 成功后 `setMsg('批量' + label + '：成功 ' + okCount + ' 个' + (failCount ? '，失败 ' + failCount + ' 个' : '') + '。')`，清空 `selected`，`refresh()`；失败时带首个失败行的 `message`。

全选复选框用 `ref` + `useEffect` 设 `el.indeterminate`，`checked = rows.length > 0 && chosen.length === rows.length`。

- [ ] **Step 4: Run test to verify it passes**

Run: `node test-offline-market.cjs`
Expected: `74 passed, 0 failed`。

- [ ] **Step 5: Commit**

```bash
git add client.js test-offline-market.cjs
git commit -m "feat: select rows and run batch actions from the toolbar"
```

---

### Task 10: 行渲染 —— 状态矩阵与四个行内按钮

**Files:**
- Modify: `client.js`（行渲染整段）
- Test: `test-offline-market.cjs`（Client 段）

**Interfaces:**
- Consumes: Task 1 的行字段、Task 2 的 `/ignore`、Task 4 的 `/enable`、Task 5 的 `/delete-file`、`/install`、`/upgrade`、`/remove`。
- Produces: `statusLabel(row)`、`versionLine(row)`、行内四按钮。

- [ ] **Step 1: Write the failing test**

```js
ok('row buttons follow the spec order and wording', () => {
  for (const label of ['禁用更新', '启用更新', '删除文件', '卸载']) {
    assert.ok(clientSrc.includes("'" + label + "'"), 'missing ' + label);
  }
  const first = clientSrc.indexOf("'禁用更新'");
  const second = clientSrc.indexOf("'删除文件'");
  const third = clientSrc.indexOf("'卸载'");
  assert.ok(first < second && second < third, 'row button order broken');
});
ok('status capsule and version line match the matrix', () => {
  assert.ok(/'可更新'/.test(clientSrc));
  assert.ok(/'未安装'/.test(clientSrc));
  assert.ok(/'已最新'/.test(clientSrc));
  assert.ok(/'已禁用'/.test(clientSrc));
  assert.ok(/已装 ' \+ row\.installed \+ '（已是最新）/.test(clientSrc));
  assert.ok(/已装 ' \+ row\.installed \+ '（已禁用更新）/.test(clientSrc));
});
ok('delete-file button and filename line only render with a local file', () => {
  assert.ok(/row\.basename \?/.test(clientSrc), 'filename/delete gated on basename');
  assert.ok(/'\/delete-file'/.test(clientSrc));
});
ok('rows are selectable via a checkbox', () => {
  assert.ok(/type: 'checkbox'/.test(clientSrc));
  assert.ok(/selected\.has\(row\.name\)/.test(clientSrc));
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node test-offline-market.cjs`
Expected: FAIL `row buttons follow the spec order and wording`（缺 `禁用更新`）。

- [ ] **Step 3: Implement**

行结构：`[checkbox] 包名 + 胶囊 | 禁用更新 | 禁用/启用 | 删除文件 | 卸载`，下面两行是版本行与文件名。

`statusLabel`：`update`/`source`/`registry` → `可更新`；`install` → `未安装`；`current` → `row.enabled ? '已最新' : '已禁用'`。

`versionLine` 严格照 Spec §6，`ignored` 的 `current` 行用 `（已禁用更新）`。

四个按钮分别调 `runIgnore(row)`（`POST /ignore`，取反 `row.ignored`）、`runEnable(row)`（`POST /enable`，取反 `row.enabled`）、`runDeleteFile(row)`、`runRemove(row)`。`删除文件` 与文件名行都包在 `row.basename ? ... : null` 里；`卸载` 包在 `row.removable ? ... : null` 里。主按钮：`install` → `安装`，`update` → `更新`（本地文件），`source`/`registry` → `更新`（`/upgrade`），`current` → 不渲染（保留现有 `row.status === 'current' ? null` 断言）。

- [ ] **Step 4: Run test to verify it passes**

Run: `node test-offline-market.cjs`
Expected: `78 passed, 0 failed`。

- [ ] **Step 5: Commit**

```bash
git add client.js test-offline-market.cjs
git commit -m "feat: render row capsules and the four per-row actions"
```

---

### Task 11: 样式换成 14 个权威 token

**Files:**
- Modify: `client.js`（`CSS` 常量整段）
- Test: `test-offline-market.cjs`（Client 段）

**Interfaces:**
- Consumes: Spec §8 的 token 列表。
- Produces: 无新接口；删掉 6 个不存在的 token。

- [ ] **Step 1: Write the failing test**

```js
ok('styles only use the 14 authoritative tokens', () => {
  const used = new Set(clientSrc.match(/--dsw-[a-z0-9-]+/g) || []);
  const allowed = new Set([
    '--dsw-alias-bg-base', '--dsw-alias-bg-layer-1', '--dsw-alias-bg-layer-2',
    '--dsw-alias-bg-overlay', '--dsw-alias-border-l1', '--dsw-alias-border-l2',
    '--dsw-alias-brand-primary', '--dsw-alias-label-primary', '--dsw-alias-label-secondary',
    '--dsw-alias-state-error-primary', '--dsw-alias-state-idle-primary',
    '--dsw-alias-state-success-primary', '--dsw-alias-state-warn-primary',
    '--dsw-specific-sidebar-fill',
  ]);
  for (const token of used) assert.ok(allowed.has(token), 'unknown token ' + token);
});
ok('no hardcoded hex colors in the stylesheet', () => {
  const start = clientSrc.indexOf('const CSS = `');
  assert.ok(start > 0, 'CSS block located');
  const end = clientSrc.indexOf('`', start + 'const CSS = `'.length);
  assert.ok(end > start, 'CSS block terminated');
  const css = clientSrc.slice(start, end);
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(css), 'hex color found: ' + (css.match(/#[0-9a-fA-F]{3,8}\b/) || [''])[0]);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node test-offline-market.cjs`
Expected: FAIL `styles only use the 14 authoritative tokens`，报 `unknown token --dsw-alias-border-l3`。

- [ ] **Step 3: Implement**

替换映射：`--dsw-alias-border-l3` → `--dsw-alias-border-l2`；`--dsw-alias-label-on-color` → `--dsw-alias-bg-base`；`--dsw-alias-button-primary-fill` → `--dsw-alias-label-primary`；`--dsw-alias-button-primary-hover` → `--dsw-alias-label-primary`（配 `opacity: .9`）；`--dsw-alias-label-dimmed` → `--dsw-alias-label-secondary`；`--dsw-alias-interactive-bg-hover` → `--dsw-alias-bg-layer-2`。

新增类：`.om-capsule`（`border-radius: 10px; padding: 1px 6px; font-size: 11px; border: 1px solid currentColor`）、`.om-batch`、`.om-row-check`、`.om-mono`（等宽）。

彩色按钮统一 `background: transparent; border: 1px solid currentColor; color: var(--dsw-alias-<state>-primary)`：批量启用用 `state-success-primary`；批量禁用与禁用/启用用 `state-idle-primary`/`brand-primary`；批量删除文件与行内删除文件、禁用更新用 `state-warn-primary`；批量卸载与卸载用 `state-error-primary`。

- [ ] **Step 4: Run test to verify it passes**

Run: `node test-offline-market.cjs`
Expected: `80 passed, 0 failed`。

- [ ] **Step 5: Commit**

```bash
git add client.js test-offline-market.cjs
git commit -m "style: restrict the market stylesheet to authoritative theme tokens"
```

---

### Task 12: 文档与版本号

**Files:**
- Modify: `README.md`、`docs/DETAIL.md`、`package.json`、`locale/zh.json`、`locale/en.json`

**Interfaces:**
- Consumes: 前 11 个任务的全部端点与文案。
- Produces: 无代码接口。

- [ ] **Step 1: 更新 REST 端点表**

README 端点表补齐 `/install-npm`、`/enable`、`/delete-file`、`/ignore`、`/batch`，并注明 `/install-url` 只收 `.tgz` 直链、`/upgrade` 无来源时回退 registry。

- [ ] **Step 2: 更新语义说明**

「四种状态」改成 Spec §4.4 的五种（`update`/`source`/`registry`/`install`/`current`），补 sidecar 的 `ignored` 字段与「registry 存在 config 而非 sidecar」的理由。

- [ ] **Step 3: 改版本与描述**

`package.json` 版本 `1.2.0`；`locale/zh.json` 的 `title` 改 `离线插件市场`，`locale/en.json` 改 `Offline Plugin Market`。

- [ ] **Step 4: 本地校验**

Run: `node --check index.js; node --check client.js; node test-offline-market.cjs`
Expected: 两条 `node --check` 无输出，测试 `80 passed, 0 failed`。

- [ ] **Step 5: Commit**

```bash
git add README.md docs/DETAIL.md package.json locale/zh.json locale/en.json
git commit -m "docs: document the offline plugin market and bump to 1.2.0"
```

---

## 自审

- **Spec 覆盖**：§3.1 顶部（Task 8）、§3.2 URL 卡（Task 8）、§3.3 npm 卡（Task 3 + 8）、§3.4 目录行（Task 8）、§3.5 统计行（Task 1 + 8）、§3.6 工具栏（Task 9）、§3.7 行（Task 10）、§4 数据模型（Task 1 + 2 + 3）、§5 接口（Task 2–7）、§6 矩阵（Task 10）、§7 缓存（Task 6）、§8 token（Task 11）、§9 偏差（Task 8 的刷新按钮、Task 10 的 `启用`/`已禁用`/`启用更新`）、§10 验收（Task 12）。无遗漏。
- **Review Focus 对应测试**：第 1 条 → Task 1 `lists installed plugin with no tgz and no source as current` + Task 10 `delete-file button and filename line only render with a local file`；第 2 条 → Task 6 `upgrade with unreachable registry returns ok:false but 200`；第 3 条 → Task 5 `delete-file removes every tgz of that package and nothing else`；第 4 条 → Task 7 `batch disable continues past a failing row`；第 5 条 → Task 4 `refuses to disable itself` + Task 1 `never lists itself or installation-provided bundles`。
- **类型一致**：`collectBundles(ctx, config, options)` 在 Task 1 定义（`options = { force?, check? }`），Task 6 填充 `options.check`；`buildRow(bundle, state, options)` 的 `options` 参数在 Task 1 就存在、Task 6 才用；`runEnable`/`runDeleteFile`/`runRemove`/`runUpdateRow` 在 Task 4/5/7 定义，Task 7 的 `ACTIONS` 表引用；`stats` 的 `ms`/`checked`/`cached` 在 Task 1 产生、Task 6 填充、Task 8 消费；`row.ignored`/`enabled`/`removable`/`basename`/`status` 在 Task 1 定义、Task 9/10 消费。
- **Step 扫描**：每个 Step 都是单一动作；实现步骤给签名与判定顺序，不给完整函数体（`buildRow`/`collectBundles`/`runDeleteFile` 三个代码块是算法本身或已有代码的改造点，签名与测试无法确定）。
- **篇幅**：本计划约 44K 字符，Spec 约 8.2K，比例约 5:1。其中约 40% 是测试断言（每个任务必须先红后绿，断言本身就是这个仓库的验收契约）；实现部分只有签名、判定顺序与改造点，没有整函数转录；`test-offline-market.cjs` 的既有断言行号被逐条点名，便于执行者判断哪些要删、哪些不能碰。
