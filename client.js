/**
 * dsh-execution-mode v0.4.0 — browser half.
 *
 * Two composer buttons (autonomy, reporting) plus the settings section.
 * No execution-mode button; no tool routing or desktop controls.
 */

window.__ModuleLoader__.load({
  id: 'dsh-execution-mode',
  factory(require) {
    'use strict'

    const React = require('react')
    const ReactDOM = require('react-dom')
    const h = React.createElement
    const { useEffect, useRef, useState, useCallback, useLayoutEffect } = React
    const NS = 'dsh-execution-mode'
    const CHANNEL = '/dsh-execution-mode'
    const AUTONOMY_IDS = ['native', 'collaborative', 'your-call', 'autopilot']
    const REPORT_IDS = ['quiet', 'talkative']

    const ZH = {
      'amenu.title': '自主模式',
      'amenu.inherited': '子 Agent 实时继承父会话自主模式，不能单独切换。',
      'amenu.syncFailed': '自主模式未保存，已回退到上一次状态。',
      'rmenu.title': '汇报模式',
      'rmenu.inherited': '子 Agent 实时继承父会话汇报模式，不能单独切换。',
      'rmenu.syncFailed': '汇报模式未保存，已回退到上一次状态。',
      'autonomy.native': '原生',
      'autonomy.collaborative': '商量着来',
      'autonomy.your-call': '你看着办',
      'autonomy.autopilot': '我是智障',
      'reporting.quiet': '寡言',
      'reporting.talkative': '话痨',
      'desc.native': '完全保留 DSH 原有提问与审批。',
      'desc.collaborative': '重要取舍可讨论，普通实现自主完成。',
      'desc.your-call': '普通决策自主完成，必要时才询问。',
      'desc.autopilot': '无人值守：自主决策、记录、纠错、交付。',
      'desc.quiet': '专注执行，结束集中汇报。',
      'desc.talkative': '重要阶段简短汇报，然后继续。',
      'menu.noRpc': 'Host 通道未连接，暂时只能显示状态。',
      'settings.nav': '自主与汇报',
      'settings.title': '自主与汇报',
      'settings.desc': '本插件只管理 Agent 如何自主推进与汇报。前后台执行与电脑操控请使用各工具插件自身设置。',
      'settings.defaultAutonomy': '新会话默认自主模式',
      'settings.defaultReporting': '新会话默认汇报模式',
      'settings.autoOrdinary': '自动处理普通决策',
      'settings.recordDecisions': '记录重要自主决策',
      'settings.assumptions': '非关键问题采用合理假设',
      'settings.continueBlocker': '局部阻塞后继续其他工作',
      'settings.recovery': '主动分析和修复错误',
      'settings.retryLimit': '同类无进展错误重试上限',
      'settings.recordView': '决策账本',
      'settings.refresh': '刷新',
      'settings.clear': '清空日志',
      'settings.empty': '暂无记录',
      'settings.loading': '加载中…',
      'settings.failed': 'Host 通道不可用',
      'settings.save': '保存设置',
      'settings.saved': '已保存',
      'settings.saving': '保存中…',
      'settings.notice': 'v0.4.0 起不再提供智能前台、后台优先或强制后台保护。',
      'settings.ledgerStats': '决策 {decisions} 项 · 阻塞 {blockers} 项',
      'settings.ledgerRow': '{time} · {source} · {choice}（{status}）',
      'settings.effectOn': '已证实',
      'settings.effectOff': '未验证',
      'settings.saveFailed': '保存未写入磁盘：{error}',
    }
    const EN = {
      'amenu.title': 'Autonomy',
      'amenu.inherited': 'Subagents inherit the parent session autonomy live; they cannot switch independently.',
      'amenu.syncFailed': 'Autonomy was not saved; restored the previous state.',
      'rmenu.title': 'Reporting',
      'rmenu.inherited': 'Subagents inherit the parent session reporting mode live; they cannot switch independently.',
      'rmenu.syncFailed': 'Reporting was not saved; restored the previous state.',
      'autonomy.native': 'Native',
      'autonomy.collaborative': 'Collaborative',
      'autonomy.your-call': 'Your Call',
      'autonomy.autopilot': 'Autopilot',
      'reporting.quiet': 'Quiet',
      'reporting.talkative': 'Talkative',
      'desc.native': 'Keep DSH question and approval behavior exactly as-is.',
      'desc.collaborative': 'Discuss meaningful tradeoffs; handle ordinary implementation autonomously.',
      'desc.your-call': 'Decide ordinary matters; ask only when genuinely necessary.',
      'desc.autopilot': 'Unattended: decide, record, recover and deliver.',
      'desc.quiet': 'Focus on the work; report at the end.',
      'desc.talkative': 'Brief milestone updates, then continue.',
      'menu.noRpc': 'Host channel unavailable; showing status only.',
      'settings.nav': 'Autonomy & Reporting',
      'settings.title': 'Autonomy & Reporting',
      'settings.desc': 'This plugin only manages how the agent advances work and reports. Use computer-use plugins for foreground and desktop behavior.',
      'settings.defaultAutonomy': 'Default autonomy for new sessions',
      'settings.defaultReporting': 'Default reporting for new sessions',
      'settings.autoOrdinary': 'Auto-handle ordinary decisions',
      'settings.recordDecisions': 'Record important autonomous decisions',
      'settings.assumptions': 'Assume for non-critical questions',
      'settings.continueBlocker': 'Continue other work after a local blocker',
      'settings.recovery': 'Actively analyze and repair errors',
      'settings.retryLimit': 'No-progress retry limit',
      'settings.recordView': 'Decision ledger',
      'settings.refresh': 'Refresh',
      'settings.clear': 'Clear log',
      'settings.empty': 'No entries yet',
      'settings.loading': 'Loading…',
      'settings.failed': 'Host channel unavailable',
      'settings.save': 'Save settings',
      'settings.saved': 'Saved',
      'settings.saving': 'Saving…',
      'settings.notice': 'Since v0.4.0 this plugin no longer provides Smart, Background-first or Force-background protection.',
      'settings.ledgerStats': '{decisions} decisions · {blockers} blockers',
      'settings.ledgerRow': '{time} · {source} · {choice} ({status})',
      'settings.effectOn': 'verified',
      'settings.effectOff': 'unverified',
      'settings.saveFailed': 'Not persisted: {error}',
    }

    const CSS = `
.dem-trigger{display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 8px;border:1px solid transparent;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:1;cursor:pointer;user-select:none;white-space:nowrap}
.dem-trigger:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dem-trigger:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.dem-trigger-icon{display:inline-flex;align-items:center;color:var(--dem-accent,currentColor)}
.dem-trigger[data-autonomy="native"]{--dem-accent:var(--dsw-static-neutral-500)}
.dem-trigger[data-autonomy="collaborative"]{--dem-accent:var(--dsw-static-blue-400)}
.dem-trigger[data-autonomy="your-call"]{--dem-accent:var(--dsw-static-green-500)}
.dem-trigger[data-autonomy="autopilot"]{--dem-accent:var(--dsw-static-amber-500)}
.dem-trigger[data-reporting="quiet"]{--dem-accent:var(--dsw-static-neutral-500)}
.dem-trigger[data-reporting="talkative"]{--dem-accent:var(--dsw-static-blue-400)}
.dem-menu{position:fixed;z-index:2147483000;box-sizing:border-box;overflow-y:auto;overscroll-behavior:contain;background:var(--dsw-alias-bg-overlay);border:1px solid var(--dsw-alias-border-l1);border-radius:12px;padding:6px;box-shadow:0 12px 32px var(--dsw-alias-bg-mask-2)}
.dem-item:disabled{cursor:not-allowed;opacity:.55}
.dem-menu-head{padding:6px 10px 4px;font-size:11px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:var(--dsw-alias-label-tertiary)}
.dem-item{display:grid;grid-template-columns:18px 1fr;gap:8px;align-items:start;width:100%;box-sizing:border-box;padding:8px 10px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);text-align:left;font:inherit;cursor:pointer}
.dem-item:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dem-item[data-selected="true"]{background:var(--dsw-alias-interactive-bg-active)}
.dem-item:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
.dem-item-icon{display:flex;align-items:center;justify-content:center;width:18px;height:18px;margin-top:1px;color:var(--dem-accent,currentColor)}
.dem-item-title{font-size:13px;font-weight:600;line-height:1.3;color:var(--dem-accent,var(--dsw-alias-label-primary))}
.dem-item-desc{margin-top:2px;font-size:11px;line-height:1.4;color:var(--dsw-alias-label-tertiary)}
.dem-hint{margin:0 6px 4px;padding:4px 10px 2px;font-size:11px;line-height:1.45;color:var(--dsw-alias-label-tertiary)}
.dem-error{color:var(--dsw-static-red-500)}
.dem-set{display:flex;flex-direction:column;gap:14px;padding:2px}
.dem-set-desc{font-size:13px;line-height:1.5;color:var(--dsw-alias-label-secondary);margin:0}
.dem-card{border:1px solid var(--dsw-alias-settings-card-stroke);background:var(--dsw-alias-settings-card-fill);border-radius:12px;padding:14px 16px;display:flex;flex-direction:column;gap:12px}
.dem-card-title{font-size:13px;font-weight:600;color:var(--dsw-alias-label-primary);margin:0}
.dem-row{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}
.dem-row-label{font-size:13px;color:var(--dsw-alias-label-primary)}
.dem-row-hint{font-size:11px;line-height:1.45;color:var(--dsw-alias-label-tertiary);margin-top:3px;max-width:520px}
.dem-control{background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:8px;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;padding:6px 8px;min-width:110px}
.dem-checks{display:flex;flex-wrap:wrap;gap:8px 18px}
.dem-check{display:inline-flex;align-items:center;gap:7px;font-size:13px;color:var(--dsw-alias-label-primary);cursor:pointer}
.dem-check input{accent-color:var(--dsw-alias-brand-primary);width:15px;height:15px}
.dem-actions{display:flex;align-items:center;gap:12px}
.dem-btn{display:inline-flex;align-items:center;justify-content:center;height:30px;padding:0 14px;border-radius:8px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-button-tool-bar-fill);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;cursor:pointer}
.dem-btn[data-primary="true"]{background:var(--dsw-alias-button-primary-fill);border-color:transparent;color:var(--dsw-alias-label-primary-inverted)}
.dem-flash{font-size:12px;color:var(--dsw-static-green-500)}
.dem-log{display:flex;flex-direction:column;gap:2px;max-height:260px;overflow:auto;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1)}
.dem-log-row{display:grid;grid-template-columns:66px 110px minmax(90px,1.4fr) 76px;gap:8px;padding:6px 10px;font-size:11px;line-height:1.4;color:var(--dsw-alias-label-secondary);border-bottom:1px solid var(--dsw-alias-border-l1)}
.dem-log-row:last-child{border-bottom:0}
.dem-log-cell{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dem-log-empty{padding:14px;text-align:center;font-size:12px;color:var(--dsw-alias-label-tertiary)}
`

    const ICON_PATHS = {
      native: 'M8 2.2a5.8 5.8 0 100 11.6A5.8 5.8 0 008 2.2zm0 1.7a4.1 4.1 0 110 8.2 4.1 4.1 0 010-8.2zm0 2.4a1.7 1.7 0 100 3.4 1.7 1.7 0 000-3.4z',
      collaborative: 'M2.2 2.8h7.4a.9.9 0 01.9.9v4a.9.9 0 01-.9.9H5.4L3.2 10.8V8.6h-1a.9.9 0 01-.9-.9v-4a.9.9 0 01.9-.9zm8.6 2.4h2.1a.9.9 0 01.9.9v3.6a.9.9 0 01-.9.9h-.7v1.9l-2-1.9H7.2a.9.9 0 01-.9-.9v-.9h4.5V5.2z',
      'your-call': 'M2.2 13.4l1.1-3.4 6-6 2.3 2.3-6 6-3.4 1.1zm8.1-9.8l1.4-1.4 2.3 2.3-1.4 1.4-2.3-2.3z',
      autopilot: 'M8 1.6c2.1 1.3 3.4 3.6 3.4 6.1l-1.7 1.7H6.3L4.6 7.7c0-2.5 1.3-4.8 3.4-6.1zM6.3 10.6h3.4L8 13.4l-1.7-2.8zM3.2 8.2l1.3 1.3-1.9 1.9-.7-2.5 1.3-.7zm9.6 0l1.3.7-.7 2.5-1.9-1.9 1.3-1.3z',
      quiet: 'M2.4 2.8h11.2a.9.9 0 01.9.9v5.2a.9.9 0 01-.9.9H7.2l-2.8 2.3v-2.3H2.4a.9.9 0 01-.9-.9V3.7a.9.9 0 01.9-.9zm2.1 3.6a.9.9 0 100 1.8.9.9 0 000-1.8z',
      talkative: 'M2.4 2.8h11.2a.9.9 0 01.9.9v5.2a.9.9 0 01-.9.9H7.2l-2.8 2.3v-2.3H2.4a.9.9 0 01-.9-.9V3.7a.9.9 0 01.9-.9zm1.6 2.1v1.2h7.2V4.9H4zm0 2.2v1.2h5.4V7.1H4z',
    }

    function Icon({ name, size = 14 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 16 16', 'aria-hidden': 'true', focusable: 'false',
      }, h('path', { d: ICON_PATHS[name] ?? ICON_PATHS.native, fill: 'currentColor' }))
    }

    function createClient(ctx) {
      const translate = (key, vars) => {
        let text
        try { text = ctx.locale.bind(NS)(key) } catch { text = key }
        if (typeof text !== 'string' || text === key) {
          text = (String(navigator.language || '').toLowerCase().startsWith('zh') ? ZH : EN)[key] ?? key
        }
        if (vars) for (const [name, value] of Object.entries(vars)) text = text.replaceAll(`{${name}}`, String(value))
        return text
      }

      let lastRpcError = ''
      const rpcCall = async (endpoint, payload) => {
        const raw = async () => {
          try {
            const rpcId = globalThis.crypto?.randomUUID?.() ?? `dem-${Date.now()}-${Math.random()}`
            const response = await fetch(`${CHANNEL.slice(1)}/${endpoint}`, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ type: 'client-request', rpcId, method: endpoint, payload }),
              credentials: 'same-origin',
            })
            if (!response.ok) { lastRpcError = `HTTP ${response.status}`; return null }
            const envelope = await response.json()
            if (envelope?.type !== 'server-response' || envelope.rpcId !== rpcId) { lastRpcError = 'bad-envelope'; return null }
            if (envelope.result?.ok !== true) { lastRpcError = envelope.result?.error?.message ?? 'rpc-error'; return null }
            lastRpcError = ''
            return envelope.result.value
          } catch (error) {
            lastRpcError = error instanceof Error ? error.message : String(error)
            return null
          }
        }
        try {
          const connection = ctx.connection ?? ctx.get('connection')
          const rpc = connection?.rpc
          if (!rpc || typeof rpc.call !== 'function') return await raw()
          const result = await rpc.call(CHANNEL, endpoint, payload)
          if (!result || result.ok !== true) { lastRpcError = result?.error?.message ?? 'rpc-failed'; return await raw() }
          lastRpcError = ''
          return result.value
        } catch (error) {
          lastRpcError = error instanceof Error ? error.message : String(error)
          return await raw()
        }
      }

      function useStateFor(sessionId) {
        const [state, setState] = useState(null)
        const mountedRef = useRef(true)
        const revisionRef = useRef('')
        const refresh = useCallback(async () => {
          if (typeof sessionId !== 'string' || !sessionId) return
          const value = await rpcCall('state', { sessionId })
          if (!mountedRef.current) return
          revisionRef.current = value?.revision ?? ''
          setState(value ?? { autonomy: 'your-call', reporting: 'quiet', inherited: false })
        }, [sessionId])
        useEffect(() => {
          mountedRef.current = true
          refresh()
          rpcCall('client-ready', { sessionId })
          const timer = setInterval(async () => {
            if (!mountedRef.current) return
            const value = await rpcCall('state', { sessionId })
            if (!mountedRef.current || !value) return
            if ((value.revision ?? '') !== revisionRef.current) {
              revisionRef.current = value.revision ?? ''
              setState(value)
            }
          }, 2000)
          return () => { mountedRef.current = false; clearInterval(timer) }
        }, [refresh, sessionId])
        return [state, setState, refresh]
      }

      // Only one composer menu may be open at a time, across both controls.
      const menuCoordinator = { ownerId: null, close: null, listeners: new Set() }
      const registerMenu = (listener) => {
        menuCoordinator.listeners.add(listener)
        return () => menuCoordinator.listeners.delete(listener)
      }
      const claimMenu = (id, close) => {
        if (menuCoordinator.ownerId && menuCoordinator.ownerId !== id) menuCoordinator.close?.()
        menuCoordinator.ownerId = id
        menuCoordinator.close = close
        for (const listener of menuCoordinator.listeners) if (listener !== close) listener()
      }
      const releaseMenu = (id) => {
        if (menuCoordinator.ownerId === id) {
          menuCoordinator.ownerId = null
          menuCoordinator.close = null
        }
      }

      function useMenu({ id, width, sessionId, itemCount }) {
        const triggerRef = useRef(null)
        const menuRef = useRef(null)
        const [isOpen, setOpen] = useState(false)
        const [placement, setPlacement] = useState(null)
        const close = useCallback(() => setOpen(false), [])

        const place = useCallback(() => {
          const node = triggerRef.current
          if (!node) return
          const rect = node.getBoundingClientRect()
          const viewportWidth = globalThis.innerWidth || document.documentElement?.clientWidth || 1024
          const viewportHeight = globalThis.innerHeight || document.documentElement?.clientHeight || 768
          const safe = 8
          const gap = 6
          const actualWidth = Math.max(160, Math.min(width, viewportWidth - safe * 2))
          const left = Math.max(safe, Math.min(rect.left, viewportWidth - actualWidth - safe))
          const estimated = menuRef.current?.offsetHeight || 64 + itemCount * 54
          const above = rect.top - gap - safe
          const below = viewportHeight - rect.bottom - gap - safe
          const upward = above >= below
          const available = Math.max(1, Math.min(upward ? above : below, viewportHeight - safe * 2))
          const maxHeight = Math.max(1, Math.min(estimated, available))
          const next = upward
            ? { side: 'top', left, bottom: Math.max(safe, viewportHeight - rect.top + gap), width: actualWidth, maxHeight }
            : { side: 'bottom', left, top: Math.max(safe, Math.min(rect.bottom + gap, viewportHeight - safe - 1)), width: actualWidth, maxHeight }
          setPlacement((previous) => {
            if (previous && Object.keys(next).every((key) => previous[key] === next[key])) return previous
            return next
          })
        }, [width, itemCount])

        useEffect(() => {
          if (!isOpen) { releaseMenu(id); return undefined }
          place()
          claimMenu(id, close)
          const onKey = (event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              setOpen(false)
              triggerRef.current?.focus?.()
            }
          }
          const onPointer = (event) => {
            if (menuRef.current?.contains?.(event.target)) return
            if (triggerRef.current?.contains?.(event.target)) return
            setOpen(false)
          }
          const onScroll = (event) => {
            if (menuRef.current?.contains?.(event.target)) return
            setOpen(false)
          }
          const onResize = () => place()
          const observer = typeof globalThis.ResizeObserver === 'function'
            ? new globalThis.ResizeObserver(() => place())
            : null
          if (observer && triggerRef.current) {
            observer.observe(triggerRef.current)
            if (triggerRef.current.parentElement) observer.observe(triggerRef.current.parentElement)
          }
          document.addEventListener('keydown', onKey, true)
          document.addEventListener('mousedown', onPointer, true)
          globalThis.addEventListener?.('resize', onResize)
          globalThis.addEventListener?.('scroll', onScroll, true)
          const unregister = registerMenu(close)
          return () => {
            document.removeEventListener('keydown', onKey, true)
            document.removeEventListener('mousedown', onPointer, true)
            globalThis.removeEventListener?.('resize', onResize)
            globalThis.removeEventListener?.('scroll', onScroll, true)
            observer?.disconnect()
            unregister()
            releaseMenu(id)
          }
        }, [isOpen, place, close, id])

        useLayoutEffect(() => { if (isOpen) place() }, [isOpen, place])

        useEffect(() => { setOpen(false) }, [sessionId])

        const toggle = useCallback(() => {
          if (isOpen) { setOpen(false); return }
          place()
          setOpen(true)
        }, [isOpen, place])

        const onMenuKeyDown = useCallback((event) => {
          const buttons = [...(menuRef.current?.querySelectorAll?.('button:not([disabled])') ?? [])]
          if (buttons.length === 0) return
          const index = buttons.indexOf(document.activeElement)
          if (event.key === 'ArrowDown') { event.preventDefault(); buttons[(index + 1) % buttons.length]?.focus() }
          else if (event.key === 'ArrowUp') { event.preventDefault(); buttons[(index - 1 + buttons.length) % buttons.length]?.focus() }
          else if (event.key === 'Home') { event.preventDefault(); buttons[0]?.focus() }
          else if (event.key === 'End') { event.preventDefault(); buttons[buttons.length - 1]?.focus() }
        }, [])

        return { isOpen, placement, triggerRef, menuRef, toggle, close, onMenuKeyDown }
      }

      function menuItem(id, current, choose, titleKey, descKey, disabled) {
        return h('button', {
          key: id, type: 'button', role: 'menuitemradio', 'aria-checked': id === current,
          'aria-disabled': disabled === true ? 'true' : undefined,
          className: 'dem-item', 'data-selected': id === current ? 'true' : 'false',
          disabled: disabled === true, onClick: () => choose(id),
        },
          h('span', { className: 'dem-item-icon' }, h(Icon, { name: id })),
          h('span', {},
            h('span', { className: 'dem-item-title' }, translate(titleKey)),
            h('span', { className: 'dem-item-desc' }, translate(descKey)),
          ),
        )
      }

      function AutonomyControl(props) {
        const sessionId = props.sessionId
        const [state, setState, refresh] = useStateFor(sessionId)
        const menu = useMenu({ id: 'autonomy', width: 340, sessionId, itemCount: AUTONOMY_IDS.length })
        const current = state?.autonomy ?? 'your-call'
        const menuId = 'dem-autonomy-menu'
        const choose = async (id) => {
          menu.close()
          const previous = state
          setState({ ...state, autonomy: id })
          const value = await rpcCall('set-autonomy', { sessionId, autonomy: id })
          if (!value) { setState(previous); await refresh() }
        }
        const menuBody = menu.isOpen && menu.placement
          ? h('div', {
            ref: menu.menuRef,
            className: 'dem-menu',
            id: menuId,
            role: 'menu',
            'aria-label': translate('amenu.title'),
            style: menu.placement,
            onKeyDown: menu.onMenuKeyDown,
            'data-dsh-execution-mode': 'autonomy-menu',
          },
            h('div', { className: 'dem-menu-head' }, translate('amenu.title')),
            state?.inherited ? h('div', { className: 'dem-hint' }, translate('amenu.inherited')) : null,
            lastRpcError ? h('div', { className: 'dem-hint dem-error' }, translate('menu.noRpc')) : null,
            AUTONOMY_IDS.map((id) => menuItem(id, current, choose, `autonomy.${id}`, `desc.${id}`, state?.inherited)),
          )
          : null
        return h(React.Fragment, {},
          h('button', {
            ref: menu.triggerRef,
            type: 'button', className: 'dem-trigger', 'data-autonomy': current,
            'aria-haspopup': 'menu', 'aria-expanded': menu.isOpen ? 'true' : 'false', 'aria-controls': menuId,
            title: translate('amenu.title'), onClick: menu.toggle,
          }, h('span', { className: 'dem-trigger-icon' }, h(Icon, { name: current })), translate(`autonomy.${current}`)),
          menuBody ? ReactDOM.createPortal(menuBody, document.body) : null,
        )
      }

      function ReportingControl(props) {
        const sessionId = props.sessionId
        const [state, setState, refresh] = useStateFor(sessionId)
        const menu = useMenu({ id: 'reporting', width: 260, sessionId, itemCount: REPORT_IDS.length })
        const current = state?.reporting ?? 'quiet'
        const menuId = 'dem-reporting-menu'
        const choose = async (id) => {
          menu.close()
          const previous = state
          setState({ ...state, reporting: id })
          const value = await rpcCall('set-reporting', { sessionId, reporting: id })
          if (!value) { setState(previous); await refresh() }
        }
        const menuBody = menu.isOpen && menu.placement
          ? h('div', {
            ref: menu.menuRef,
            className: 'dem-menu',
            id: menuId,
            role: 'menu',
            'aria-label': translate('rmenu.title'),
            style: menu.placement,
            onKeyDown: menu.onMenuKeyDown,
            'data-dsh-execution-mode': 'reporting-menu',
          },
            h('div', { className: 'dem-menu-head' }, translate('rmenu.title')),
            state?.inherited ? h('div', { className: 'dem-hint' }, translate('rmenu.inherited')) : null,
            REPORT_IDS.map((id) => menuItem(id, current, choose, `reporting.${id}`, `desc.${id}`, state?.inherited)),
          )
          : null
        return h(React.Fragment, {},
          h('button', {
            ref: menu.triggerRef,
            type: 'button', className: 'dem-trigger', 'data-reporting': current,
            'aria-haspopup': 'menu', 'aria-expanded': menu.isOpen ? 'true' : 'false', 'aria-controls': menuId,
            title: translate('rmenu.title'), onClick: menu.toggle,
          }, h('span', { className: 'dem-trigger-icon' }, h(Icon, { name: current })), translate(`reporting.${current}`)),
          menuBody ? ReactDOM.createPortal(menuBody, document.body) : null,
        )
      }

      function Toggle({ label, checked, onChange }) {
        return h('label', { className: 'dem-check' },
          h('input', { type: 'checkbox', checked: checked === true, onChange: (event) => onChange(event.target.checked) }), label)
      }

      function SettingsSection() {
        const [settings, setSettings] = useState(null)
        const [diagnostics, setDiagnostics] = useState(null)
        const [saved, setSaved] = useState(false)
        const [saveError, setSaveError] = useState('')
        const mountedRef = useRef(true)
        const load = useCallback(async () => {
          rpcCall('client-ready', {})
          const [s, d] = await Promise.all([rpcCall('settings', {}), rpcCall('diagnostics', { limit: 30 })])
          if (!mountedRef.current) return
          if (s) setSettings({ ...s, retryText: String(s.noProgressRetryLimit ?? 3) })
          if (d) setDiagnostics(d)
        }, [])
        useEffect(() => {
          mountedRef.current = true
          load()
          return () => { mountedRef.current = false }
        }, [load])
        const patch = (values) => { setSettings((previous) => ({ ...previous, ...values })); setSaved(false); setSaveError('') }
        const save = async () => {
          const payload = { ...settings, noProgressRetryLimit: Number(settings.retryText) }
          delete payload.retryText
          delete payload.autonomies
          delete payload.reportings
          delete payload.settingsVersion
          const value = await rpcCall('save-settings', { settings: payload })
          if (!mountedRef.current) return
          if (value?.persisted === false) setSaveError(value.writeError || 'persist-failed')
          else if (value) setSaved(true)
          await load()
        }
        const ledger = diagnostics?.ledger ?? {}
        const effect = diagnostics?.effect ?? {}
        const checks = [
          ['host', true],
          ['client', effect.clientSeenAt > 0],
          ['rpc', effect.rpcCalls > 0],
          ['prompt', Object.keys(effect.promptSectionsSeen ?? {}).length > 0],
          ['tool', effect.toolRegistered === true],
          ['events', effect.toolsResultSeen > 0],
          ['persist', effect.persistenceOk !== false],
        ]
        return h('div', { className: 'dem-set' },
          h('p', { className: 'dem-set-desc' }, translate('settings.desc')),
          h('p', { className: 'dem-set-desc' }, translate('settings.notice')),
          settings ? h('section', { className: 'dem-card' },
            h('h3', { className: 'dem-card-title' }, translate('settings.title')),
            h('div', { className: 'dem-row' },
              h('div', {}, h('div', { className: 'dem-row-label' }, translate('settings.defaultAutonomy'))),
              h('select', { className: 'dem-control', value: settings.defaultAutonomy, onChange: (event) => patch({ defaultAutonomy: event.target.value }) },
                AUTONOMY_IDS.map((id) => h('option', { key: id, value: id }, translate(`autonomy.${id}`))))),
            h('div', { className: 'dem-row' },
              h('div', {}, h('div', { className: 'dem-row-label' }, translate('settings.defaultReporting'))),
              h('select', { className: 'dem-control', value: settings.defaultReporting, onChange: (event) => patch({ defaultReporting: event.target.value }) },
                REPORT_IDS.map((id) => h('option', { key: id, value: id }, translate(`reporting.${id}`))))),
            h('div', { className: 'dem-checks' }, [
              ['autoOrdinaryDecisions', 'settings.autoOrdinary'],
              ['recordImportantDecisions', 'settings.recordDecisions'],
              ['assumeForNonCritical', 'settings.assumptions'],
              ['continueAfterBlocker', 'settings.continueBlocker'],
              ['activeErrorRecovery', 'settings.recovery'],
            ].map(([key, label]) => h(Toggle, { key, label: translate(label), checked: settings[key], onChange: (value) => patch({ [key]: value }) }))),
            h('div', { className: 'dem-row' },
              h('div', {}, h('div', { className: 'dem-row-label' }, translate('settings.retryLimit'))),
              h('input', { className: 'dem-control', type: 'number', min: 1, max: 10, value: settings.retryText, onChange: (event) => patch({ retryText: event.target.value }) })),
          ) : h('p', { className: 'dem-set-desc' }, translate(lastRpcError ? 'settings.failed' : 'settings.loading')),
          h('section', { className: 'dem-card' },
            h('h3', { className: 'dem-card-title' }, translate('settings.recordView')),
            h('div', { className: 'dem-row-hint' }, checks.map(([key, ok]) => `${key}:${ok ? translate('settings.effectOn') : translate('settings.effectOff')}`).join(' · ')),
            h('div', { className: 'dem-row' },
              h('div', { className: 'dem-row-hint' }, translate('settings.ledgerStats', { decisions: ledger.decisions?.length ?? 0, blockers: ledger.blockers?.length ?? 0 })),
              h('button', { type: 'button', className: 'dem-btn', onClick: load }, translate('settings.refresh'))),
            h('div', { className: 'dem-log' },
              (ledger.decisions ?? []).length > 0
                ? ledger.decisions.slice(-20).reverse().map((entry) => h('div', { key: entry.id, className: 'dem-log-row' },
                  h('span', { className: 'dem-log-cell' }, new Date(entry.at).toLocaleTimeString()),
                  h('span', { className: 'dem-log-cell' }, entry.source),
                  h('span', { className: 'dem-log-cell' }, String(entry.choice ?? entry.question ?? '')),
                  h('span', { className: 'dem-log-cell' }, entry.status)))
                : h('div', { className: 'dem-log-empty' }, translate('settings.empty'))),
          ),
          settings ? h('div', { className: 'dem-actions' },
            h('button', { type: 'button', className: 'dem-btn', 'data-primary': 'true', onClick: save }, translate('settings.save')),
            saved ? h('span', { className: 'dem-flash' }, translate('settings.saved')) : null,
            saveError ? h('span', { className: 'dem-error' }, translate('settings.saveFailed', { error: saveError })) : null) : null,
        )
      }

      return { AutonomyControl, ReportingControl, SettingsSection, translate }
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }), 'execution-mode: dictionaries')
        ctx.effect(() => {
          const style = document.createElement('style')
          style.dataset.plugin = 'dsh-execution-mode'
          style.textContent = CSS
          document.head.appendChild(style)
          return () => style.remove()
        }, 'execution-mode: styles')
        const client = createClient(ctx)
        ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
          name: 'conversation.input.left', id: 'execution-autonomy', order: 41, locale: NS,
        }, client.AutonomyControl))
        ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
          name: 'conversation.input.left', id: 'execution-reporting', order: 42, locale: NS,
        }, client.ReportingControl))
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section', id: 'execution-mode', order: 22, locale: NS,
          label: () => client.translate('settings.nav'),
        }, client.SettingsSection))
      },
    }
  },
})
