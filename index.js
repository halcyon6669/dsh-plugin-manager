/** Host half of @halcyon6669/dsh-plugin-manager — the unified plugin manager.
 *
 * The user-configured tgz directory serves two purposes:
 *   1. Remote tgz URLs are downloaded into it and installed from the LOCAL `file:`
 *      path, so the profile records a local source, never a remote URL.
 *   2. The same directory is scanned for local tgz files to install directly.
 *
 * For plugins installed from a remote URL, that URL is remembered in a small
 * sidecar manifest in the directory. "从源更新" re-downloads from that URL,
 * installs the new version, and deletes the superseded local tgz on success.
 * The sidecar avoids configEditor edits (which restart the plugin on every write).
 */
import { mkdirSync, writeFileSync, readFileSync, readdirSync, unlinkSync } from 'node:fs'
import { basename, join } from 'node:path'
import { gunzipSync } from 'node:zlib'

export const inject = ['webServer', 'pluginManager', 'configEditor']

const API_PREFIX = '/plugins/offline-market/api'
const STATE_FILE = '.dsh-offline-market.json'
// The bundle may be installed under either name: `@halcyon6669/dsh-plugin-manager`
// is the new npm name, `dsh-offline-market` is the legacy name an upgraded user
// may still have. Never let the manager disable or remove itself under either.
const SELF_NAMES = new Set(['@halcyon6669/dsh-plugin-manager', 'dsh-offline-market'])

// ---------- version check cache (process-local, 5-minute TTL) ----------

const CACHE_TTL = 5 * 60 * 1000
// A real registry lookup can take 10+ s under load (version list + per-version
// manifest checks). The cap is only a safety net for a truly hung lookup; it
// must stay well above a legit slow lookup or real updates get dropped.
const CHECK_TIMEOUT = 60 * 1000
// A dist-tags lookup answers in ~100 ms, so a cold scan of 15 plugins is a few
// hundred milliseconds of network work. Keep the fan-out wide enough to finish
// in one wave instead of queuing rows behind each other.
const CHECK_CONCURRENCY = 12
// dist-tags lookups are cheap; these are the registries used when the user has
// not configured one (pnpm's own default plus its China mirror).
const DEFAULT_REGISTRY = 'https://registry.npmjs.org/'
const MIRROR_REGISTRY = 'https://registry.npmmirror.com/'
// One dist-tags request must never outlive the whole scan budget.
const DIST_TAGS_TIMEOUT = 8 * 1000
const versionCache = new Map()

/** Await a promise but give up after ms, clearing the timer on either path. */
function withTimeout(promise, ms) {
  let timer
  const guard = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('version check timed out')), ms)
  })
  return Promise.race([promise, guard]).finally(() => clearTimeout(timer))
}

async function cachedVersion(key, loader, force, timeout = CHECK_TIMEOUT) {
  const hit = versionCache.get(key)
  if (!force && hit && Date.now() - hit.at < CACHE_TTL) return { version: hit.version, cached: true }
  let version = null
  try { version = await withTimeout(Promise.resolve().then(loader), timeout) } catch { version = null }
  if (version) versionCache.set(key, { version, at: Date.now() })
  return { version, cached: false }
}

/** Run async workers with a bounded fan-out; failures become null results. */
async function mapLimited(items, limit, worker) {
  const results = new Array(items.length)
  let next = 0
  async function run() {
    while (next < items.length) {
      const i = next++
      try { results[i] = await worker(items[i], i) } catch { results[i] = null }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run))
  return results
}

