window.__ModuleLoader__.load({
  id: 'dsh-offline-market',
  factory: function (require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useCallback, useRef } = React

    const TAG_ID = 'dsh-offline-market'
    const API = '/plugins/offline-market/api'

    const CSS = `
.om-wrap{display:flex;flex-direction:column;gap:12px;color:var(--dsw-alias-label-primary);font-size:13px}
.om-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}
.om-title{margin:0;font-size:16px;font-weight:600}
.om-sub{margin:4px 0 0;color:var(--dsw-alias-label-secondary);font-size:12px}
.om-toolbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.om-toolbar-stat{margin:0}
.om-card{display:flex;flex-direction:column;gap:8px;padding:12px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-1)}
.om-card-title{font-weight:600}
.om-dir{flex:none;display:flex;align-items:center;gap:8px;padding:7px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:6px;background:var(--dsw-alias-bg-layer-1)}
.om-rowline{display:flex;gap:8px;align-items:center}
.om-dir-path{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-primary);font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px}
.om-input{flex:1;min-width:0;padding:7px 9px;border:1px solid var(--dsw-alias-border-l2);border-radius:6px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit}
.om-toolbar .om-search{flex:none;width:220px;min-width:120px;padding:6px 9px;font-size:12px}
.om-mono{font-family:ui-monospace,SFMono-Regular,Consolas,monospace}
/* Primary (dark solid) button: inverse of the theme, readable in both modes. */
.om-btn{flex:none;padding:7px 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:6px;background:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-base);cursor:pointer;font:inherit;white-space:nowrap}
.om-btn:hover{opacity:.9}
.om-btn:disabled{opacity:.55;cursor:default}
.om-btn-outline{background:var(--dsw-alias-bg-layer-2);border-color:var(--dsw-alias-border-l2);color:var(--dsw-alias-label-primary)}
.om-btn-outline:hover{opacity:.9}
.om-btn-ghost{background:transparent;border-color:var(--dsw-alias-border-l2);color:var(--dsw-alias-label-primary)}
.om-btn-ghost:hover{opacity:.9}
/* Batch toolbar: the two safe actions are filled, the destructive ones are
   tinted outlines. The base .om-batch rule must not touch background/border,
   because a single-class rule here would override .om-btn; only colour is set. */
.om-batch:hover{opacity:.9}
.om-batch-update{background:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-base);border-color:var(--dsw-alias-label-primary)}
.om-batch-enable{background:var(--dsw-alias-state-success-primary);color:var(--dsw-alias-bg-base);border-color:var(--dsw-alias-state-success-primary)}
.om-batch-disable{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-state-idle-primary);border-color:var(--dsw-alias-state-idle-primary)}
.om-batch-delete-file{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-state-warn-primary);border-color:var(--dsw-alias-state-warn-primary)}
.om-batch-remove{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-state-error-primary);border-color:var(--dsw-alias-state-error-primary)}
.om-actions{display:flex;gap:8px;flex:none;flex-wrap:wrap}
.om-actions .om-btn{background:var(--dsw-alias-bg-layer-2);border-color:currentColor;font-weight:600}
.om-btn-danger{color:var(--dsw-alias-state-warn-primary)}
.om-btn-update{color:var(--dsw-alias-brand-primary)}
.om-btn-ignore{color:var(--dsw-alias-state-warn-primary)}
.om-btn-enable{color:var(--dsw-alias-brand-primary)}
.om-btn-remove{color:var(--dsw-alias-state-error-primary)}
.om-list{display:flex;flex-direction:column;gap:8px}
.om-row{display:flex;align-items:center;gap:12px;padding:10px 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-1)}
.om-row-main{flex:1;min-width:0}
.om-row-check{flex:none;accent-color:var(--dsw-alias-brand-primary);cursor:pointer}
.om-select-all{flex:none;display:flex;align-items:center;gap:6px;color:var(--dsw-alias-label-secondary);font-size:12px;cursor:pointer;white-space:nowrap}
.om-name{font-weight:600;word-break:break-all}
.om-ver{margin-top:3px;color:var(--dsw-alias-label-secondary);font-size:12px}
.om-file{margin-top:2px;color:var(--dsw-alias-label-secondary);font-size:11px;font-family:ui-monospace,SFMono-Regular,Consolas,'Courier New',monospace;word-break:break-all}
.om-capsule{display:inline-block;margin-left:8px;padding:1px 6px;border-radius:10px;font-size:11px;border:1px solid currentColor;color:var(--dsw-alias-label-secondary)}
.om-capsule-update{color:var(--dsw-alias-state-warn-primary)}
.om-capsule-install{color:var(--dsw-alias-state-success-primary)}
/* Tinted variants layered on top of the capsule so each state reads as a chip
   fill rather than bare text. */
.om-tag{background:var(--dsw-alias-bg-layer-2);border-color:currentColor}
.om-tag-update{color:var(--dsw-alias-state-warn-primary)}
.om-tag-source{color:var(--dsw-alias-brand-primary)}
.om-tag-install{color:var(--dsw-alias-state-success-primary)}
.om-empty{padding:22px;text-align:center;color:var(--dsw-alias-label-secondary);border:1px dashed var(--dsw-alias-border-l2);border-radius:8px}
.om-msg{padding:8px 10px;border-radius:6px;background:var(--dsw-alias-bg-layer-2);font-size:12px;word-break:break-all}
.om-msg-ok{color:var(--dsw-alias-state-success-primary)}
.om-msg-err{color:var(--dsw-alias-state-error-primary)}
`

    function ensureStyles() {
      if (typeof document === 'undefined' || !document.head) return
      try {
        const existing = document.head.querySelector('style[data-plugin-css="' + TAG_ID + '"]')
        if (existing) return
        const tag = document.createElement('style')
        tag.dataset.plugin = TAG_ID
        tag.dataset.pluginCss = TAG_ID
        tag.textContent = CSS
        document.head.appendChild(tag)
      } catch (_) {
        // Styling must never break the plugin.
      }
    }

    async function api(path, options) {
      const response = await fetch(API + path, options)
      const body = await response.json().catch(() => ({}))
      if (!response.ok || body.ok === false) {
        throw new Error(body.error || ('HTTP ' + response.status))
      }
      return body
    }

    // Capsule text for the status matrix in Spec §6.
    function statusLabel(row) {
      if (row.status === 'update' || row.status === 'source' || row.status === 'registry') return '可更新'
      if (row.status === 'install') return '未安装'
      return row.enabled ? '已最新' : '已禁用'
    }

    // Second line under a row: exact Spec §6 copy for each status.
    function versionLine(row) {
      if (row.status === 'update') return '已装 ' + row.installed + ' → 本地有 ' + row.available
      if (row.status === 'source') return '已装 ' + row.installed + ' → 来源有 ' + row.available
      if (row.status === 'registry') return '已装 ' + row.installed + ' → npm 源有 ' + row.available
      if (row.status === 'install') return '版本 ' + row.available + '（未安装）'
      // current + ignored keeps the 已最新 capsule but uses the dedicated version note.
      if (row.status === 'current' && row.ignored) return '已装 ' + row.installed + '（已禁用更新）'
      // A disabled plugin keeps its version line unchanged (Spec §6 note).
      return '已装 ' + row.installed + '（已是最新）'
    }

    // Row-action labels, in the exact order of the Spec §6 button matrix.
    const ROW_LABEL = {
      ignore: '禁用更新',
      enableUpdates: '启用更新',
      deleteFile: '删除文件',
      remove: '卸载',
    }

    function OfflineMarket() {
      const [dir, setDir] = useState('')
      const [dirInput, setDirInput] = useState('')
      const [editingDir, setEditingDir] = useState(false)
      const [url, setUrl] = useState('')
      const [registry, setRegistry] = useState('')
      const [registryInput, setRegistryInput] = useState('')
      const [editingRegistry, setEditingRegistry] = useState(false)
      const [npmName, setNpmName] = useState('')
      const [installingNpm, setInstallingNpm] = useState(false)
      const [savingRegistry, setSavingRegistry] = useState(false)
      const [rows, setRows] = useState([])
      const [scanned, setScanned] = useState(0)
      const [skipped, setSkipped] = useState(0)
      const [stats, setStats] = useState({ ms: 0, checked: 0, cached: 0 })
      const [loading, setLoading] = useState(true)
      const [savingDir, setSavingDir] = useState(false)
      const [installingUrl, setInstallingUrl] = useState(false)
      const [busyName, setBusyName] = useState('')
      const [query, setQuery] = useState('')
      const [selected, setSelected] = useState(() => new Set())
      const [batchBusy, setBatchBusy] = useState(false)
      const selectAllRef = useRef(null)
      const [msg, setMsg] = useState('')
      const [msgKind, setMsgKind] = useState('')

      const refresh = useCallback(async (force) => {
        setLoading(true)
        try {
          const [configResult, bundleResult] = await Promise.all([
            api('/config'),
            api('/bundles' + (force ? '?force=1' : '')),
          ])
          const nextDir = configResult.tgzDir || ''
          setDir(nextDir)
          if (!editingDir) setDirInput(nextDir)
          const nextRegistry = configResult.registry || ''
          setRegistry(nextRegistry)
          if (!editingRegistry) setRegistryInput(nextRegistry)
          setRows(bundleResult.rows || [])
          setScanned(bundleResult.scanned || 0)
          setSkipped(bundleResult.skipped || 0)
          setStats(bundleResult.stats || { ms: 0, checked: 0, cached: 0 })
          if (bundleResult.error) {
            setMsg(bundleResult.error)
            setMsgKind('err')
          }
        } catch (error) {
          setMsg(String((error && error.message) || error))
          setMsgKind('err')
        } finally {
          setLoading(false)
        }
      }, [editingDir, editingRegistry])

      useEffect(() => {
        ensureStyles()
        refresh()
      }, [refresh])

      const saveDir = useCallback(async () => {
        const next = String(dirInput || '').trim()
        if (!next) {
          setMsg('请填写本地 tgz 目录的绝对路径。')
          setMsgKind('err')
          return
        }
        setSavingDir(true)
        setMsg('')
        try {
          await api('/config', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ tgzDir: next }),
          })
          setMsg('目录已保存，插件正在重启，请稍后刷新。')
          setMsgKind('ok')
          setEditingDir(false)
          setTimeout(() => refresh(), 1200)
        } catch (error) {
          setMsg(String((error && error.message) || error))
          setMsgKind('err')
        } finally {
          setSavingDir(false)
        }
      }, [dirInput, refresh])

      const installFromUrl = useCallback(async () => {
        const spec = String(url || '').trim()
        if (!spec) {
          setMsg('请先填写远程 .tgz 直链。')
          setMsgKind('err')
          return
        }
        setInstallingUrl(true)
        setMsg('')
        try {
          const result = await api('/install-url', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ url: spec, requestId: 'offline-market-' + Date.now() }),
          })
          const where = result.downloaded
            ? '已下载到 ' + result.downloaded.filename + '，并从本地路径安装。'
            : '安装完成。'
          setMsg(where + (result.application === 'restart-required' ? '（需重启生效）' : '') + ' 插件已启用。')
          setMsgKind('ok')
          setUrl('')
          await refresh()
        } catch (error) {
          setMsg('安装失败：' + String((error && error.message) || error))
          setMsgKind('err')
        } finally {
          setInstallingUrl(false)
        }
      }, [url, refresh])

      const saveRegistry = useCallback(async () => {
        const next = String(registryInput || '').trim()
        setSavingRegistry(true)
        setMsg('')
        try {
          await api('/config', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ registry: next }),
          })
          setMsg('npm 源已保存，插件正在重启，请稍后刷新。')
          setMsgKind('ok')
          setRegistry(next)
          setEditingRegistry(false)
          setTimeout(() => refresh(), 1200)
        } catch (error) {
          setMsg(String((error && error.message) || error))
          setMsgKind('err')
        } finally {
          setSavingRegistry(false)
        }
      }, [registryInput, refresh])

      const installFromNpm = useCallback(async () => {
        const name = String(npmName || '').trim()
        if (!name) {
          setMsg('请先填写包名。')
          setMsgKind('err')
          return
        }
        setInstallingNpm(true)
        setMsg('')
        try {
          const result = await api('/install-npm', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ name: name, registry: registry, requestId: 'offline-market-npm-' + Date.now() }),
          })
          setMsg('已安装 ' + (result.spec || name) +
            (result.registry ? '（源：' + result.registry + '）' : '（pnpm 默认源）') +
            (result.application === 'restart-required' ? '（需重启生效）' : '') + '。')
          setMsgKind('ok')
          setNpmName('')
          await refresh()
        } catch (error) {
          setMsg('安装失败：' + String((error && error.message) || error))
          setMsgKind('err')
        } finally {
          setInstallingNpm(false)
        }
      }, [npmName, registry, refresh])

      // 从源更新：重新下载来源 URL 的最新包 → 安装 → 成功后删旧包。
      const runUpgrade = useCallback(async (row) => {
        setBusyName(row.name)
        setMsg('')
        try {
          const result = await api('/upgrade', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ name: row.name, requestId: 'offline-market-upgrade-' + Date.now() }),
          })
          if (result.upToDate) {
            setMsg((result.message || '来源没有更新版本') + ' 当前已是 ' + (result.version || row.installed) + '。')
            setMsgKind('ok')
            return
          }
          const ver = result.downloaded && result.downloaded.version
          const removed = result.deleted && result.deleted.length
          setMsg('已从来源下载并安装 ' + row.name + (ver ? ' ' + ver : '') +
            (result.fromVersion ? '（原 ' + result.fromVersion + '）' : '') +
            (removed ? '，已删除 ' + removed + ' 个旧包。' : '。') +
            (result.application === 'restart-required' ? '（需重启生效）' : ''))
          setMsgKind('ok')
          await refresh()
        } catch (error) {
          setMsg('更新失败：' + String((error && error.message) || error))
          setMsgKind('err')
        } finally {
          setBusyName('')
        }
      }, [refresh])

      // 安装本地 tgz（未安装包，或用户手动放进去的新包）。
      const runInstall = useCallback(async (row) => {
        setBusyName(row.name)
        setMsg('')
        try {
          const result = await api('/install', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ file: row.file, name: row.name }),
          })
          setMsg('已安装 ' + row.name + (row.available ? ' ' + row.available : '') +
            (result.application === 'restart-required' ? '（需重启生效）' : '') + '。')
          setMsgKind('ok')
          await refresh()
        } catch (error) {
          setMsg('安装失败：' + String((error && error.message) || error))
          setMsgKind('err')
        } finally {
          setBusyName('')
        }
      }, [refresh])

      // 卸载已安装的插件（update/source/current 行才装了包；install 行未安装）。
      const runRemove = useCallback(async (row) => {
        setBusyName(row.name)
        setMsg('')
        try {
          const result = await api('/remove', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ name: row.name }),
          })
          setMsg('已卸载 ' + row.name +
            (result.application === 'restart-required' ? '（需重启生效）' : '') + '。')
          setMsgKind('ok')
          await refresh()
        } catch (error) {
          setMsg('卸载失败：' + String((error && error.message) || error))
          setMsgKind('err')
        } finally {
          setBusyName('')
        }
      }, [refresh])

      // 禁用/启用更新：sidecar 里的 ignored 标记，只影响更新检查，不改动插件本身。
      const runIgnore = useCallback(async (row) => {
        setBusyName(row.name)
        setMsg('')
        try {
          const result = await api('/ignore', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ name: row.name, ignored: !row.ignored }),
          })
          setMsg(row.name + (!row.ignored ? ' 已禁用更新。' : ' 已启用更新。'))
          setMsgKind('ok')
          await refresh()
        } catch (error) {
          setMsg('操作失败：' + String((error && error.message) || error))
          setMsgKind('err')
        } finally {
          setBusyName('')
        }
      }, [refresh])

      // 启用/禁用插件本体：走 /enable，取反 row.enabled 后刷新。
      const runEnable = useCallback(async (row) => {
        setBusyName(row.name)
        setMsg('')
        try {
          const result = await api('/enable', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ name: row.name, enabled: !row.enabled }),
          })
          setRows((prev) => prev.map((r) => r.name === row.name ? { ...r, enabled: !!result.enabled } : r))
          setMsg(row.name + (row.enabled ? ' 已禁用。' : ' 已启用。') +
            (result.application === 'restart-required' ? '（需重启生效）' : ''))
          setMsgKind('ok')
        } catch (error) {
          setMsg('操作失败：' + String((error && error.message) || error))
          setMsgKind('err')
        } finally {
          setBusyName('')
        }
      }, [])

      // 删除本地 tgz：只删文件，不卸载已安装的插件。
      const runDeleteFile = useCallback(async (row) => {
        setBusyName(row.name)
        setMsg('')
        try {
          const result = await api('/delete-file', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ name: row.name }),
          })
          const count = result.deleted ? result.deleted.length : 0
          setMsg('已删除 ' + row.name + ' 的 ' + count + ' 个本地文件。')
          setMsgKind('ok')
          await refresh()
        } catch (error) {
          setMsg('删除文件失败：' + String((error && error.message) || error))
          setMsgKind('err')
        } finally {
          setBusyName('')
        }
      }, [refresh])

      // Rows that have a newer version to move to. When nothing is selected,
      // 批量更新 applies to exactly this set (Spec §3.6 note on the toolbar).
      const updatable = rows.filter((r) => ['update', 'source', 'registry'].includes(r.status))
      const updateCount = updatable.length
      const installCount = rows.filter((r) => r.status === 'install').length
      const keyword = query.trim().toLowerCase()
      const visibleRows = keyword
        ? rows.filter((r) => String(r.name || '').toLowerCase().indexOf(keyword) !== -1)
        : rows
      const chosen = rows.filter((r) => selected.has(r.name))
      // 批量更新 doubles as "update everything" when no row is ticked; the four
      // destructive actions stay gated on an explicit selection.
      const canUpdate = chosen.length
        ? chosen.some((r) => ['update', 'source', 'registry'].includes(r.status))
        : updatable.length > 0
      const canEnable = chosen.some((r) => !r.enabled)
      const canDisable = chosen.some((r) => r.enabled)
      const canDeleteFile = chosen.some((r) => !!r.basename)
      const canRemove = chosen.some((r) => r.installed && r.removable)
      const allChecked = rows.length > 0 && chosen.length === rows.length
      const someChecked = chosen.length > 0 && !allChecked

      useEffect(() => {
        const el = selectAllRef.current
        if (el) el.indeterminate = someChecked
      }, [someChecked])

      const toggleSelect = useCallback((name) => {
        setSelected((prev) => {
          const next = new Set(prev)
          if (next.has(name)) next.delete(name)
          else next.add(name)
          return next
        })
      }, [])

      const toggleSelectAll = useCallback(() => {
        setSelected(allChecked ? new Set() : new Set(rows.map((r) => r.name)))
      }, [rows, allChecked])

      const runBatch = useCallback(async (action) => {
        const targets = action === 'update' && selected.size === 0
          ? rows.filter((r) => ['update', 'source', 'registry'].includes(r.status))
          : rows.filter((r) => selected.has(r.name))
        const names = targets.map((r) => r.name)
        if (!names.length || batchBusy) return
        const label = {
          update: '更新',
          enable: '启用',
          disable: '禁用',
          'delete-file': '删除文件',
          remove: '卸载',
        }[action]
        setBatchBusy(true)
        setMsg('')
        try {
          const result = await api('/batch', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ action: action, names: names }),
          })
          const okCount = result.okCount || 0
          const failCount = result.failCount || 0
          const summary = '批量' + label + '：成功 ' + okCount + ' 个' +
            (failCount ? '，失败 ' + failCount + ' 个' : '') + '。'
          if (failCount) {
            // Every failure names its package: a bare reason such as
            // "incompatible-version" does not say which row it belongs to.
            // A reason that already quotes the package keeps its own wording.
            const failures = (result.results || [])
              .filter((r) => r && !r.ok)
              .map((r) => {
                const text = String(r.message || '失败').replace(/。$/, '')
                return (text.includes(r.name) ? '' : r.name + '：') + text
              })
            setMsg(summary + ' ' + failures.join('；'))
            setMsgKind('err')
          } else {
            setMsg(summary)
            setMsgKind('ok')
          }
          setSelected(new Set())
          await refresh()
        } catch (error) {
          setMsg('批量' + label + '失败：' + String((error && error.message) || error))
          setMsgKind('err')
        } finally {
          setBatchBusy(false)
        }
      }, [rows, selected, batchBusy, refresh])

      return h('div', { className: 'om-wrap' },
        h('div', { className: 'om-head' },
          h('p', { className: 'om-sub' }, '远程 tgz 先下载到本地再用本地路径安装 · 更新会重新下载来源包并安装、删除旧包'),
          h('button', {
            type: 'button', className: 'om-btn om-btn-ghost', onClick: () => refresh(true), disabled: loading,
          }, '刷新')
        ),

        // URL install card
        h('div', { className: 'om-card' },
          h('div', { className: 'om-card-title' }, '从 URL 安装'),
          h('div', { className: 'om-rowline' },
            h('input', {
              className: 'om-input', value: url,
              placeholder: '只填远程 .tgz 直链',
              onChange: (event) => setUrl(event.target.value),
              onKeyDown: (event) => { if (event.key === 'Enter') installFromUrl() },
            }),
            h('button', {
              type: 'button', className: 'om-btn om-btn-outline', onClick: installFromUrl, disabled: installingUrl,
            }, installingUrl ? '安装中…' : '下载并安装')
          ),
          h('div', { className: 'om-sub' }, '远程 tgz 会先下载到下方 tgz 目录，再用本地路径安装（来源显示为本地）。来源 URL 会被记住，供「更新」使用。')
        ),

        // npm registry install card
        h('div', { className: 'om-card' },
          h('div', { className: 'om-card-title' }, '从 npm 源安装'),
          h('div', { className: 'om-rowline' },
            h('input', {
              className: 'om-input om-mono', value: editingRegistry ? registryInput : registry,
              placeholder: 'registry 地址（留空用 pnpm 默认源）',
              readOnly: !editingRegistry,
              onChange: (event) => setRegistryInput(event.target.value),
              onKeyDown: (event) => { if (event.key === 'Enter' && editingRegistry) saveRegistry() },
            }),
            h('button', {
              type: 'button', className: 'om-btn om-btn-outline',
              onClick: editingRegistry ? saveRegistry : () => { setRegistryInput(registry); setEditingRegistry(true) },
              disabled: savingRegistry,
            }, editingRegistry ? (savingRegistry ? '保存中…' : '保存') : '更改')
          ),
          h('div', { className: 'om-rowline' },
            h('input', {
              className: 'om-input', value: npmName,
              placeholder: '只填包名，例如 dsh-db-mcp',
              onChange: (event) => setNpmName(event.target.value),
              onKeyDown: (event) => { if (event.key === 'Enter') installFromNpm() },
            }),
            h('button', {
              type: 'button', className: 'om-btn', onClick: installFromNpm, disabled: installingNpm,
            }, installingNpm ? '安装中…' : '安装最新版')
          ),
          h('div', { className: 'om-sub' }, registry
            ? '将从 ' + registry + ' 源安装该插件的最新版本。'
            : '将从 pnpm 默认源安装该插件的最新版本。')
        ),

        // Directory card
        dir && !editingDir
          ? h('div', { className: 'om-dir' },
              h('span', { className: 'om-dir-path', title: dir }, dir),
              h('button', {
                type: 'button', className: 'om-btn om-btn-outline',
                onClick: () => { setDirInput(dir); setEditingDir(true) },
              }, '更改')
            )
          : h('div', { className: 'om-card' },
              h('div', { className: 'om-card-title' }, 'tgz 目录'),
              h('div', { className: 'om-rowline' },
                h('input', {
                  className: 'om-input', value: dirInput,
                  placeholder: '本地 tgz 目录，例如 D:\\offline-plugins',
                  onChange: (event) => setDirInput(event.target.value),
                  onKeyDown: (event) => { if (event.key === 'Enter') saveDir() },
                }),
                dir ? h('button', {
                  type: 'button', className: 'om-btn om-btn-outline',
                  onClick: () => { setEditingDir(false); setDirInput(dir) },
                }, '取消') : null,
                h('button', {
                  type: 'button', className: 'om-btn', onClick: saveDir, disabled: savingDir,
                }, savingDir ? '保存中…' : '保存目录')
              )
            ),

        msg ? h('div', { className: 'om-msg ' + (msgKind === 'ok' ? 'om-msg-ok' : 'om-msg-err'), role: 'status' }, msg) : null,

        // 统计行独立一行，位于工具栏上方（参考图：扫描结果不与按钮抢宽度）。
        h('p', { className: 'om-sub om-toolbar-stat' },
          '扫描 ' + scanned + ' 个 tgz' + (skipped ? '，跳过 ' + skipped + ' 个无效文件' : '') +
          ' · 可更新 ' + updateCount + ' · 可安装 ' + installCount +
          (dir ? ' · 读取 ' + stats.ms + 'ms（检查 ' + stats.checked + ' 个 · 缓存命中 ' + stats.cached + '）' : '') +
          (keyword ? ' · 匹配 ' + visibleRows.length : '')
        ),

        h('div', { className: 'om-toolbar' },
          h('label', { className: 'om-select-all' },
            h('input', {
              type: 'checkbox', className: 'om-row-check', ref: selectAllRef,
              checked: allChecked,
              disabled: rows.length === 0,
              onChange: toggleSelectAll,
              'aria-label': '全选',
            }),
            '全选'
          ),
          h('input', {
            className: 'om-input om-search',
            value: query,
            placeholder: '按插件名称搜索',
            'aria-label': '按插件名称搜索',
            onChange: (event) => setQuery(event.target.value),
            onKeyDown: (event) => { if (event.key === 'Escape') setQuery('') },
          }),
          h('button', {
            type: 'button', className: 'om-btn om-batch om-batch-update',
            disabled: batchBusy || !canUpdate,
            title: chosen.length ? '更新选中的插件' : '未勾选任何行时更新全部可更新插件',
            onClick: () => runBatch('update'),
          }, '批量更新'),
          h('button', {
            type: 'button', className: 'om-btn om-batch om-batch-enable',
            disabled: batchBusy || !canEnable, onClick: () => runBatch('enable'),
          }, '批量启用'),
          h('button', {
            type: 'button', className: 'om-btn om-batch om-batch-disable',
            disabled: batchBusy || !canDisable, onClick: () => runBatch('disable'),
          }, '批量禁用'),
          h('button', {
            type: 'button', className: 'om-btn om-batch om-batch-delete-file',
            disabled: batchBusy || !canDeleteFile, onClick: () => runBatch('delete-file'),
          }, '批量删除文件'),
          h('button', {
            type: 'button', className: 'om-btn om-batch om-batch-remove',
            disabled: batchBusy || !canRemove, onClick: () => runBatch('remove'),
          }, '批量卸载')
        ),

        loading
          ? h('div', { className: 'om-empty' }, '正在读取…')
          : rows.length === 0
            ? h('div', { className: 'om-empty' }, dir ? '目录里没有可安装或可更新的插件。' : '请先设置本地 tgz 目录。')
            : visibleRows.length === 0
              ? h('div', { className: 'om-empty' }, '没有匹配「' + query.trim() + '」的插件。')
              : h('div', { className: 'om-list' }, visibleRows.map((row) => {
                const busy = busyName === row.name
                const capsule = statusLabel(row)
                const tagClass = row.status === 'update' || row.status === 'source' || row.status === 'registry'
                  ? 'om-capsule om-capsule-update om-tag om-tag-update' + (row.status === 'source' ? ' om-tag-source' : '')
                  : row.status === 'install'
                    ? 'om-capsule om-capsule-install om-tag om-tag-install'
                    : 'om-capsule om-tag'
                // 行结构：[checkbox] 包名 + 胶囊 | 禁用更新 | 禁用/启用 | 删除文件 | 卸载，
                // 下面是版本行与（有文件时）文件名行。
                return h('div', { className: 'om-row', key: row.name + '|' + (row.file || 'source') },
                  h('input', {
                    type: 'checkbox', className: 'om-row-check',
                    checked: selected.has(row.name),
                    disabled: busy,
                    onChange: () => toggleSelect(row.name),
                    'aria-label': '选择 ' + row.name,
                  }),
                  h('div', { className: 'om-row-main' },
                    h('div', { className: 'om-name' }, row.name,
                      h('span', { className: tagClass }, capsule)),
                    h('div', { className: 'om-ver' }, versionLine(row)),
                    row.basename
                      ? h('div', { className: 'om-file', title: row.file || '' }, row.basename)
                      : null
                  ),
                  h('div', { className: 'om-actions' },
                    // 主按钮：install → 安装，update → 本地安装，source/registry → /upgrade，current → 不渲染。
                    row.status === 'current' ? null : h('button', {
                      type: 'button', className: 'om-btn om-btn-update',
                      disabled: busy,
                      onClick: ['source', 'registry'].includes(row.status)
                        ? () => runUpgrade(row) : () => runInstall(row),
                    }, busy ? '处理中…' : row.status === 'install' ? '安装' : '更新'),
                    // update/source/registry/current 行显示禁用更新或启用更新；install 行无此按钮。
                    row.status === 'install' ? null : h('button', {
                      type: 'button', className: 'om-btn om-btn-ignore',
                      disabled: busy,
                      onClick: () => runIgnore(row),
                    }, row.ignored ? ROW_LABEL.enableUpdates : ROW_LABEL.ignore),
                    // 已安装包显示禁用/启用插件本体；install 行未安装，无此按钮。
                    row.status === 'install' ? null : h('button', {
                      type: 'button', className: 'om-btn om-btn-enable',
                      disabled: busy,
                      onClick: () => runEnable(row),
                    }, row.enabled ? '禁用' : '启用'),
                    // 删除文件与文件名行共用 row.basename 闸门。
                    row.basename ? h('button', {
                      type: 'button', className: 'om-btn om-btn-danger',
                      disabled: busy,
                      onClick: () => runDeleteFile(row),
                    }, ROW_LABEL.deleteFile) : null,
                    // removable === false 时不渲染卸载。
                    row.removable ? h('button', {
                      type: 'button', className: 'om-btn om-btn-remove',
                      disabled: busy,
                      onClick: () => runRemove(row),
                    }, ROW_LABEL.remove) : null
                  )
                )
              }))
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ensureStyles()
        return ctx.slots.inject('plugins.tab', () => {
          try {
            const dispose = ctx.slots.register(
              { name: 'plugins.tab', id: 'offline-market', order: 20, label: '离线更新 / 安装' },
              () => h(OfflineMarket, { ctx })
            )
            return dispose
          } catch (_) {
            return undefined
          }
        })
      },
    }
  },
})
