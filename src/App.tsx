import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity, ArrowDown, ArrowDownToLine, ArrowLeftRight, ArrowUpRight, Check, ChevronDown,
  ChevronRight, Circle, CircleHelp, Code2, Copy, FileCode2, FileJson2,
  Folder, FolderOpen, Globe2, HardDrive, Layers3, List, LockKeyhole, MoreHorizontal,
  Network, PanelLeftClose, Play, Plus, Radio, Search, Settings2, ShieldCheck,
  SlidersHorizontal, Square, Star, Terminal, Trash2, X, Zap,
} from 'lucide-react'
import type { Flow, Log, Message, ProxyState, Settings } from './types'
import { bytes, contentKind, decodeBody, duration, elapsed, hexBody, prettyBody, time, toCurl } from './utils'
import { demoFlows } from './demo'
import { CaptureOptions, LocalGuide, ModeSwitch } from './CaptureOptions'
import NativeOptions from './NativeOptions'
import RequestTable from './RequestTable'

const api = window.desktop
type Modal = 'settings' | 'certificate' | 'connect' | null
type Detail = 'overview' | 'headers' | 'body' | 'timing'
const initialState: ProxyState = { status: 'stopped', port: 8080, error: null, executable: '' }

function JsonCode({ text }: { text: string }) {
  return <div className="code-lines">{text.split('\n').map((line, index) =>
    <div className="code-line" key={index}><span className="line-number">{index + 1}</span><code>{
      line.split(/("(?:\\.|[^"\\])*"(?=\s*:)|"(?:\\.|[^"\\])*"|\b(?:true|false|null)\b|\b\d+(?:\.\d+)?\b)/g).map((part, i) =>
        <span key={i} className={/^"/.test(part) ? /:\s*$/.test(line.slice(line.indexOf(part) + part.length)) || line.trimStart().startsWith(part + ':') ? 'syntax-key' : 'syntax-string' : /^(true|false|null|\d)/.test(part) ? 'syntax-number' : ''}>{part}</span>)
    }</code></div>,
  )}</div>
}

function captureLabel(status: ProxyState['status']) {
  return status === 'starting' ? '正在启动…' : status === 'stopping' ? '正在停止…' : status === 'running' ? '停止抓包' : '开始抓包'
}

function Empty({ state, disabled, onStart, onDemo }: {
  state: ProxyState; disabled: boolean; onStart: () => void; onDemo: () => void
}) {
  const running = state.status === 'running'
  const transitioning = state.status === 'starting' || state.status === 'stopping'
  return <div className="empty-state">
    <h2>{running ? '等待请求' : transitioning ? '正在连接引擎' : '尚无请求'}</h2>
    <p>{running ? '抓包正在运行，等待应用发出请求。' : transitioning ? captureLabel(state.status) : state.error ? '引擎启动失败，请检查设置或查看代理日志。' : <>选择抓包方式后启动。<br />本地应用程序模式无需设置代理。</>}</p>
    <button className="primary" disabled={disabled} onClick={onStart}>{running ? <Square size={13} fill="currentColor" /> : <Play size={15} fill="currentColor" />} {captureLabel(state.status)}</button>
    <button className="text-button" disabled={disabled || running} onClick={onDemo}>打开示例会话</button>
  </div>
}

function Inspector({ flow, onCopy, starred, onStar, onClose }: {
  flow: Flow | undefined; onCopy: (text: string, label?: string) => void; starred: boolean; onStar: () => void; onClose: () => void
}) {
  const [side, setSide] = useState<'request' | 'response'>('response')
  const [tab, setTab] = useState<Detail>('body')
  const [format, setFormat] = useState<'pretty' | 'raw' | 'hex'>('pretty')
  const message = flow?.[side]
  const bodyText = message ? format === 'hex' ? hexBody(message) : format === 'pretty' ? prettyBody(message) : decodeBody(message) : ''
  return <aside className="inspector">
    <div className="inspector-heading"><span><Code2 size={16} /> 请求详情</span><div>
      <button className={`icon-button ${starred ? 'is-starred' : ''}`} title="收藏请求" disabled={!flow} onClick={onStar}><Star size={15} fill={starred ? 'currentColor' : 'none'} /></button>
      <button className="icon-button" title="关闭详情" onClick={onClose}><X size={16} /></button>
    </div></div>
    {!flow ? <div className="inspector-empty"><ArrowLeftRight size={32} strokeWidth={1.3} /><h3>请求检查器</h3><p>选择一条请求，查看报文头、正文与耗时。</p></div> : <>
      <div className="inspector-url">
        <div className="request-meta"><span className={`method method-${flow.request.method.toLowerCase()}`}>{flow.request.method}</span><span className="protocol"><LockKeyhole size={11} /> {flow.request.scheme.toUpperCase()}</span><span>{flow.request.httpVersion}</span></div>
        <div className="url-text">{flow.request.url}</div>
        <div className="url-actions"><span className={`status-text ${flow.error || (flow.response?.statusCode || 0) >= 400 ? 'danger-text' : ''}`}><span className="tiny-dot" />{flow.error ? '请求失败' : flow.response ? `${flow.response.statusCode} ${flow.response.reason}` : '等待响应…'}</span><button className="text-button" onClick={() => onCopy(toCurl(flow), 'cURL 已复制（Bash / zsh 格式）')}><Copy size={12} /> 复制 cURL</button></div>
      </div>
      <div className="message-switch"><button className={side === 'request' ? 'active' : ''} onClick={() => setSide('request')}>请求</button><button className={side === 'response' ? 'active' : ''} onClick={() => setSide('response')}>响应{flow.response && <i />}</button></div>
      <div className="detail-tabs">{([['overview', '概览'], ['headers', '报文头'], ['body', '正文'], ['timing', '耗时']] as [Detail, string][]).map(([value, label]) => <button key={value} className={tab === value ? 'active' : ''} onClick={() => setTab(value)}>{label}{value === 'headers' && message && <span>{message.headers.length}</span>}</button>)}</div>
      <div className="detail-content">
        {tab === 'overview' && <div className="overview">
          <div className="section-label">基本信息</div>
          {[
            ['请求地址', flow.request.url], ['请求方法', flow.request.method],
            ['状态', flow.error || (flow.response ? `${flow.response.statusCode} ${flow.response.reason}` : '等待响应')],
            ['协议', flow.request.httpVersion], ['开始时间', new Date(flow.request.timestampStart * 1000).toLocaleString()],
            ['总耗时', flow.response ? elapsed(duration(flow)) : '—'],
            ['请求正文', bytes(flow.request.bodySize)], ['响应正文', bytes(flow.response?.bodySize || 0)],
            ['客户端', flow.client || '—'], ['远程地址', flow.server || '—'],
          ].map(([key, value]) => <div className="overview-row" key={key}><span>{key}</span><code>{value}</code></div>)}
          {flow.error && <div className="notice error-notice">{flow.error}</div>}
        </div>}
        {tab === 'headers' && <div className="headers-view"><div className="section-title"><span>{side === 'response' ? '响应报文头' : '请求报文头'}</span><button className="icon-button" title="复制报文头" disabled={!message?.headers.length} onClick={() => onCopy((message?.headers || []).map(([k, v]) => `${k}: ${v}`).join('\n'))}><Copy size={13} /></button></div>{message ? message.headers.length ? <table className="headers-table" aria-label={side === 'response' ? '响应报文头' : '请求报文头'}>
          <colgroup><col className="header-name-column" /><col /></colgroup>
          <thead><tr><th scope="col">名称</th><th scope="col">值</th></tr></thead>
          <tbody>{message.headers.map(([key, value], i) => <tr className="header-entry" key={i}><th scope="row"><code>{key}</code></th><td><code>{value}</code></td></tr>)}</tbody>
        </table> : <div className="muted-note">此报文没有报文头。</div> : <div className="muted-note">尚未收到响应。</div>}</div>}
        {tab === 'body' && <>
          <div className="body-toolbar"><div className="format-switch">{(['pretty', 'raw', 'hex'] as const).map(value => <button key={value} className={format === value ? 'active' : ''} onClick={() => setFormat(value)}>{value === 'pretty' ? '格式化' : value === 'raw' ? '原始' : '十六进制'}</button>)}</div><div><span>{message?.contentType.includes('json') ? <><FileJson2 size={12} /> JSON</> : (message?.contentType.split(';')[0].split('/').pop() || '文本')}</span><button className="icon-button" title="复制正文" disabled={!message?.body} onClick={() => onCopy(bodyText)}><Copy size={13} /></button></div></div>
          {message?.truncated && <div className="notice">正文预览已截断至 256 KiB。</div>}
          {message && message.body ? <div className="body-code">{format === 'pretty' ? <JsonCode text={bodyText} /> : <pre>{bodyText}</pre>}</div> : <div className="body-empty"><FileCode2 size={28} strokeWidth={1.3} /><span>{message ? message.streamed ? '此正文已流式转发，未保留预览。' : '此报文没有正文' : flow.error || '等待服务器响应'}</span></div>}
          <div className="body-footer"><span>{bytes(message?.bodySize || 0)}</span><span>UTF-8 <span className="footer-divider">/</span> {message?.httpVersion || '—'}</span></div>
        </>}
        {tab === 'timing' && <div className="timing-view"><div className="section-label">请求耗时</div><div className="timing-total">{flow.response ? elapsed(duration(flow)) : '—'}<span>总耗时</span></div>{(() => {
          const request = flow.request
          const response = flow.response
          const send = Math.max(0, ((request.timestampEnd || request.timestampStart) - request.timestampStart) * 1000)
          const wait = response ? Math.max(0, (response.timestampStart - (request.timestampEnd || request.timestampStart)) * 1000) : 0
          const receive = response?.timestampEnd ? Math.max(0, (response.timestampEnd - response.timestampStart) * 1000) : 0
          return ([['发送请求', send, 'send'], ['等待响应 (TTFB)', wait, 'wait'], ['接收响应', receive, 'receive']] as [string, number, string][]).map(([label, value, kind]) => <div className="timing-row" key={kind}><div><span>{label}</span><code>{elapsed(value)}</code></div><div className="timing-track"><span className={kind} style={{ width: `${Math.max(1, value / Math.max(duration(flow), 1) * 100)}%` }} /></div></div>)
        })()}<div className="notice">耗时来自 mitmproxy 的报文时间戳，不含独立的 DNS 与 TLS 阶段。</div></div>}
      </div>
    </>}
  </aside>
}

export default function App() {
  const [flows, setFlows] = useState<Flow[]>([])
  const [state, setState] = useState<ProxyState>(initialState)
  const [logs, setLogs] = useState<Log[]>([])
  const [settings, setSettings] = useState<Settings>({ port: 8080, executable: '', captureProxy: false, captureLocal: true, localTargets: '', upstreamEnabled: false, upstreamUrl: 'http://127.0.0.1:7890', listenHost: '127.0.0.1', extraModes: [], nativeOptions: {} })
  const [settingsTab, setSettingsTab] = useState<'capture' | 'native'>('capture')
  const [draft, setDraft] = useState<Settings>(settings)
  const [demo, setDemo] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [host, setHost] = useState<string | null>(null)
  const [scope, setScope] = useState('all')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [view, setView] = useState<'structure' | 'sequence'>('structure')
  const [starred, setStarred] = useState<Set<string>>(new Set())
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [modal, setModal] = useState<Modal>(null)
  const [toast, setToast] = useState('')
  const [busy, setBusy] = useState(false)
  const [menu, setMenu] = useState(false)
  const [showLogs, setShowLogs] = useState(false)
  const [showInspector, setShowInspector] = useState(true)
  const [requestRatio, setRequestRatio] = useState(() => {
    try {
      const saved = Number(localStorage.getItem('mitm-desktop:request-split-ratio'))
      return Number.isFinite(saved) && saved >= 0.15 && saved <= 0.85 ? saved : 0.5
    } catch { return 0.5 }
  })
  const [newestFirst, setNewestFirst] = useState(false)
  const [sortByDuration, setSortByDuration] = useState(false)
  const [sessionName, setSessionName] = useState('未命名会话')
  const searchRef = useRef<HTMLInputElement>(null)
  const splitRef = useRef<HTMLDivElement>(null)
  const demoRef = useRef(false)
  const notify = useCallback((text: string) => setToast(text), [])
  const resetFilters = () => { setHost(null); setScope('all'); setFilter('all'); setQuery('') }
  const loadDemo = useCallback(() => {
    if (state.status === 'running' || state.status === 'starting') { notify('请先停止代理，再浏览示例会话。'); return }
    const items = demoFlows()
    setModal(null); setMenu(false)
    demoRef.current = true
    setDemo(true); setFlows(items); setSelected(items[0].id); setSessionName('Acme · 示例会话')
    setHost(null); setScope('all'); setFilter('all'); setQuery(''); setStarred(new Set())
  }, [state.status, notify])
  const exitDemo = async () => {
    demoRef.current = false; setDemo(false)
    if (api) { const snapshot = await api.snapshot(); setFlows(snapshot.flows); setState(snapshot.state) } else setFlows([])
    setSelected(null); setSessionName('未命名会话'); resetFilters(); setStarred(new Set())
  }

  useEffect(() => {
    if (!api) { loadDemo(); return }
    let active = true
    const offFlow = api.onFlow(flow => {
      if (demoRef.current) return
      setFlows(current => {
        const index = current.findIndex(item => item.id === flow.id)
        if (index >= 0) { const next = [...current]; next[index] = flow; return next }
        return [...current, flow]
      })
    })
    const offState = api.onState(next => { setState(next); if (next.error) notify(next.error) })
    const offLog = api.onLog(log => setLogs(current => [...current.slice(-99), log]))
    Promise.all([api.snapshot(), api.settings()]).then(([snapshot, saved]) => {
      if (!active) return
      setState(snapshot.state); setFlows(snapshot.flows); setLogs(snapshot.logs); setSettings(saved); setDraft(saved)
    }).catch(error => notify(String(error)))
    return () => { active = false; offFlow(); offState(); offLog() }
    // Subscribe once; callbacks read the current demo flag from the ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(''), 4500); return () => clearTimeout(timer) }, [toast])
  useEffect(() => {
    try { localStorage.setItem('mitm-desktop:request-split-ratio', String(requestRatio)) } catch { /* optional layout preference */ }
  }, [requestRatio])
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setModal(null); setMenu(false) }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); searchRef.current?.focus() }
    }
    document.addEventListener('keydown', listener)
    return () => document.removeEventListener('keydown', listener)
  }, [])
  const run = async (action: () => Promise<unknown>) => {
    if (busy) return
    setBusy(true)
    try { await action() } catch (error) { notify(error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': Error: /, '') : String(error)) }
    finally { setBusy(false) }
  }
  const toggle = () => run(async () => {
    if (!api) { notify('浏览器当前为界面预览。请通过 npm run dev 启动桌面应用以使用真实代理。'); return }
    if (demo) await exitDemo()
    if (state.status === 'running') await api.stop()
    else { await api.start(); setSessionName('实时抓包会话') }
  })
  const openModal = (value: Modal) => { setDraft(settings); setSettingsTab('capture'); setModal(value); setMenu(false) }
  const changeMode = (key: 'captureProxy' | 'captureLocal') => run(async () => {
    const next = { ...settings, [key]: !settings[key] }
    if (api) setSettings(await api.saveSettings(next))
    else setSettings(next)
  })
  const fileAction = (action: 'open' | 'save' | 'export') => run(async () => {
    setMenu(false)
    if (!api) { notify('请在桌面应用中打开、保存或导出会话。'); return }
    if (action === 'open') {
      if (state.status !== 'stopped' && state.status !== 'error') throw new Error('请先停止代理，再打开会话。')
      const result = await api.openSession()
      if (result) {
        demoRef.current = false; setDemo(false); setFlows(result.flows); setSelected(result.flows[0]?.id || null)
        setSessionName(result.name); resetFilters(); setStarred(new Set())
      }
    } else {
      if (demo) throw new Error('示例数据仅供浏览；请退出示例后保存真实抓包会话。')
      const ids = visible.map(flow => flow.id)
      const path = await (action === 'save' ? api.saveSession(ids) : api.exportHar(ids))
      if (path) notify(`已${action === 'save' ? '保存会话' : '导出 HAR'}：${path}`)
    }
  })
  useEffect(() => {
    if (!api) return
    return api.onMenu(action => {
      if (['open', 'save', 'export'].includes(action)) fileAction(action as 'open' | 'save' | 'export')
      else if (action === 'toggle') toggle()
      else if (action === 'settings' || action === 'certificate') openModal(action)
    })
  })
  const copy = async (text: string, label = '已复制到剪贴板') => {
    try { await navigator.clipboard.writeText(text); notify(label) } catch { notify('剪贴板不可用，请手动选择并复制。') }
  }
  const clear = () => run(async () => {
    if (!demo) await api?.clear()
    setFlows([]); setSelected(null); setStarred(new Set()); resetFilters()
    notify('会话已清空')
  })

  const hosts = useMemo(() => {
    const groups = new Map<string, Flow[]>()
    flows.forEach(flow => groups.set(flow.request.host, [...(groups.get(flow.request.host) || []), flow]))
    return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))
  }, [flows])
  const errors = flows.filter(flow => flow.error || (flow.response?.statusCode || 0) >= 400).length
  const visible = useMemo(() => {
    const search = query.trim().toLowerCase()
    const filtered = flows.filter(flow => {
      if (host && flow.request.host !== host) return false
      if (scope === 'errors' && !flow.error && (flow.response?.statusCode || 0) < 400) return false
      if (scope === 'starred' && !starred.has(flow.id)) return false
      if (filter === 'json' && contentKind(flow) !== 'JSON') return false
      if (filter === 'document' && contentKind(flow) !== 'HTML') return false
      if (filter === 'assets' && !['JS', 'CSS', 'Image', 'Font'].includes(contentKind(flow))) return false
      return !search || `${flow.request.method} ${flow.request.url} ${flow.response?.statusCode || ''}`.toLowerCase().includes(search)
    })
    if (sortByDuration) return [...filtered].sort((a, b) => duration(b) - duration(a))
    return newestFirst ? [...filtered].reverse() : filtered
  }, [flows, host, scope, starred, query, filter, newestFirst, sortByDuration])
  const selectedFlow = flows.find(flow => flow.id === selected)
  const running = state.status === 'running'
  const transitioning = state.status === 'starting' || state.status === 'stopping'
  const selectFlow = (flow: Flow) => { setSelected(flow.id); setShowInspector(true) }
  const captureDescription = [
    settings.captureLocal ? '本地应用程序（无需代理）' : '',
    settings.captureProxy ? `代理 ${settings.listenHost}:${settings.port}` : '',
    ...settings.extraModes,
  ].filter(Boolean).join(' + ') || '未启用抓包方式'

  return <div className={`app ${api ? `desktop-chrome platform-${api.platform}` : ''}`}>
    <header className="app-header">
      <div className="brand"><div className="brand-mark"><Activity size={22} strokeWidth={2.1} /></div><span>mitm<span className="brand-light">desktop</span><i>BETA</i></span></div>
      <nav className="app-menu">
        <div className="menu-wrap"><button onClick={() => setMenu(!menu)}>文件 <ChevronDown size={11} /></button>{menu && <><div className="menu-backdrop" onClick={() => setMenu(false)} /><div className="dropdown"><button onClick={() => fileAction('open')}><FolderOpen size={15} /> 打开会话 <kbd>Ctrl O</kbd></button><button onClick={() => fileAction('save')}><HardDrive size={15} /> 保存会话 <kbd>Ctrl S</kbd></button><button onClick={() => fileAction('export')}><ArrowDownToLine size={15} /> 导出 HAR</button><hr /><button onClick={loadDemo}><Layers3 size={15} /> 浏览示例会话</button></div></>}</div>
        <button onClick={() => openModal('settings')}>代理</button><button onClick={() => openModal('certificate')}>证书</button><button onClick={() => openModal('connect')}>帮助</button>
      </nav>
      <div className="header-right"><span className={`engine-state ${running ? 'is-live' : state.status === 'error' ? 'is-error' : ''}`}><span className="tiny-dot" />{running ? '引擎运行中' : state.status === 'starting' ? '引擎启动中' : state.status === 'stopping' ? '引擎停止中' : state.status === 'error' ? '引擎异常' : '引擎待命'}</span><button className="icon-button" title="代理设置" onClick={() => openModal('settings')}><Settings2 size={17} /></button></div>
    </header>

    <div className="toolbar">
      <div className="toolbar-left"><button className={`capture-button ${running ? 'recording' : ''}`} disabled={busy || transitioning} onClick={toggle}>{running ? <Square size={12} fill="currentColor" /> : <Circle size={13} fill="currentColor" />}{state.status === 'starting' ? '正在启动…' : state.status === 'stopping' ? '正在停止…' : running ? '停止抓包' : '开始抓包'}<kbd>⌃ R</kbd></button><span className="separator" /><button className="tool-button" onClick={clear} disabled={!flows.length || busy} title="清空当前会话"><Trash2 size={16} /><span>清空</span></button><button className="tool-button" onClick={() => fileAction('save')} disabled={demo || !flows.length}><Folder size={16} /><span>保存会话</span></button><button className="tool-button" onClick={() => fileAction('export')} disabled={demo || !flows.length}><ArrowDownToLine size={16} /><span>导出</span></button></div>
      <div className="toolbar-right"><div className="capture-modes" title={running || transitioning ? '请先停止抓包，再切换模式' : '可同时启用两种抓包方式'}><ModeSwitch label="代理" checked={settings.captureProxy} disabled={busy || running || transitioning} onChange={() => changeMode('captureProxy')} /><ModeSwitch label="本地应用程序" checked={settings.captureLocal} disabled={busy || running || transitioning} onChange={() => changeMode('captureLocal')} /></div><button className="proxy-pill" onClick={() => openModal('settings')}><span className={`tiny-dot ${running ? 'live' : 'idle'}`} /><span>{settings.captureLocal ? (settings.localTargets || '全部本机应用') : `127.0.0.1:${settings.port}`}</span><ChevronDown size={12} /></button><button className="tool-button certificate-button" onClick={() => openModal('certificate')}><ShieldCheck size={16} /> HTTPS 设置 <ArrowUpRight size={12} /></button></div>
    </div>

    <div className="workspace">
      <aside className="sidebar">
        <div className="workspace-label">工作区 <span>本地工作区</span></div>
        <button className={`sidebar-item ${scope === 'all' && !host ? 'active' : ''}`} onClick={() => { setHost(null); setScope('all') }}><Layers3 size={17} /><span>全部请求</span><b>{flows.length}</b></button>
        <button className={`sidebar-item ${scope === 'starred' ? 'active' : ''}`} onClick={() => { setHost(null); setScope('starred') }}><Star size={17} /><span>收藏的请求</span>{starred.size > 0 && <b>{starred.size}</b>}</button>
        <button className={`sidebar-item ${scope === 'errors' ? 'active' : ''}`} onClick={() => { setHost(null); setScope('errors') }}><Zap size={17} /><span>错误与异常</span>{errors > 0 && <b className="error-count">{errors}</b>}</button>
        <div className="sidebar-divider" />
        <div className="host-heading"><span>{view === 'structure' ? '域名' : '时间序列'}</span><span>{view === 'structure' ? hosts.length : flows.length}</span><button className="icon-button" title={view === 'structure' ? '折叠所有域名' : '按时间排序'} onClick={() => view === 'structure' ? setCollapsed(collapsed.size === hosts.length ? new Set() : new Set(hosts.map(([name]) => name))) : setNewestFirst(!newestFirst)}>{view === 'structure' ? <MoreHorizontal size={16} /> : <ArrowDown size={14} />}</button></div>
        <div className="host-list">{!hosts.length && <p className="no-hosts">捕获的域名将显示在这里</p>}{view === 'structure' ? hosts.map(([name, items]) => <div className="host-group" key={name}>
          <div className={`host-row ${host === name ? 'selected' : ''}`}><button className="host-expand" title={collapsed.has(name) ? '展开域名' : '折叠域名'} onClick={() => setCollapsed(current => { const next = new Set(current); next.has(name) ? next.delete(name) : next.add(name); return next })}>{collapsed.has(name) ? <ChevronRight size={12} /> : <ChevronDown size={12} />}</button><button className="host-name" onClick={() => { setHost(name); setScope('all') }}><Globe2 size={14} /><span>{name}</span><b>{items.length}</b></button></div>
          {!collapsed.has(name) && <div className="host-paths">{[...new Set(items.map(flow => '/' + flow.request.path.split('?')[0].split('/').filter(Boolean)[0]))].slice(0, 5).map(part => <button key={part} onClick={() => { setHost(name); setScope('all'); setQuery(part === '/undefined' ? '/' : part) }}><Folder size={13} /><span>{part === '/undefined' ? '/' : part}</span></button>)}</div>}
        </div>) : visible.map(flow => <button className={`sequence-item ${selected === flow.id ? 'selected' : ''}`} key={flow.id} onClick={() => selectFlow(flow)}><span>{time(flow.request.timestampStart)}</span><code>{flow.request.method}</code><small>{flow.request.host}</small></button>)}</div>
        <div className="sidebar-bottom"><div className="engine-card"><div className="engine-icon"><Terminal size={17} /></div><div><strong>mitmproxy engine</strong><span>{running ? '代理已就绪 · 本地运行' : '开源内核 · 本地运行'}</span></div><span className={`tiny-dot ${running ? 'live' : 'idle'}`} /></div><button className="sidebar-help" onClick={() => openModal('connect')}><CircleHelp size={15} /> 连接你的第一个客户端 <ArrowUpRight size={13} /></button></div>
      </aside>

      <main className="main-workspace">
        <div className="session-bar"><div className="session-tab"><span className="tiny-dot" /><span>{sessionName}</span>{demo && <span className="demo-tag">示例</span>}</div><button className="icon-button" title="打开已有会话" onClick={() => fileAction('open')}><Plus size={16} /></button><div className="session-bar-right">{demo ? <button className="text-button" onClick={() => run(exitDemo)}>退出示例 <X size={12} /></button> : <span><LockKeyhole size={11} /> 流量仅保存在本机</span>}</div></div>
        {demo && <div className="demo-banner"><span><Layers3 size={13} /> 示例会话 · 当前显示模拟流量，可自由探索界面。</span><button onClick={() => run(exitDemo)}>连接真实流量 <ArrowUpRight size={12} /></button></div>}
        {settings.upstreamEnabled && <div className="upstream-route"><ArrowUpRight size={14} /><span>二级代理：</span><code>{settings.upstreamUrl}</code><button className="text-button" onClick={() => openModal('settings')}>设置</button></div>}
        <div ref={splitRef} className="workspace-content" style={{
          gridTemplateColumns: showInspector ? `minmax(0, ${requestRatio}fr) 5px minmax(0, ${1 - requestRatio}fr)` : 'minmax(0, 1fr)',
        }}>
          <section className="traffic-panel">
            <div className="traffic-heading"><div><h1>请求列表</h1><div className="breadcrumb">{host || (scope === 'starred' ? '收藏的请求' : scope === 'errors' ? '错误与异常' : '全部请求')}</div><span className={`activity-label ${running ? 'is-live' : ''}`}><span className="tiny-dot" />{demo ? '示例' : running ? '捕获中' : '已停止'}</span></div><button className="icon-button" title="显示代理日志" onClick={() => setShowLogs(!showLogs)}><Terminal size={16} /></button></div>
            <div className="list-controls"><div className="view-switch"><button title="域名结构视图" className={view === 'structure' ? 'active' : ''} onClick={() => setView('structure')}><Network size={14} /> 域名结构</button><button title="时间序列视图" className={view === 'sequence' ? 'active' : ''} onClick={() => setView('sequence')}><List size={15} /> 时间序列</button></div><div className="list-control-actions"><span>{visible.length} 条请求</span><button className="icon-button" title="代理设置" onClick={() => openModal('settings')}><SlidersHorizontal size={15} /></button>{!showInspector && <button className="icon-button" title="打开请求详情" onClick={() => setShowInspector(true)}><PanelLeftClose size={16} /></button>}</div></div>
            <div className="search-row"><div className="search-input"><Search size={15} /><input ref={searchRef} placeholder="搜索 URL、方法或状态码…" value={query} onChange={event => setQuery(event.target.value)} />{query ? <button title="清空搜索" onClick={() => setQuery('')}><X size={13} /></button> : <kbd>Ctrl K</kbd>}</div></div>
            <div className="filter-row">{[['all', '全部'], ['json', 'JSON 接口'], ['document', '文档'], ['assets', '静态资源']].map(([value, label]) => <button key={value} className={filter === value ? 'active' : ''} onClick={() => setFilter(value)}>{label}{value === 'all' && <span>{flows.length}</span>}</button>)}{(host || scope !== 'all' || query) && <button className="reset-filter" onClick={resetFilters}>重置 <X size={11} /></button>}</div>
            <div className="request-list">{!flows.length ? <Empty state={state} disabled={busy || transitioning} onStart={toggle} onDemo={loadDemo} /> : !visible.length ? <div className="no-results"><Search size={28} /><h3>没有匹配的请求</h3><p>尝试其他关键词或清除过滤条件。</p><button className="text-button" onClick={resetFilters}>清除过滤条件</button></div> : <RequestTable count={visible.length} sortByDuration={sortByDuration} onSort={() => setSortByDuration(!sortByDuration)}>{visible.map((flow, index) => <tr key={flow.id} className={`${selected === flow.id ? 'selected' : ''} ${flow.error ? 'failed-row' : ''}`} onClick={() => selectFlow(flow)} onKeyDown={event => { if (event.key === 'Enter') selectFlow(flow) }} tabIndex={0} aria-selected={selected === flow.id}>
              <td className="number-col">{starred.has(flow.id) ? <Star size={11} fill="currentColor" className="is-starred" /> : newestFirst ? visible.length - index : index + 1}</td><td><span className={`method method-${flow.request.method.toLowerCase()}`}>{flow.request.method}</span></td>
              <td className="request-name"><div><span title={flow.request.url}>{flow.request.path}</span>{flow.request.scheme === 'https' && <LockKeyhole size={10} />}</div><small>{flow.request.host}</small></td>
              <td><span className={`status-code ${flow.error || (flow.response?.statusCode || 0) >= 400 ? 'error' : (flow.response?.statusCode || 0) >= 300 ? 'redirect' : ''}`}>{flow.error ? 'ERR' : flow.response?.statusCode || '•••'}</span></td><td><span className={`content-type type-${contentKind(flow).toLowerCase()}`}>{contentKind(flow)}</span></td><td className="numeric">{flow.response ? bytes(flow.response.bodySize) : '—'}</td><td className="numeric">{flow.response ? elapsed(duration(flow)) : flow.error ? '—' : <span className="pending-dot">等待中</span>}</td>
            </tr>)}</RequestTable>}</div>
            <div className="list-footer"><span><span className={`tiny-dot ${running ? 'live' : 'idle'}`} />{demo ? '示例数据' : running ? '正在监听新请求' : '代理已停止'}</span><span>{host ? host : `${hosts.length} 个域名`} <span className="footer-divider">/</span> 全部保留 · {flows.length} 条</span></div>
          </section>
          {showInspector && <><div className="resize-handle" role="separator" aria-label="请求列表与详情分隔线"
            aria-orientation="vertical" aria-valuemin={15} aria-valuemax={85} aria-valuenow={Math.round(requestRatio * 100)}
            tabIndex={0} title="拖动调整列表与详情比例；双击恢复 1:1"
            onDoubleClick={() => setRequestRatio(0.5)}
            onKeyDown={event => {
              if (event.key === 'Home') { event.preventDefault(); setRequestRatio(0.5) }
              else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                event.preventDefault()
                setRequestRatio(value => Math.max(0.15, Math.min(0.85, value + (event.key === 'ArrowRight' ? 0.02 : -0.02))))
              }
            }}
            onPointerDown={event => {
            if (event.button !== 0) return
            event.preventDefault()
            event.currentTarget.setPointerCapture(event.pointerId)
            const target = event.currentTarget
            const move = (next: PointerEvent) => {
              const bounds = splitRef.current?.getBoundingClientRect()
              if (!bounds) return
              const available = bounds.width - 5
              if (available <= 0) return
              const minimum = Math.max(0.15, Math.min(0.5, 240 / available))
              setRequestRatio(Math.max(minimum, Math.min(1 - minimum, (next.clientX - bounds.left - 2.5) / available)))
            }
            const up = () => {
              target.removeEventListener('pointermove', move)
              target.removeEventListener('pointerup', up)
              target.removeEventListener('pointercancel', up)
              target.removeEventListener('lostpointercapture', up)
            }
            target.addEventListener('pointermove', move)
            target.addEventListener('pointerup', up, { once: true })
            target.addEventListener('pointercancel', up, { once: true })
            target.addEventListener('lostpointercapture', up, { once: true })
          }} /><Inspector flow={selectedFlow} onCopy={copy} starred={selected ? starred.has(selected) : false} onStar={() => { if (selected) setStarred(current => { const next = new Set(current); next.has(selected) ? next.delete(selected) : next.add(selected); return next }) }} onClose={() => setShowInspector(false)} /></>}
        </div>
        {showLogs && <div className="log-panel"><div><span><Terminal size={13} /> 代理日志</span><button className="icon-button" title="关闭日志" onClick={() => setShowLogs(false)}><X size={14} /></button></div><pre>{logs.length ? logs.map(log => `[${new Date(log.time).toLocaleTimeString()}] ${log.text}`).join('\n') : '暂无日志。启动代理后，诊断信息将显示在这里。'}</pre></div>}
      </main>
    </div>
    <footer className="statusbar"><span><span className={`tiny-dot ${running ? 'live' : 'idle'}`} />{demo ? '演示模式' : running ? '抓包运行中' : transitioning ? '正在连接引擎' : state.status === 'error' ? '引擎错误' : '引擎待命'}<span className="footer-divider">|</span><button onClick={() => openModal('connect')}>{captureDescription}</button></span><span><button onClick={() => setShowLogs(!showLogs)}><Terminal size={12} /> 日志 {logs.length > 0 && `(${logs.length})`}</button><span className="footer-divider">|</span><ShieldCheck size={12} /> Local first. Always.<span className="footer-divider">|</span>v0.1.0</span></footer>
    {toast && <div className="toast" role="status"><Check size={16} /><span>{toast}</span><button title="关闭提示" onClick={() => setToast('')}><X size={14} /></button></div>}
    {modal && <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setModal(null) }}><section className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><div className="modal-heading"><div className="modal-icon">{modal === 'settings' ? <Settings2 size={22} /> : modal === 'certificate' ? <ShieldCheck size={22} /> : <Network size={22} />}</div><button className="icon-button" title="关闭" onClick={() => setModal(null)}><X size={19} /></button></div><h2 id="modal-title">{modal === 'settings' ? '代理设置' : modal === 'certificate' ? '让 HTTPS 流量清晰可见' : '连接你的应用'}</h2>
      {modal === 'settings' ? <>
        <div className="settings-tabs" role="tablist" aria-label="设置分类"><button role="tab" aria-selected={settingsTab === 'capture'} onClick={() => setSettingsTab('capture')}>抓包 / 转发</button><button role="tab" aria-selected={settingsTab === 'native'} onClick={() => setSettingsTab('native')}>mitmproxy 原生选项 ({Object.keys(draft.nativeOptions).length})</button></div>
        {settingsTab === 'native' ? <NativeOptions settings={draft} onChange={setDraft} /> : <>
          <p>选择抓包方式。可以同时启用，停止抓包后可切换。</p>
          <CaptureOptions value={draft} onChange={setDraft} />
          {(draft.captureProxy || draft.extraModes.length > 0) && <label className="field-label">监听地址<input value={draft.listenHost} onChange={event => setDraft({ ...draft, listenHost: event.target.value })} placeholder="127.0.0.1" /></label>}
          {draft.captureProxy && <label className="field-label">代理端口<input type="number" min={1024} max={65535} value={draft.port} onChange={event => setDraft({ ...draft, port: Number(event.target.value) })} /></label>}
          <label className="field-label">附加抓包模式（每行一项）<textarea rows={2} value={draft.extraModes.join('\n')} onChange={event => setDraft({ ...draft, extraModes: event.target.value.split('\n').filter(Boolean) })} placeholder={'reverse:https://example.com@8082\nsocks5@1080'} /><small>支持当前引擎的 reverse、socks5、wireguard、dns、tun、transparent 等原生模式；端口通过 @ 指定。平台与权限要求由引擎检查。</small></label>
          <label className="field-label">mitmdump 可执行文件<span className="path-input"><input placeholder="自动检测系统安装位置" value={draft.executable} onChange={event => setDraft({ ...draft, executable: event.target.value })} /><button onClick={() => run(async () => { const path = await api?.pickExecutable(); if (path) setDraft(current => ({ ...current, executable: path })) })} title="选择可执行文件"><FolderOpen size={17} /></button></span></label>
          <div className="notice">本地应用程序模式无需设置代理；HTTPS 解密仍需安装本应用的 CA。官方本地抓包组件可能请求系统授权。</div>
        </>}
        <div className="modal-actions"><button className="secondary" onClick={() => setModal(null)}>取消</button><button className="primary" disabled={busy || running || transitioning} onClick={() => run(async () => {
        if (!api) { notify('浏览器预览不支持保存代理设置。'); return }
        const next = await api.saveSettings(draft); setSettings(next); setModal(null); notify('代理设置已保存')
      })}>保存设置</button></div>{running && <p className="danger-text small">请先停止抓包，再修改配置。</p>}</> : modal === 'certificate' ? <>
        <p>两种模式下 HTTPS 解密都需要信任 CA。此桌面应用的证书目录独立于 mitmweb，请安装这里生成的证书。</p>
        <ol className="guide-steps">
          <li><b>开始抓包</b><span>首次启动引擎会在应用数据目录生成专用证书。</span></li>
          <li><b>安装并信任 CA 证书</b><span>打开证书目录，安装 <code>mitmproxy-ca-cert.cer</code>（Windows）或 <code>mitmproxy-ca-cert.pem</code>（macOS / Linux），在目标客户端中信任它。</span></li>
          <li><b>{settings.captureLocal ? '在本地应用中重新发出请求' : '配置客户端代理'}</b><span>{settings.captureLocal ? '本地应用程序模式无需设置代理。重新建立连接，即可查看已解密的流量。' : `将 HTTP 与 HTTPS 代理均设为 127.0.0.1:${settings.port}。`}</span></li>
        </ol>
        <div className="notice"><LockKeyhole size={15} /><span>请勿分享 <code>mitmproxy-ca.pem</code> 私钥文件。证书固定的客户端可能无法解密。</span></div>
        <div className="modal-actions"><button className="secondary" onClick={() => run(async () => { if (api) await api.openDocs(); else window.open('https://docs.mitmproxy.org/stable/concepts/certificates/', '_blank', 'noopener') })}>官方文档 <ArrowUpRight size={13} /></button><button className="primary" onClick={() => run(async () => { if (api) await api.certificates(); else notify('请在桌面应用中打开本机证书目录。') })}><FolderOpen size={15} /> 打开证书目录</button></div>
      </> : settings.captureLocal ? <LocalGuide settings={settings} onCertificate={() => setModal('certificate')} copy={copy} /> : <>
        <p>当前使用普通代理模式，需要目标应用配置 HTTP 与 HTTPS 代理。也可以在设置中切换到「本地应用程序」，直接抓包。</p>
        <div className="connection-address"><span>HTTP / HTTPS PROXY</span><div><code>127.0.0.1:{settings.port}</code><button className="icon-button" title="复制代理地址" onClick={() => copy(`127.0.0.1:${settings.port}`)}><Copy size={16} /></button></div></div>
        <ol className="guide-steps"><li><b>开始抓包</b><span>使用工具栏的「开始抓包」启动 mitmproxy 引擎。</span></li><li><b>设置应用代理</b><span>在浏览器代理扩展或应用网络设置中填写上述地址。关闭应用后恢复客户端原来的代理设置。</span></li></ol>
        <button className="command-block" title="复制命令" onClick={() => copy(`curl.exe --noproxy "" -x http://127.0.0.1:${settings.port} http://mitm.it`)}><code>curl.exe --noproxy "" -x http://127.0.0.1:{settings.port} http://mitm.it</code><Copy size={14} /></button>
        <div className="modal-actions"><button className="secondary" onClick={() => openModal('settings')}>更换抓包方式</button><button className="primary" onClick={() => setModal('certificate')}><ShieldCheck size={15} /> 设置 HTTPS 证书</button></div>
      </>}
    </section></div>}
  </div>
}