/** Peek at a source tgz URL's current version without writing anything to disk. */
async function peekSourceVersion(url) {
  if (!url || !/^https?:\/\//i.test(url)) return null
  try {
    const res = await fetch(url)
    if (!res || res.ok === false) return null
    const buffer = Buffer.from(await res.arrayBuffer())
    const meta = readPackageJsonFromTgz(buffer)
    return meta && meta.version ? meta.version : null
  } catch {
    return null
  }
}

// ---------- sidecar state (source URL / local file per installed package) ----------

function statePath(dir) {
  return join(dir, STATE_FILE)
}

function readState(dir) {
  if (!dir) return { sources: {}, files: {}, synced: {}, ignored: {} }
  try {
    const raw = JSON.parse(readFileSync(statePath(dir), 'utf8'))
    return {
      sources: raw.sources && typeof raw.sources === 'object' ? raw.sources : {},
      files: raw.files && typeof raw.files === 'object' ? raw.files : {},
      // version last downloaded from (and installed alongside) a remembered source
      synced: raw.synced && typeof raw.synced === 'object' ? raw.synced : {},
      ignored: raw.ignored && typeof raw.ignored === 'object' ? raw.ignored : {},
    }
  } catch {
    return { sources: {}, files: {}, synced: {}, ignored: {} }
  }
}

function writeState(dir, state) {
  if (!dir) return
  try {
    mkdirSync(dir, { recursive: true })
    writeFileSync(statePath(dir), JSON.stringify(state, null, 2))
  } catch { /* state is best-effort; never break an install */ }
}

function updateState(dir, mutate) {
  const state = readState(dir)
  mutate(state)
  writeState(dir, state)
  return state
}

// ---------- minimal tar reader ----------

function parseOctal(field) {
  let out = 0
  for (const byte of field) {
    if (byte >= 48 && byte <= 55) out = out * 8 + (byte - 48)
    else break
  }
  return out
}

/** Read name/version from `package/package.json` inside a tgz buffer. */
function readPackageJsonFromTgz(buffer) {
  try {
    const tar = gunzipSync(buffer)
    let offset = 0
    while (offset + 512 <= tar.length) {
      const header = tar.subarray(offset, offset + 512)
      if (header.every((byte) => byte === 0)) break
      let name = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '')
      const prefix = header.subarray(345, 500).toString('utf8').replace(/\0.*$/, '')
      if (prefix) name = prefix + '/' + name
      const size = parseOctal(header.subarray(124, 136))
      const type = String.fromCharCode(header[156] || 48)
      const data = tar.subarray(offset + 512, offset + 512 + size)
      if (name === 'package/package.json' && type !== '5') {
        const pkg = JSON.parse(data.toString('utf8'))
        return { name: pkg.name, version: pkg.version }
      }
      offset += 512 + Math.ceil(size / 512) * 512
    }
  } catch {
    /* not a readable tgz */
  }
  return null
}

function readTgzFile(file) {
  const meta = readPackageJsonFromTgz(readFileSync(file))
  if (!meta || !meta.name || !meta.version) throw new Error('package.json not found in ' + basename(file))
  return meta
}

// ---------- version comparison (dependency-free) ----------

function parseVersion(value) {
  const raw = String(value || '').trim().replace(/^v/i, '')
  const cut = raw.search(/[-+]/)
  const core = cut === -1 ? raw : raw.slice(0, cut)
  const pre = cut === -1 ? '' : raw.slice(cut + 1).split('+')[0]
  const nums = core.split('.').map((part) => parseInt(part, 10) || 0)
  return { nums, pre }
}

/** > 0 when a is newer than b. */
function compareVersions(a, b) {
  const A = parseVersion(a)
  const B = parseVersion(b)
  const length = Math.max(A.nums.length, B.nums.length)
  for (let i = 0; i < length; i++) {
    const delta = (A.nums[i] || 0) - (B.nums[i] || 0)
    if (delta) return delta
  }
  if (!A.pre && !B.pre) return 0
  if (!A.pre) return 1
  if (!B.pre) return -1
  return A.pre.localeCompare(B.pre, undefined, { numeric: true })
}

const norm = (p) => String(p || '').replace(/\\/g, '/')
const fileSpec = (file) => 'file:' + norm(file)

// ---------- download (the only network path) ----------

