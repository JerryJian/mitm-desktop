import { computed, onMounted, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { desktop } from './desktop'
import type { Flow, Header, Log, ProxyState, ReplayJob, ReplayRequest, Settings, ToolConfig } from './types'
import { demoFlows } from './demo'
import { duration } from './utils'
import { categories, classifyFlow } from './classification'
import { storedNumber } from './composables'
import { emptyTools, requestForReplay } from './debug'
import { decodeBase64 } from './debug'
import { importHar } from './har-import'
import { requestType } from './request-types'
import type { RequestType } from './request-types'

export function useWorkspace() {
  const flows = shallowRef<Flow[]>([])
  const state = ref<ProxyState>({ status: 'stopped', port: 8080, error: null, executable: '' })
  const settings = ref<Settings>({ port: 8080, executable: '', captureProxy: false, captureLocal: true, systemProxy: false,
    localTargets: '', upstreamEnabled: false, upstreamUrl: 'http://127.0.0.1:7890',
    listenHost: '127.0.0.1', extraModes: [], nativeOptions: {} })
  const draft = ref<Settings>(JSON.parse(JSON.stringify(settings.value)))
  const logs = shallowRef<Log[]>([])
  const demo = ref(false)
  const selected = ref<string | null>(null)
  const host = ref<string | null>(null)
  const scope = ref('all')
  const query = ref('')
  const expression = ref('')
  const expressionIds = ref<Set<string> | null>(null)
  function applyExpression() { return run(async () => {
    if (!expression.value.trim()) { expressionIds.value = null; return }
    if (!desktop) throw new Error('表达式过滤需要本地 mitmproxy 引擎。')
    const result = await desktop.dataTask({ operation: 'filter', expression: expression.value, flows: typeFlows.value })
    expressionIds.value = new Set(result.ids)
    notify('已筛选当前会话快照；新流量到达后可再次点击应用。')
  }) }
  const filter = ref('all')
  const selectedTypes = ref<RequestType[]>(['http'])
  const view = ref('structure')
  const starred = ref(new Set<string>())
  const collapsed = ref(new Set<string>())
  const modal = ref<'settings' | 'certificate' | 'connect' | 'tools' | 'jobs' | 'editor' | 'compare' | 'curl' | null>(null)
  const tools = ref<ToolConfig>(emptyTools())
  const jobs = shallowRef<ReplayJob[]>([])
  const editingFlow = shallowRef<Flow>()
  const editorMode = ref<'replay' | 'request' | 'response'>('replay')
  const compareBase = shallowRef<Flow>()
  const compareRight = shallowRef<Flow>()
  const settingsTab = ref('capture')
  const toast = ref('')
  const busy = ref(false)
  const menu = ref(false)
  const exportMenu = ref(false)
  const showLogs = ref(false)
  const showInspector = ref(true)
  const requestRatio = storedNumber('mitm-desktop:request-split-ratio', .5, .15, .85)
  const sidebarWidth = storedNumber('mitm-desktop:sidebar-width', 230, 200, 600)
  const newestFirst = ref(false)
  const sortByDuration = ref(false)
  const sessionName = ref('未命名会话')
  interface SessionTab {
    id: string; name: string; flows: Flow[]; demo: boolean; selected: string | null
    starred: Set<string>; host: string | null; scope: string; query: string; filter: string
    expression: string; expressionIds: Set<string> | null
  }
  function blankTab(name = '未命名会话'): SessionTab {
    return { id: crypto.randomUUID(), name, flows: [], demo: false, selected: null,
      starred: new Set(), host: null, scope: 'all', query: '', filter: 'all', expression: '', expressionIds: null }
  }
  const sessionTabs = shallowRef<SessionTab[]>([blankTab()])
  const activeTabId = ref(sessionTabs.value[0]!.id)
  let liveTabId = activeTabId.value
  const flowOwners = new Map<string, string>()
  watch(flows, value => {
    const tab = sessionTabs.value.find(tab => tab.id === activeTabId.value)
    if (tab) tab.flows = value
  }, { flush: 'sync' })
  watch(sessionName, name => {
    const tab = sessionTabs.value.find(tab => tab.id === activeTabId.value)
    if (tab) { tab.name = name; sessionTabs.value = [...sessionTabs.value] }
  }, { flush: 'sync' })
  function stashTab() {
    const tab = sessionTabs.value.find(tab => tab.id === activeTabId.value)
    if (tab) Object.assign(tab, { name: sessionName.value, flows: flows.value, demo: demo.value,
      selected: selected.value, starred: starred.value, host: host.value, scope: scope.value, query: query.value,
      filter: filter.value, expression: expression.value, expressionIds: expressionIds.value })
  }
  function switchTab(id: string) {
    if (id === activeTabId.value) return
    const tab = sessionTabs.value.find(tab => tab.id === id)
    if (!tab) return
    stashTab(); activeTabId.value = id
    flows.value = tab.flows; sessionName.value = tab.name; demo.value = tab.demo
    selected.value = tab.selected; starred.value = tab.starred; host.value = tab.host; scope.value = tab.scope
    query.value = tab.query; filter.value = tab.filter; expression.value = tab.expression; expressionIds.value = tab.expressionIds
    compareBase.value = undefined; compareRight.value = undefined
  }
  function closeTab(id: string) {
    if (busy.value) return
    if (id === liveTabId && (running.value || transitioning.value)) { notify('请先停止抓包，再关闭实时会话。'); return }
    const index = sessionTabs.value.findIndex(tab => tab.id === id)
    if (index < 0) return
    if (sessionTabs.value.length === 1) sessionTabs.value = [...sessionTabs.value, blankTab()]
    if (id === activeTabId.value) switchTab(sessionTabs.value[index + 1]?.id || sessionTabs.value[index - 1]!.id)
    sessionTabs.value = sessionTabs.value.filter(tab => tab.id !== id)
    for (const [flowId, owner] of flowOwners) if (owner === id) { flowOwners.delete(flowId); pending.delete(flowId) }
    if (id === liveTabId) liveTabId = ''
  }
  async function openImported(name: string, records: Flow[]) {
    if (!desktop) return
    const imported = records.map(flow => ({ ...flow, id: crypto.randomUUID() }))
    await desktop.importFlows(imported)
    stashTab()
    const tab = blankTab(name)
    tab.flows = imported; tab.selected = imported[0]?.id || null
    for (const flow of imported) flowOwners.set(flow.id, tab.id)
    sessionTabs.value = [...sessionTabs.value, tab]
    switchTab(tab.id); menu.value = false
  }
  const searchRef = ref<HTMLInputElement>()
  const running = computed(() => state.value.status === 'running')
  const transitioning = computed(() => ['starting', 'stopping'].includes(state.value.status))
  const captureLabel = computed(() => state.value.status === 'starting' ? '正在启动…' :
    state.value.status === 'stopping' ? '正在停止…' : running.value ? '停止抓包' : '开始抓包')
  let toastTimer: ReturnType<typeof setTimeout> | undefined
  function notify(message: string) {
    toast.value = message; clearTimeout(toastTimer)
    toastTimer = setTimeout(() => { toast.value = '' }, 4500)
  }
  async function run(action: () => Promise<unknown>) {
    if (busy.value) return
    busy.value = true
    try { await action() } catch (error) { notify(error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': Error: /, '') : String(error)) }
    finally { busy.value = false }
  }
  function resetFilters() { host.value = null; scope.value = 'all'; query.value = ''; filter.value = 'all'; expression.value = ''; expressionIds.value = null }
  function loadDemo() {
    if (running.value || transitioning.value) { notify('请先停止抓包，再浏览示例。'); return }
    const existing = sessionTabs.value.find(tab => tab.demo)
    if (existing) { switchTab(existing.id); return }
    const tab = blankTab('Acme · 示例会话')
    sessionTabs.value = [...sessionTabs.value, tab]; switchTab(tab.id)
    flows.value = demoFlows(); demo.value = true; selected.value = flows.value[0]?.id || null
    tab.demo = true
    sessionName.value = 'Acme · 示例会话'; resetFilters(); starred.value.clear(); modal.value = null; menu.value = false
  }
  async function exitDemo() {
    if (!sessionTabs.value.some(tab => tab.id === liveTabId)) {
      const tab = blankTab(); liveTabId = tab.id; sessionTabs.value = [...sessionTabs.value, tab]
    }
    switchTab(liveTabId)
  }
  function toggle() { return run(async () => {
    if (!desktop) throw new Error('当前为浏览器预览。请使用 Electron 或 Tauri 桌面开发版进行真实抓包。')
    if (demo.value) await exitDemo()
    if (running.value) await desktop.stop()
    else {
      if (!sessionTabs.value.some(tab => tab.id === liveTabId)) {
        const tab = blankTab('实时抓包会话'); liveTabId = tab.id; sessionTabs.value = [...sessionTabs.value, tab]
      }
      switchTab(liveTabId)
      await desktop.start(); sessionName.value = '实时抓包会话'
    }
  }) }
  function openModal(value: typeof modal.value) {
    draft.value = JSON.parse(JSON.stringify(settings.value)); settingsTab.value = 'capture'; modal.value = value; menu.value = false
  }
  function editSelected(breakpoint = false) {
    if (!selectedFlow.value) return
    editingFlow.value = JSON.parse(JSON.stringify(selectedFlow.value))
    editorMode.value = breakpoint ? selectedFlow.value.breakpoint || 'request' : 'replay'
    modal.value = 'editor'
  }
  function submitEdit(edit: ReplayRequest | { statusCode: number; headers: Header[]; body: string }) {
    return run(async () => {
      if (!desktop || !editingFlow.value) throw new Error('请在桌面应用中操作。')
      if (editorMode.value === 'replay') {
        if (demo.value) throw new Error('示例会话不能发送真实请求。')
        if (transitioning.value) throw new Error('引擎正在切换状态，请稍后发送。')
        await desktop.replay({ action: 'replay', requests: [edit as ReplayRequest] })
        notify('已提交重放任务，结果作为独立请求显示。')
      } else {
        await desktop.control({ action: 'resolve', flowId: editingFlow.value.id, stage: editorMode.value, edit })
      }
      modal.value = null
    })
  }
  function resolveBreakpoint(drop = false) {
    return run(async () => {
      const flow = selectedFlow.value
      if (!desktop || !flow?.breakpoint) throw new Error('当前请求没有等待中的断点。')
      await desktop.control({ action: 'resolve', flowId: flow.id, stage: flow.breakpoint, drop })
    })
  }
  function saveToolConfig(value: ToolConfig) { return run(async () => {
    if (!desktop) throw new Error('请在桌面应用中保存规则。')
    tools.value = await desktop.saveTools(value)
    modal.value = null; notify(running.value ? '规则已保存并应用。' : '规则已保存，下次开始抓包生效。')
  }) }
  function replayVisible(repeat: number, interval: number) { return run(async () => {
    if (!desktop || demo.value) throw new Error('请使用真实请求重放。')
    await desktop.control({ action: 'replay', requests: visible.value.map(requestForReplay), repeat, interval })
    notify('批量重放任务已开始。')
  }) }
  function cancelReplay(jobId: string) { return run(async () => { await desktop?.control({ action: 'cancelReplay', jobId }) }) }
  function compareSelected() {
    if (!selectedFlow.value) return
    if (!compareBase.value) {
      compareBase.value = JSON.parse(JSON.stringify(selectedFlow.value))
      notify('已设为对比基准。选择另一条请求后点击“与基准对比”。')
    } else {
      compareRight.value = JSON.parse(JSON.stringify(selectedFlow.value)); modal.value = 'compare'
    }
  }
  function selectById(id: string) {
    const owner = flowOwners.get(id)
    if (owner) switchTab(owner)
    resetFilters(); selected.value = id; showInspector.value = true; modal.value = null
  }
  function changeMode(key: 'captureProxy' | 'captureLocal') { return run(async () => {
    const next = { ...settings.value, [key]: !settings.value[key] }
    settings.value = desktop ? await desktop.saveSettings(next) : next
  }) }
  function saveSettings() { return run(async () => {
    if (!desktop) throw new Error('浏览器预览不能保存引擎设置。')
    settings.value = await desktop.saveSettings(JSON.parse(JSON.stringify(draft.value)))
    modal.value = null; notify('代理设置已保存')
  }) }
  const typeFlows = computed(() => flows.value.filter(flow => selectedTypes.value.includes(requestType(flow))))
  const starredCount = computed(() => typeFlows.value.filter(flow => starred.value.has(flow.id)).length)
  const hosts = computed(() => {
    const groups = new Map<string, Flow[]>()
    for (const flow of typeFlows.value) {
      const group = groups.get(flow.request.host)
      if (group) group.push(flow)
      else groups.set(flow.request.host, [flow])
    }
    return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))
  })
  const errors = computed(() => typeFlows.value.filter(flow => flow.error || (flow.response?.statusCode || 0) >= 400).length)
  const scoped = computed(() => {
    const search = query.value.trim().toLowerCase()
    const filtered = typeFlows.value.filter(flow => {
      if (expressionIds.value && !expressionIds.value.has(flow.id)) return false
      if (host.value && flow.request.host !== host.value) return false
      if (scope.value === 'errors' && !flow.error && (flow.response?.statusCode || 0) < 400) return false
      if (scope.value === 'starred' && !starred.value.has(flow.id)) return false
      return !search || `${flow.request.method} ${flow.request.url} ${flow.response?.statusCode || ''}`.toLowerCase().includes(search)
    })
    return filtered
  })
  const classified = computed(() => scoped.value.map(flow => ({ flow, category: classifyFlow(flow).category })))
  const filterTabs = computed(() => {
    const counts = new Map<string, number>()
    for (const { category } of classified.value) counts.set(category, (counts.get(category) || 0) + 1)
    return categories.map(tab => ({ ...tab, count: tab.value === 'all' ? scoped.value.length : counts.get(tab.value) || 0 }))
  })
  const visible = computed(() => {
    const filtered = classified.value.filter(item => filter.value === 'all' || item.category === filter.value).map(item => item.flow)
    return sortByDuration.value ? filtered.sort((a, b) => duration(b) - duration(a)) : newestFirst.value ? filtered.reverse() : filtered
  })
  const selectedFlow = computed(() => typeFlows.value.find(flow => flow.id === selected.value))
  const resetKey = computed(() => JSON.stringify([activeTabId.value, selectedTypes.value, host.value, scope.value, query.value, filter.value, newestFirst.value, sortByDuration.value]))
  function fileAction(action: 'open' | 'save' | 'export') { return run(async () => {
    menu.value = false; exportMenu.value = false
    if (!desktop) throw new Error('请在桌面应用中打开、保存或导出会话。')
    if (action === 'open') {
      const result = await desktop.openSession()
      if (result) await openImported(result.name, result.flows)
    } else {
      if (demo.value) throw new Error('示例数据仅供浏览，请退出示例后保存真实会话。')
      const ids = visible.value.map(flow => flow.id)
      const path = await (action === 'save' ? desktop.saveSession(ids) : desktop.exportHar(ids))
      if (path) notify(`已${action === 'save' ? '保存会话' : '导出 HAR'}：${path}`)
    }
  }) }
  function openHar() { return run(async () => {
    if (!desktop) throw new Error('请在桌面应用中导入 HAR。')
    const file = await desktop.readDataFile()
    if (!file) return
    const imported = importHar(JSON.parse(decodeBase64(file.content)))
    await openImported(file.name, imported)
  }) }
  function nativeFile(write = false) { return run(async () => {
    if (!desktop) throw new Error('需要桌面应用。')
    if (write) {
      const result = await desktop.dataTask({ operation: 'writeNative', flows: visible.value })
      await desktop.saveDataFile('capture.mitm', result.content!)
    } else {
      const file = await desktop.readDataFile()
      if (!file) return
      const result = await desktop.dataTask({ operation: 'readNative', content: file.content })
      await openImported(file.name, result.flows!)
    }
  }) }
  function clear() { return run(async () => {
    const tabId = activeTabId.value
    const records = flows.value
    const tab = sessionTabs.value.find(tab => tab.id === tabId)!
    if (records.some(flow => flow.breakpoint) && running.value) throw new Error('请先放行或终止暂停中的请求，再清空列表。')
    if (!demo.value) await desktop?.clear(records.map(flow => flow.id))
    for (const [id, owner] of flowOwners) if (owner === tabId) pending.delete(id)
    Object.assign(tab, { flows: [], selected: null, starred: new Set(), host: null, scope: 'all', query: '', filter: 'all', expression: '', expressionIds: null })
    if (activeTabId.value === tabId) {
      flows.value = []; selected.value = null; starred.value = tab.starred; compareBase.value = undefined; resetFilters()
    }
    notify('会话已清空')
  }) }
  async function copy(text: string, label = '已复制到剪贴板') {
    try {
      if (desktop) await desktop.writeClipboard(text)
      else await navigator.clipboard.writeText(text)
      notify(label)
    } catch { notify('剪贴板不可用，请手动选择复制。') }
  }
  function selectFlow(flow: Flow) { selected.value = flow.id; showInspector.value = true }
  function toggleSet(set: Set<string>, value: string) { set.has(value) ? set.delete(value) : set.add(value) }
  const paths = (items: Flow[]) => [...new Set(items.map(flow => '/' + (flow.request.path.split('?')[0]!.split('/').filter(Boolean)[0] || '')))].slice(0, 5)
  const unlisten: (() => void)[] = []
  const pending = new Map<string, Flow>()
  let flushTimer: ReturnType<typeof setTimeout> | undefined
  function clearPending() { pending.clear(); clearTimeout(flushTimer); flushTimer = undefined }
  const flush = () => {
    for (const tab of sessionTabs.value) {
      const updates = [...pending.values()].filter(flow => flowOwners.get(flow.id) === tab.id)
      if (!updates.length) continue
      const merged = new Map(tab.flows.map(flow => [flow.id, flow]))
      for (const flow of updates) merged.set(flow.id, flow)
      tab.flows = [...merged.values()]
      if (tab.id === activeTabId.value) flows.value = tab.flows
    }
    pending.clear(); flushTimer = undefined
  }
  const keydown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') { modal.value = null; menu.value = false; exportMenu.value = false }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); searchRef.value?.focus() }
    if (desktop?.runtime === 'tauri' && (event.ctrlKey || event.metaKey)) {
      if (event.key.toLowerCase() === 'r') { event.preventDefault(); toggle() }
      if (event.key.toLowerCase() === 's') { event.preventDefault(); fileAction('save') }
      if (event.key.toLowerCase() === 'o') { event.preventDefault(); fileAction('open') }
      if (event.key.toLowerCase() === 'e' && event.shiftKey) { event.preventDefault(); fileAction('export') }
      if (event.key === ',') { event.preventDefault(); openModal('settings') }
    }
  }
  onMounted(async () => {
    document.addEventListener('keydown', keydown)
    if (!desktop) { loadDemo(); return }
    unlisten.push(desktop.onFlow(flow => {
      const owner = flowOwners.get(flow.id) || (flow.sourceId ? flowOwners.get(flow.sourceId) : undefined) || liveTabId
      if (!owner) return
      flowOwners.set(flow.id, owner)
      pending.set(flow.id, flow)
      flushTimer ??= setTimeout(flush, 40)
    }), desktop.onState(next => { state.value = next; if (next.error) notify(next.error) }),
    desktop.onLog(log => { logs.value = [...logs.value.slice(-99), log] }),
    desktop.onJob(job => {
      const current = new Map(jobs.value.map(item => [item.id, item])); current.set(job.id, job); jobs.value = [...current.values()]
    }),
    desktop.onMenu(action => {
      if (['open', 'save', 'export'].includes(action)) fileAction(action as 'open' | 'save' | 'export')
      else if (action === 'toggle') toggle()
      else if (action === 'settings' || action === 'certificate') openModal(action)
    }))
    try {
      const [snapshot, saved, savedTools] = await Promise.all([desktop.snapshot(), desktop.settings(), desktop.tools()])
      const merged = new Map(snapshot.flows.map(flow => [flow.id, flow]))
      for (const [id, flow] of pending) merged.set(id, flow)
      flows.value = [...merged.values()]; state.value = snapshot.state; logs.value = snapshot.logs
      for (const flow of flows.value) flowOwners.set(flow.id, liveTabId)
      settings.value = saved; draft.value = JSON.parse(JSON.stringify(saved))
      tools.value = savedTools; jobs.value = snapshot.jobs || []
    } catch (error) { notify(String(error)) }
  })
  onBeforeUnmount(() => {
    unlisten.forEach(off => off()); clearTimeout(toastTimer); clearTimeout(flushTimer)
    document.removeEventListener('keydown', keydown)
  })
  return { flows, state, settings, draft, logs, demo, selected, host, scope, query, filter, view, starred, collapsed,
    modal, settingsTab, toast, busy, menu, exportMenu, showLogs, showInspector, requestRatio, sidebarWidth, newestFirst,
    sortByDuration, sessionName, searchRef, running, transitioning, captureLabel, notify, run, resetFilters, loadDemo,
    exitDemo, toggle, openModal, changeMode, saveSettings, hosts, errors, visible, selectedFlow, resetKey,
    fileAction, clear, copy, selectFlow, toggleSet, paths, filterTabs, tools, jobs, editingFlow, editorMode,
    compareBase, compareRight, editSelected, submitEdit, resolveBreakpoint, saveToolConfig, replayVisible,
    cancelReplay, compareSelected, selectById, openHar, expression, applyExpression, nativeFile, selectedTypes, typeFlows, starredCount,
    sessionTabs, activeTabId, switchTab, closeTab }
}
