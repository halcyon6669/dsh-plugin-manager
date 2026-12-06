// The loader keys client graph rows by package name, so this id must stay
// identical to package.json "name" — a mismatch re-executes the bundle and
// fails with "duplicate factory registration" instead of loading.
window.__ModuleLoader__.load({
  id: '@halcyon6669/dsh-plugin-manager',
  factory: function (require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useCallback, useRef } = React

    const TAG_ID = '@halcyon6669/dsh-plugin-manager'
    const API = '/plugins/offline-market/api'

    const CSS = `
.om-wrap{display:flex;flex-direction:column;gap:12px;color:var(--dsw-alias-label-primary);font-size:13px}
.om-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}
.om-sub{margin:4px 0 0;color:var(--dsw-alias-label-secondary);font-size:12px}
.om-toolbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.om-input{flex:1;min-width:0;padding:7px 9px;border:1px solid var(--dsw-alias-border-l2);border-radius:6px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit}
.om-toolbar .om-search{flex:none;width:220px;min-width:120px;padding:6px 9px;font-size:12px}
/* Primary (dark solid) button: inverse of the theme, readable in both modes. */
.om-btn{flex:none;padding:7px 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:6px;background:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-base);cursor:pointer;font:inherit;white-space:nowrap}
.om-btn:hover{opacity:.9}
.om-btn:disabled{opacity:.55;cursor:default}
.om-refresh{background:var(--dsw-alias-bg-layer-2);border-color:var(--dsw-alias-border-l2);color:var(--dsw-alias-label-primary)}
/* Batch toolbar: the safe action is filled, the destructive one is a tinted
   outline. The base .om-batch rule must not touch background/border, because a
   single-class rule here would override .om-btn; only colour is set. */
.om-batch:hover{opacity:.9}
/* A dimmed colour still reads as that colour, so an unavailable batch button
   looked available. Drop the colour entirely while disabled. */
.om-batch:disabled{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-state-idle-primary);border-color:var(--dsw-alias-border-l2)}
.om-batch-enable{background:var(--dsw-alias-state-success-primary);color:var(--dsw-alias-bg-base);border-color:var(--dsw-alias-state-success-primary)}
.om-batch-disable{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);border-color:var(--dsw-alias-border-l2)}
.om-batch-remove{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-state-error-primary);border-color:var(--dsw-alias-state-error-primary)}
.om-actions{display:flex;gap:8px;flex:none;flex-wrap:wrap}
.om-actions .om-btn{background:var(--dsw-alias-bg-layer-2);border-color:currentColor;font-weight:600}
.om-btn-enable{color:var(--dsw-alias-brand-primary)}
.om-btn-remove{color:var(--dsw-alias-state-error-primary)}
.om-list{display:flex;flex-direction:column;gap:8px}
.om-row{display:flex;align-items:center;gap:12px;padding:10px 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-1)}
/* A ticked row must read as ticked: brand border plus a fill that actually
   differs from the unselected row (bg-layer-2 is white in the light theme, so
   the tint uses bg-overlay). */
.om-row.om-row-selected{border-color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-bg-overlay)}
.om-row-main{flex:1;min-width:0}
.om-row-check{flex:none;accent-color:var(--dsw-alias-brand-primary);cursor:pointer}
.om-select-all{flex:none;display:flex;align-items:center;gap:6px;color:var(--dsw-alias-label-secondary);font-size:12px;cursor:pointer;white-space:nowrap}
.om-name{font-weight:600;word-break:break-all}
.om-ver{margin-top:3px;color:var(--dsw-alias-label-secondary);font-size:12px}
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

    // Row-action labels. Declared once, in the order the rows render them.
    const ROW_LABEL = {
      disable: '禁用',
      enable: '启用',
      remove: '卸载',
    }

    function OfflineMarket() {
      const [rows, setRows] = useState([])
      const [loading, setLoading] = useState(true)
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
          const result = await api('/bundles' + (force ? '?force=1' : ''))
          setRows(result.rows || [])
          if (result.error) {
            setMsg(result.error)
            setMsgKind('err')
          }
        } catch (error) {
          setMsg(String((error && error.message) || error))
          setMsgKind('err')
        } finally {
          setLoading(false)
        }
      }, [])

      useEffect(() => {
        ensureStyles()
        refresh()
      }, [refresh])

      // 卸载已安装的插件。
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

      // 启用/禁用插件本体：走 /enable，取反 row.enabled 后即时反映到界面。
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

      const keyword = query.trim().toLowerCase()
      const visibleRows = keyword
        ? rows.filter((r) => String(r.name || '').toLowerCase().indexOf(keyword) !== -1)
        : rows
      const chosen = rows.filter((r) => selected.has(r.name))
      // Every batch action stays gated on an explicit selection.
      const canEnable = chosen.some((r) => !r.enabled)
      const canDisable = chosen.some((r) => r.enabled)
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
        const names = rows.filter((r) => selected.has(r.name)).map((r) => r.name)
        if (!names.length || batchBusy) return
        const label = {
          enable: ROW_LABEL.enable,
          disable: ROW_LABEL.disable,
          remove: ROW_LABEL.remove,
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
          h('p', { className: 'om-sub' }, '列出已安装的插件，可逐行禁用或启用，也可卸载。勾选后可批量操作。'),
          h('button', {
            type: 'button', className: 'om-btn om-refresh', onClick: () => refresh(true), disabled: loading,
          }, '刷新')
        ),

        msg ? h('div', { className: 'om-msg ' + (msgKind === 'ok' ? 'om-msg-ok' : 'om-msg-err'), role: 'status' }, msg) : null,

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
            type: 'button', className: 'om-btn om-batch om-batch-enable',
            disabled: batchBusy || !canEnable, onClick: () => runBatch('enable'),
          }, '批量启用'),
          h('button', {
            type: 'button', className: 'om-btn om-batch om-batch-disable',
            disabled: batchBusy || !canDisable, onClick: () => runBatch('disable'),
          }, '批量禁用'),
          h('button', {
            type: 'button', className: 'om-btn om-batch om-batch-remove',
            disabled: batchBusy || !canRemove, onClick: () => runBatch('remove'),
          }, '批量卸载')
        ),

        loading
          ? h('div', { className: 'om-empty' }, '正在读取…')
          : rows.length === 0
            ? h('div', { className: 'om-empty' }, '没有已安装的插件。')
            : visibleRows.length === 0
              ? h('div', { className: 'om-empty' }, '没有匹配「' + query.trim() + '」的插件。')
              : h('div', { className: 'om-list' }, visibleRows.map((row) => {
                const busy = busyName === row.name
                // 行结构：[checkbox] 包名 / 状态 | 禁用/启用 | 卸载
                return h('div', { className: 'om-row' + (selected.has(row.name) ? ' om-row-selected' : ''), key: row.name },
                  h('input', {
                    type: 'checkbox', className: 'om-row-check',
                    checked: selected.has(row.name),
                    disabled: busy,
                    onChange: () => toggleSelect(row.name),
                    'aria-label': '选择 ' + row.name,
                  }),
                  h('div', { className: 'om-row-main' },
                    h('div', { className: 'om-name' }, row.name),
                    h('div', { className: 'om-ver' }, row.enabled ? '已启用' : '已禁用')
                  ),
                  h('div', { className: 'om-actions' },
                    // 已安装包才显示禁用/启用插件本体；仅存在于目录中的包不显示。
                    row.status === 'install' ? null : h('button', {
                      type: 'button', className: 'om-btn om-btn-enable',
                      disabled: busy,
                      onClick: () => runEnable(row),
                    }, row.enabled ? ROW_LABEL.disable : ROW_LABEL.enable),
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
              { name: 'plugins.tab', id: 'offline-market', order: 20, label: '插件管理' },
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