function safeName(name) {
  return String(name || 'plugin').replace(/^@/, '').replace(/[\\/:*?"<>|]/g, '-')
}

async function downloadTgz(url, dir) {
  const res = await fetch(url)
  if (!res || res.ok === false) throw new Error('HTTP ' + (res && res.status))
  const buffer = Buffer.from(await res.arrayBuffer())
  const meta = readPackageJsonFromTgz(buffer)
  let filename
  if (meta && meta.name && meta.version) {
    // One file per version: never overwrite the same path with different bytes.
    filename = safeName(meta.name) + '-' + meta.version + '.tgz'
  } else {
    let base = ''
    try { base = decodeURIComponent(new URL(url).pathname.split('/').pop() || '') } catch { /* keep empty */ }
    filename = /\.tgz$/i.test(base) ? base : 'plugin-' + Date.now() + '.tgz'
  }
  mkdirSync(dir, { recursive: true })
  const dest = join(dir, filename)
  writeFileSync(dest, buffer)
  return { path: dest, filename, name: meta ? meta.name : null, version: meta ? meta.version : null }
}

// ---------- helpers ----------

async function readJson(request) {
  const chunks = []
  for await (const chunk of request) chunks.push(chunk)
  const text = Buffer.concat(chunks).toString('utf8')
  return text ? JSON.parse(text) : {}
}

/** Turn a ManagementError into the sentence shown in the row's message.
 *
 * `incompatible-version` carries no `diagnostic` — only the code plus an
 * `incompatible[]` list — so the bare code is all a naive fallback can show.
 * Spell it out instead: which requirement the new version puts on the runtime
 * we are running, and the two ways out of it.
 */
function describeFailure(err) {
  if (!err) return ''
  const code = err.code || ''
  if (code === 'incompatible-version') {
    const issues = Array.isArray(err.incompatible) ? err.incompatible : []
    const detail = issues.map((issue) => {
      const reqs = Object.entries(issue.requirements || {})
        .map(([key, range]) => key + ' ' + range).join('、')
      const runtime = issue.runtimeVersion ? '当前 DSH ' + issue.runtimeVersion : '当前 DSH'
      return issue.name + (issue.version ? '@' + issue.version : '') +
        ' 要求 ' + reqs + '，' + runtime + ' 不满足。'
    }).join(' ')
    return detail
      ? '新版本与本机 DSH 不兼容：' + detail +
        '请升级 DSH 后再更新，或用「禁用更新」跳过这个版本。'
      : '新版本与本机 DSH 不兼容，请升级 DSH 后再更新，或用「禁用更新」跳过这个版本。'
  }
  const detail = err.diagnostic || err.message || code
  return detail ? String(detail) : ''
}

/** Turn an installBundle ChangeResult into a clean API payload. */
function installPayload(result) {
  const application = result && result.application
  const failed = !result || application === 'failed' || application === 'cancelled'
  const detail = describeFailure(result && result.error)
  return {
    ok: !failed,
    application,
    version: result && result.version,
    changed: result && result.changed,
    warnings: result && result.warnings,
    error: failed ? (detail || '安装过程出错，请检查 DSH 日志。') : undefined,
  }
}

// ---------- scan ----------

/** Build one row from a BundleInfo and the scanned local state.
 *  options.check(bundle, registry) -> { version, cached } is injected by apply();
 *  buildRow stays pure and never touches ctx. */
async function buildRow(bundle, state, options) {
  const name = bundle.name
  const local = state.newest.get(name) || null
  const localNewer = local && compareVersions(local.version, bundle.version) > 0
  const ignored = !!state.ignored[name]
  const source = state.sources[name] || null
  let status = 'current'
  // An ignored bundle reports no available update at all (Spec §4.4/§6: 已禁用更新).
  let available = ignored ? null : (local ? local.version : null)
  let cached = false

  // An ignored bundle skips every update check, including local/source/registry.
  if (!ignored) {
    if (localNewer) {
      status = 'update'
    } else {
      if (source) {
        const seen = await peekSourceVersion(source)
        if (seen && compareVersions(seen, bundle.version) > 0) {
          status = 'source'
          available = seen
        }
      }
      if (status === 'current' && options && typeof options.check === 'function') {
        const result = await options.check(bundle, options.registry || null)
        cached = !!(result && result.cached)
        if (result && result.version && compareVersions(result.version, bundle.version) > 0) {
          status = 'registry'
          available = result.version
        }
      }
    }
  }

  return {
    row: {
      name, installed: bundle.version,
      available,
      file: local ? local.file : null,
      basename: local ? basename(local.file) : '',
      spec: local ? fileSpec(local.file) : '',
      status,
      enabled: !!bundle.enabled,
      removable: !!bundle.removable,
      source,
      ignored,
    },
    cached,
  }
}

async function collectBundles(ctx, config, options) {
  const started = Date.now()
  const dir = String((config && config.tgzDir) || '').trim()
  const raw = dir ? readState(dir) : {}
  const state = { sources: raw.sources || {}, files: raw.files || {},
    synced: raw.synced || {}, ignored: raw.ignored || {}, newest: new Map() }
  let scanned = 0
  let skipped = 0
  if (dir) {
    let entries = []
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch (error) {
      return {
        configured: true, dir, rows: [], count: 0, scanned: 0, skipped: 0, sources: state.sources,
        stats: { ms: Date.now() - started, checked: 0, cached: 0 },
        error: String((error && error.message) || error),
      }
    }
    for (const entry of entries) {
      if (!entry.isFile() || !/\.tgz$/i.test(entry.name)) continue
      scanned++
      const file = join(dir, entry.name)
      try {
        const meta = readTgzFile(file)
        const previous = state.newest.get(meta.name)
        if (!previous || compareVersions(meta.version, previous.version) > 0) {
          state.newest.set(meta.name, { name: meta.name, version: meta.version, file })
        }
      } catch {
        skipped++
      }
    }
  }

  const bundles = await ctx.pluginManager.listBundles()
  const candidates = []
  for (const bundle of bundles || []) {
    if (!bundle || !bundle.installed || !bundle.name || !bundle.version) continue
    if (bundle.availability === 'installation') continue
    if (SELF_NAMES.has(bundle.name)) continue
    candidates.push(bundle)
  }
  // Update checks hit the registry; run them with a bounded fan-out so a cold
  // scan does not wait for every plugin's network lookup one after another.
  const built = await mapLimited(candidates, CHECK_CONCURRENCY, (bundle) => buildRow(bundle, state, options))
  const rows = [], seen = new Set()
  let checked = 0, cached = 0
  for (let i = 0; i < candidates.length; i++) {
    const bundle = candidates[i]
    seen.add(bundle.name)
    checked += 1
    const result = built[i]
    if (result) {
      if (result.cached) cached += 1
      rows.push(result.row)
    } else {
      // collectBundles never throws: one bad row falls back to a minimal current row.
      rows.push({
        name: bundle.name, installed: bundle.version, available: null,
        file: null, basename: '', spec: '', status: 'current',
        enabled: !!bundle.enabled, removable: !!bundle.removable,
        source: state.sources[bundle.name] || null, ignored: !!state.ignored[bundle.name],
      })
    }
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

// ---------- host service ----------

export function apply(ctx, config) {
  const currentDir = () => String((config && config.tgzDir) || '').trim()
  const currentRegistry = () => String((config && config.registry) || '').trim() || null

  /** Read one host's `/-/package/<name>/dist-tags` document.
   *
   * The plugin manager's listVersions spawns `pnpm view`, which downloads the
   * whole packument and then fetches a manifest per version: 16-80 s per
   * package in practice. dist-tags is a tiny JSON document that answers in
   * 80-600 ms, and it is enough to answer "is there a newer version".
   */
  async function distTagsOf(host, name) {
    const base = String(host).endsWith('/') ? host : host + '/'
    let res
    try {
      res = await fetch(base + '-/package/' + name + '/dist-tags', {
        signal: AbortSignal.timeout(DIST_TAGS_TIMEOUT),
      })
    } catch {
      return null
    }
    // `missing` is a real answer ("this host has no such package"), which is not
    // the same as `null` ("the request did not get through"). Only the latter is
    // worth retrying elsewhere.
    if (!res || res.ok === false) return { missing: true }
    try {
      const tags = await res.json()
      return tags && typeof tags === 'object' ? { tags } : { missing: true }
    } catch {
      return { missing: true }
    }
  }

  /** Highest version advertised by a registry's dist-tags, or null.
   *
   * Stable releases win: a `next`/`alpha`/`beta` tag is often a prerelease built
   * against a newer runtime than the one running here, and offering it turns a
   * routine update into an `incompatible-version` refusal. The prerelease is
   * only offered when the package publishes nothing but prereleases.
   */
  function newestTag(tags) {
    let stable = null
    let newest = null
    for (const version of Object.values(tags)) {
      if (typeof version !== 'string') continue
      if (!newest || compareVersions(version, newest) > 0) newest = version
      if (version.includes('-')) continue
      if (!stable || compareVersions(version, stable) > 0) stable = version
    }
    return stable || newest
  }

  /** Query the configured registry, or try the two public ones when unset. */
  async function newestFromDistTags(name, registry) {
    if (registry) {
      const found = await distTagsOf(registry, name)
      return found && found.tags ? newestTag(found.tags) : null
    }
    // Mirror first: it answers in ~100 ms here while upstream takes seconds or
    // fails outright. A host that answers for the package settles the question.
    // Only a host that never answered sends the lookup on to the next one, so a
    // workspace link the mirror has never heard of does not cost an upstream
    // round trip on every scan.
    for (const host of [MIRROR_REGISTRY, DEFAULT_REGISTRY]) {
      const found = await distTagsOf(host, name)
      if (found && found.tags) return newestTag(found.tags)
      if (found && found.missing) return null
    }
    return null
  }

  /** Highest published version name for a bundle against a registry, or null.
   *
   * Deliberately does NOT fall back to listVersions: that path is the one that
   * costs tens of seconds, and no registry that serves packages at all omits
   * `/-/package/<name>/dist-tags`. A miss only means "no update shown".
   */
  async function newestFromRegistry(name, registry) {
    return newestFromDistTags(name, registry)
  }

  function scanOptions(force, timeout) {
    const limit = timeout || (Number(config && config.checkTimeoutMs) || CHECK_TIMEOUT)
    return {
      force,
      registry: currentRegistry(),
      check: (bundle, registry) => cachedVersion(
        bundle.name + '|' + (registry || '') + '|' + bundle.version,
        () => newestFromRegistry(bundle.name, registry),
        force,
        limit
      ),
    }
  }

  async function recordSource(name, url) {
    if (!name) return
    updateState(currentDir(), (state) => { state.sources[name] = url })
  }

  async function recordFile(name, file) {
    if (!name || !file) return
    updateState(currentDir(), (state) => { state.files[name] = norm(file) })
  }

  async function recordSynced(name, version) {
    if (!name || !version) return
    updateState(currentDir(), (state) => { state.synced[name] = version })
  }

  async function recordIgnored(name, ignored) {
    if (!name) return
    updateState(currentDir(), (state) => {
      if (!state.ignored) state.ignored = {}
      if (ignored) state.ignored[name] = true
      else delete state.ignored[name]
    })
  }

  // Enable/disable one installed bundle from its row. Shared with /batch (Task 7).
  async function runEnable(name, enabled) {
    const result = await ctx.pluginManager.setBundleEnabled(name, enabled)
    const failed = !result || result.application === 'failed' || result.application === 'cancelled'
    const detail = describeFailure(result && result.error)
    return {
      ok: !failed,
      application: result && result.application,
      enabled: typeof (result && result.enabled) === 'boolean' ? result.enabled : enabled,
      error: failed ? String(detail || '启用/禁用过程出错，请检查 DSH 日志。') : undefined,
    }
  }

  // Delete every local tgz of one package. Shared with /batch (Task 7).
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

  // Uninstall one installed bundle. Clears its sidecar records but keeps the
  // local tgz so the package can be reinstalled from the list afterwards.
  // Shared with /batch (Task 7).
  async function runRemove(name) {
    const payload = installPayload(await ctx.pluginManager.removeBundle(name))
    if (payload.ok) {
      updateState(currentDir(), (state) => {
        if (state.sources) delete state.sources[name]
        if (state.files) delete state.files[name]
        if (state.synced) delete state.synced[name]
      })
    }
    return { ...payload, name }
  }

  // Re-evaluate one row and apply the right update path. Shared with /batch.
  async function runUpdateRow(name) {
    const scanned = await collectBundles(ctx, config, scanOptions(false))
    const row = (scanned.rows || []).find((r) => r.name === name)
    if (!row) throw new Error('找不到插件：' + name)
    if (row.status === 'current') return { ok: true, name, message: '已是最新，无需更新。' }

    if (row.status === 'update' || row.status === 'install') {
      if (!row.file) throw new Error('没有可用的本地 tgz 文件。')
      const payload = installPayload(await ctx.pluginManager.installBundle(fileSpec(row.file), { enabled: true }))
      if (payload.ok) await recordFile(name, row.file)
      return { ...payload, name, via: 'local', file: row.file, message: payload.ok ? '已从本地 tgz 安装。' : payload.error }
    }

    // source / registry rows mirror the /upgrade route's decision tree. These
    // are the only branches that have no direct equivalent outside that route.
    const dir = currentDir()
    const source = dir ? readState(dir).sources[name] : null
    if (!source) {
      const registry = currentRegistry()
      let list
      try { list = await ctx.pluginManager.listVersions(name, { registry }) }
      catch (error) { return { ok: false, name, error: String((error && error.message) || error) } }
      if (!list || list.status !== 'listed') {
        return { ok: false, name, error: (list && list.reason) || '无法从 npm 源读取版本。' }
      }
      let newest = null
      for (const item of list.versions || []) {
        if (!newest || compareVersions(item.version, newest) > 0) newest = item.version
      }
      if (!newest || (row.installed && compareVersions(newest, row.installed) <= 0)) {
        return { ok: true, name, upToDate: true, via: 'registry',
          message: '来自 npm 源的版本不高于已安装的 ' + row.installed + '，无需更新。' }
      }
      const requestId = 'offline-market-upgrade-' + Date.now()
      const result = await ctx.pluginManager.updateBundle(name, newest, { registry, requestId })
      const payload = installPayload(result && result.result)
      return { ...payload, name, via: 'registry', fromVersion: (result && result.from) || row.installed,
        message: payload.ok ? '已从 npm 源更新。' : payload.error }
    }

    if (!dir) throw Object.assign(new Error('尚未配置 tgz 目录，无法下载新版本。'), { status: 400 })
    let downloaded
    try { downloaded = await downloadTgz(source, dir) }
    catch (error) { return { ok: false, name, error: '下载失败：' + String((error && error.message) || error) } }
    if (!downloaded.name || !downloaded.version) {
      return { ok: false, name, error: '下载到的文件里找不到 package.json，无法确认版本。' }
    }
    if (row.installed && compareVersions(downloaded.version, row.installed) <= 0) {
      await recordSynced(name, row.installed)
      return { ok: true, name, upToDate: true, via: 'source',
        message: '来源提供 ' + downloaded.version + '，不高于已安装的 ' + row.installed + '，无需更新。' }
    }
    const requestId = 'offline-market-upgrade-' + Date.now()
    const payload = installPayload(await ctx.pluginManager.installBundle(
      fileSpec(downloaded.path), { enabled: true, requestId }
    ))
    const deleted = []
    if (payload.ok) {
      const state = readState(dir)
      const old = state.files[name]
      if (old && norm(old) !== norm(downloaded.path)) {
        try { unlinkSync(old); deleted.push(norm(old)) } catch { /* already gone */ }
      }
      try {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
          if (!entry.isFile() || !/\.tgz$/i.test(entry.name)) continue
          const file = join(dir, entry.name)
          if (norm(file) === norm(downloaded.path)) continue
          let meta
          try { meta = readTgzFile(file) } catch { continue }
          if (meta.name === name && compareVersions(meta.version, downloaded.version) < 0) {
            try { unlinkSync(file); deleted.push(norm(file)) } catch { /* ignore */ }
          }
        }
      } catch { /* ignore */ }
      await recordFile(name, downloaded.path)
      await recordSynced(name, downloaded.version)
    }
    return { ...payload, name, via: 'source', downloaded, deleted, fromVersion: row.installed,
      message: payload.ok ? '已更新。' : payload.error }
  }

  // Shared action table for /batch. Defined after runUpdateRow.
  const ACTIONS = {
    update: (name) => runUpdateRow(name),
    enable: (name) => runEnable(name, true),
    disable: (name) => runEnable(name, false),
    'delete-file': (name) => runDeleteFile(name),
    remove: (name) => runRemove(name),
  }

  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: API_PREFIX,
    handler: async (request, response) => {
      const send = (status, body) => {
        response.writeHead(status, {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'no-store',
        })
        response.end(JSON.stringify(body))
      }
      const method = (request.method || 'GET').toUpperCase()
      const route = new URL(request.url || '/', 'http://localhost').pathname
        .replace(/^\/plugins\/offline-market\/api/, '') || '/'

      try {
        if (route === '/bundles' && method === 'GET') {
          const force = new URL(request.url, 'http://localhost').searchParams.get('force') === '1'
          return send(200, { ok: true, ...(await collectBundles(ctx, config, scanOptions(force))) })
        }
        if (route === '/updates' && method === 'GET') {
          const force = new URL(request.url, 'http://localhost').searchParams.get('force') === '1'
          const scanned = await collectBundles(ctx, config, scanOptions(force))
          const rows = (scanned.rows || []).filter((row) =>
            ['update', 'source', 'registry'].includes(row.status))
          return send(200, {
            ok: true, configured: scanned.configured, dir: scanned.dir, rows, count: rows.length,
            scanned: scanned.scanned, skipped: scanned.skipped, error: scanned.error,
          })
        }
        if (route === '/config' && method === 'GET') {
          const dir = currentDir()
          return send(200, {
            ok: true, tgzDir: dir,
            registry: String((config && config.registry) || ''),
            sources: readState(dir).sources,
          })
        }
        if (route === '/config' && method === 'POST') {
          const body = await readJson(request)
          const patch = {}
          if (body.tgzDir !== undefined) patch.tgzDir = String(body.tgzDir || '').trim()
          if (body.registry !== undefined) patch.registry = String(body.registry || '').trim()
          if (!Object.keys(patch).length) return send(400, { ok: false, error: '没有要保存的设置。' })
          const editor = ctx.get('configEditor')
          const entry = ctx.fiber && ctx.fiber.entry
          if (!editor || !entry) throw new Error('configEditor is not available')
          await editor.edit(entry, (current) => ({ ...(current || {}), ...patch }))
          return send(200, {
            ok: true,
            tgzDir: currentDir(),
            registry: String((config && config.registry) || ''),
            restarting: true,
          })
        }

        // Install from a local tgz file ("安装"/"更新" rows).
        if (route === '/install' && method === 'POST') {
          const body = await readJson(request)
          const file = String(body.file || '')
          if (!file || !/\.tgz$/i.test(file)) {
            return send(400, { ok: false, error: '需要一个本地 .tgz 文件。' })
          }
          const spec = fileSpec(file)
          const payload = installPayload(await ctx.pluginManager.installBundle(spec, { enabled: true }))
          if (payload.ok) {
            let name = body.name
            if (!name) { try { name = readTgzFile(file).name } catch { /* ignore */ } }
            await recordFile(name, file)
          }
          return send(200, { ...payload, spec, file })
        }

        // Install from a remote .tgz URL only: download into the tgz dir, then
        // install from the local file: path. npm names go to /install-npm instead.
        if (route === '/install-url' && method === 'POST') {
          const body = await readJson(request)
          const url = String(body.url || '').trim()
          if (!url) return send(400, { ok: false, error: '请先填写远程 .tgz 直链。' })
          if (!/^https?:\/\//i.test(url) || !/\.tgz(?:[?#].*)?$/i.test(url)) {
            return send(400, {
              ok: false,
              error: '只支持远程 .tgz 直链，npm 包名请用「从 npm 源安装」。',
            })
          }
          const dir = currentDir()
          if (!dir) {
            return send(400, {
              ok: false,
              error: '尚未配置 tgz 目录。请先在上方（或 设置 → 通用 →「插件 tgz 目录」）填写一个本地目录，再安装远程 tgz。',
            })
          }
          let downloaded
          try {
            downloaded = await downloadTgz(url, dir)
          } catch (error) {
            return send(500, { ok: false, error: '下载失败：' + String((error && error.message) || error) })
          }
          const spec = fileSpec(downloaded.path)
          const requestId = typeof body.requestId === 'string' && body.requestId
            ? body.requestId
            : 'offline-market-' + Date.now()
          const payload = installPayload(await ctx.pluginManager.installBundle(spec, { enabled: true, requestId }))
          if (payload.ok && downloaded.name) {
            await recordSource(downloaded.name, url)
            await recordFile(downloaded.name, downloaded.path)
            await recordSynced(downloaded.name, downloaded.version || payload.version)
          }
          return send(200, { ...payload, spec, downloaded })
        }

        // Install an npm package by bare name against the configured registry.
        if (route === '/install-npm' && method === 'POST') {
          const body = await readJson(request)
          const name = String(body.name || '').trim()
          if (!name) return send(400, { ok: false, error: '请填写包名。' })
          const requestId = body.requestId || 'offline-market-npm-' + Date.now()
          const registry = body.registry ? String(body.registry).trim() : currentRegistry()
          const payload = installPayload(await ctx.pluginManager.installBundle(name, { enabled: true, requestId, registry }))
          return send(200, { ...payload, spec: name, registry })
        }

        // Update a package: re-download from its remembered source URL when one is
        // recorded, otherwise fall back to the configured npm registry.
        if (route === '/upgrade' && method === 'POST') {
          const body = await readJson(request)
          const name = String(body.name || '').trim()
          if (!name) return send(400, { ok: false, error: '缺少插件名称。' })
          const dir = currentDir()
          const source = dir ? readState(dir).sources[name] : null

          // --- registry fallback: no remembered source URL ---
          if (!source) {
            const registry = body.registry ? String(body.registry).trim() : currentRegistry()
            let list
            try {
              list = await ctx.pluginManager.listVersions(name, { registry })
            } catch (error) {
              // Upstream diagnostics can contain registry URLs or auth hints — log only to DSH logs.
              console.error('[offline-market] listVersions failed:', error)
              return send(200, { ok: false, error: '无法从 npm 源读取版本，请检查 registry 设置或稍后重试。' })
            }
            if (!list || list.status !== 'listed') {
              return send(200, { ok: false, error: (list && list.reason) || '无法从 npm 源读取版本。' })
            }
            let newest = null
            for (const item of list.versions || []) {
              if (!newest || compareVersions(item.version, newest) > 0) newest = item.version
            }
            // Current installed version, to decide "already up to date".
            let currentVersion = null
            try {
              const bundles = await ctx.pluginManager.listBundles()
              const found = bundles.find((b) => b.name === name && b.installed)
              currentVersion = found && found.version ? found.version : null
            } catch { /* ignore */ }
            if (!newest || (currentVersion && compareVersions(newest, currentVersion) <= 0)) {
              return send(200, {
                ok: true, upToDate: true, via: 'registry',
                version: newest || currentVersion,
                message: '来自 npm 源的版本不高于已安装的 ' + currentVersion + '，无需更新。',
              })
            }
            const requestId = typeof body.requestId === 'string' && body.requestId
              ? body.requestId
              : 'offline-market-upgrade-' + Date.now()
            const result = await ctx.pluginManager.updateBundle(name, newest, { registry, requestId })
            const payload = installPayload(result && result.result)
            return send(200, { ...payload, via: 'registry', fromVersion: (result && result.from) || currentVersion })
          }

          // --- source path: re-download the remembered URL ---
          if (!dir) return send(400, { ok: false, error: '尚未配置 tgz 目录，无法下载新版本。' })
          let downloaded
          try {
            downloaded = await downloadTgz(source, dir)
          } catch (error) {
            return send(500, { ok: false, error: '下载失败：' + String((error && error.message) || error) })
          }
          if (!downloaded.name || !downloaded.version) {
            return send(500, { ok: false, error: '下载到的文件里找不到 package.json，无法确认版本。' })
          }

          // Avoid pointless reinstalls when the source still serves the same version.
          let currentVersion = null
          try {
            const bundles = await ctx.pluginManager.listBundles()
            const found = bundles.find((b) => b.name === name && b.installed)
            currentVersion = found && found.version ? found.version : null
          } catch { /* ignore */ }
          if (currentVersion && compareVersions(downloaded.version, currentVersion) <= 0) {
            // Not an error: the source simply has nothing newer. Return ok so the
            // client shows a neutral "already up to date" instead of a red failure.
            // Also backfill synced so a legacy source-backed install heals to "已最新".
            await recordSynced(name, currentVersion)
            return send(200, {
              ok: true, upToDate: true, via: 'source',
              version: currentVersion,
              fromVersion: currentVersion,
              downloaded,
              message: '来源提供 ' + downloaded.version + '，不高于已安装的 ' + currentVersion + '，无需更新。',
            })
          }

          const requestId = typeof body.requestId === 'string' && body.requestId
            ? body.requestId
            : 'offline-market-upgrade-' + Date.now()
          const payload = installPayload(await ctx.pluginManager.installBundle(
            fileSpec(downloaded.path), { enabled: true, requestId }
          ))
          const deleted = []
          if (payload.ok) {
            const state = readState(dir)
            const old = state.files[name]
            if (old && norm(old) !== norm(downloaded.path)) {
              try { unlinkSync(old); deleted.push(norm(old)) } catch { /* already gone */ }
            }
            // Delete older tgz files of the same package from the directory.
            try {
              for (const entry of readdirSync(dir, { withFileTypes: true })) {
                if (!entry.isFile() || !/\.tgz$/i.test(entry.name)) continue
                const file = join(dir, entry.name)
                if (norm(file) === norm(downloaded.path)) continue
                let meta
                try { meta = readTgzFile(file) } catch { continue }
                if (meta.name === name && compareVersions(meta.version, downloaded.version) < 0) {
                  try { unlinkSync(file); deleted.push(norm(file)) } catch { /* ignore */ }
                }
              }
            } catch { /* ignore */ }
            await recordFile(name, downloaded.path)
            await recordSynced(name, downloaded.version)
          }
          return send(200, { ...payload, via: 'source', downloaded, deleted, fromVersion: currentVersion })
        }

        // Per-row enable/disable. Self-protection: never let this plugin turn itself off.
        if (route === '/enable' && method === 'POST') {
          const body = await readJson(request)
          const name = String(body.name || '').trim()
          if (!name) return send(400, { ok: false, error: '缺少插件名称。' })
          if (typeof body.enabled !== 'boolean') {
            return send(400, { ok: false, error: 'enabled 必须是布尔值。' })
          }
          if (SELF_NAMES.has(name)) {
            return send(400, { ok: false, error: '不能在本插件自己的页面里启用或禁用 ' + name + '。' })
          }
          return send(200, { name, ...(await runEnable(name, body.enabled)) })
        }

        // Delete a package's local tgz files and clear its sidecar file pointer.
        // sources/synced are intentionally left intact — deleting a file is not
        // the same as forgetting where it came from.
        if (route === '/delete-file' && method === 'POST') {
          const body = await readJson(request)
          const name = String(body.name || '').trim()
          if (!name) return send(400, { ok: false, error: '缺少插件名称。' })
          return send(200, await runDeleteFile(name))
        }

        if (route === '/ignore' && method === 'POST') {
          const body = await readJson(request)
          const name = String(body.name || '').trim()
          if (!name) return send(400, { ok: false, error: '缺少插件名称。' })
          const ignored = body.ignored !== false
          await recordIgnored(name, ignored)
          return send(200, { ok: true, name, ignored })
        }

        // Uninstall an installed bundle. Clears its sidecar records but keeps the
        // local tgz so the package can be reinstalled from the list afterwards.
        if (route === '/remove' && method === 'POST') {
          const body = await readJson(request)
          const name = String(body.name || '').trim()
          if (!name) return send(400, { ok: false, error: '缺少插件名称。' })
          return send(200, await runRemove(name))
        }

        // Sequential batch actions. Each row is reported individually; a failed
        // row never stops the remaining ones. Self-protection is replicated here
        // because /batch calls runEnable directly, bypassing the /enable guard.
        if (route === '/batch' && method === 'POST') {
          const body = await readJson(request)
          const action = String(body.action || '')
          if (!Object.prototype.hasOwnProperty.call(ACTIONS, action)) {
            return send(400, { ok: false, error: '未知的批量操作：' + action })
          }
          if (!Array.isArray(body.names) || body.names.length === 0) {
            return send(400, { ok: false, error: 'names 必须是非空数组。' })
          }
          const results = []
          for (const entry of body.names) {
            const name = String(entry || '').trim()
            try {
              if (SELF_NAMES.has(name)) {
                throw new Error('不能在本插件自己的页面里启用或禁用 ' + name + '。')
              }
              const outcome = await ACTIONS[action](name)
              results.push({ name, ok: outcome && outcome.ok !== false,
                message: (outcome && (outcome.message || outcome.error)) || '' })
            } catch (e) {
              results.push({ name, ok: false, message: String((e && e.message) || e) })
            }
          }
          const okCount = results.filter((r) => r.ok).length
          return send(200, {
            ok: true, action, okCount, failCount: results.length - okCount, results,
          })
        }

        return send(404, { ok: false, error: 'unknown path ' + route })
      } catch (error) {
        const status = (error && error.status) || 500
        return send(status, { ok: false, error: String((error && error.message) || error) })
      }
    },
  }))
}
