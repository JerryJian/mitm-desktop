<script setup lang="ts">
import { computed, ref } from 'vue'
import { Activity, ArrowDown, ArrowDownToLine, ArrowUpRight, Check, ChevronDown, ChevronRight, Circle,
  ChevronsDownUp, ChevronsUpDown, Copy, Folder, FolderOpen, Globe2, HardDrive, Layers3, List, LockKeyhole, Minus, Network,
  PanelLeftClose, Play, Plus, Search, Settings2, ShieldCheck, Square, Star, Terminal, Trash2, X, Zap } from '@lucide/vue'
import { desktop } from './desktop'
import { drag } from './composables'
import { useWorkspace } from './workspace'
import { version } from '../package.json'
import { time } from './utils'
import ModeSwitch from './components/ModeSwitch.vue'
import RequestTable from './components/RequestTable.vue'
import Inspector from './components/Inspector.vue'
import NativeOptions from './components/NativeOptions.vue'
import RuleSettings from './components/RuleSettings.vue'
import CaptureOptions from './components/CaptureOptions.vue'
import RequestEditor from './components/RequestEditor.vue'
import ToolsManager from './components/ToolsManager.vue'
import ReplayManager from './components/ReplayManager.vue'
import FlowCompare from './components/FlowCompare.vue'
import CurlImport from './components/CurlImport.vue'
import CaptureConnections from './components/CaptureConnections.vue'
import RequestTypeFilter from './components/RequestTypeFilter.vue'
const { flows, state, settings, draft, logs, demo, selected, host, scope, query, filter, view, starred, collapsed,
  modal, settingsTab, toast, busy, menu, exportMenu, showLogs, showInspector, requestRatio, sidebarWidth, newestFirst,
  sortByDuration, sessionName, searchRef, running, transitioning, captureLabel, run, resetFilters, loadDemo,
  exitDemo, toggle, openModal, changeMode, saveSettings, hosts, errors, visible, selectedFlow, resetKey,
  fileAction, clear, copy, selectFlow, toggleSet, paths, filterTabs, tools, jobs, editingFlow, editorMode,
  compareBase, compareRight, editSelected, submitEdit, resolveBreakpoint, saveToolConfig, replayVisible,
  cancelReplay, compareSelected, selectById, openHar, expression, applyExpression, nativeFile, selectedTypes, typeFlows, starredCount } = useWorkspace()
const splitRef = ref<HTMLDivElement>()
const viewMenu = ref(false)
const advancedSearch = ref(false)
const isTauri = desktop?.runtime === 'tauri'
const appClass = computed(() => desktop ? `desktop-chrome platform-${desktop.platform} runtime-${desktop.runtime}` : '')
const captureDescription = computed(() => [settings.value.captureLocal ? '本地应用程序（无需代理）' : '',
  settings.value.captureProxy ? `代理 ${settings.value.listenHost}:${settings.value.port}` : '', ...settings.value.extraModes].filter(Boolean).join(' + ') || '未启用抓包方式')
function sidebarDrag(event: PointerEvent) {
  const start = event.clientX, width = document.querySelector('.sidebar')!.getBoundingClientRect().width
  drag(event, x => { sidebarWidth.value = Math.max(200, Math.min(600, innerWidth * .4, width + x - start)) })
}
function splitDrag(event: PointerEvent) {
  drag(event, x => {
    const bounds = splitRef.value!.getBoundingClientRect(), available = bounds.width - 5
    const min = Math.max(.15, Math.min(.5, 240 / available))
    requestRatio.value = Math.max(min, Math.min(1 - min, (x - bounds.left - 2.5) / available))
  })
}
function sidebarKey(event: KeyboardEvent) {
  if (event.key === 'Home') sidebarWidth.value = 230
  else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') sidebarWidth.value = Math.max(200, Math.min(600, innerWidth * .4, sidebarWidth.value + (event.key === 'ArrowRight' ? 10 : -10)))
  else return
  event.preventDefault()
}
function splitKey(event: KeyboardEvent) {
  if (event.key === 'Home') requestRatio.value = .5
  else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') requestRatio.value = Math.max(.15, Math.min(.85, requestRatio.value + (event.key === 'ArrowRight' ? .02 : -.02)))
  else return
  event.preventDefault()
}
function headerPointer(event: PointerEvent) {
  if (isTauri && event.button === 0 && !(event.target as HTMLElement).closest('button, .dropdown')) {
    desktop?.startDragging?.()
  }
}
</script>
<template>
  <div class="app" :class="appClass">
    <header class="app-header" @pointerdown="headerPointer" @dblclick="isTauri && !($event.target as HTMLElement).closest('button') && desktop?.toggleMaximize?.()">
      <div class="brand"><div class="brand-mark"><Activity :size="22" /></div><span>mitm<span class="brand-light">desktop</span></span></div>
      <nav class="app-menu"><div class="menu-wrap"><button @click="menu = !menu">文件 <ChevronDown :size="11" /></button>
        <template v-if="menu"><div class="menu-backdrop" @click="menu = false" /><div class="dropdown"><button @click="fileAction('open')"><FolderOpen :size="15" /> 打开会话 <kbd>Ctrl O</kbd></button><button @click="fileAction('save')"><HardDrive :size="15" /> 保存会话 <kbd>Ctrl S</kbd></button><button @click="fileAction('export')"><ArrowDownToLine :size="15" /> 导出 HAR</button><hr /><button :disabled="running || transitioning || busy || !desktop" @click="menu = false; nativeFile()"><FolderOpen :size="15" /> 打开原生流文件 (.mitm)</button><button :disabled="demo || busy || !visible.length || !desktop" @click="menu = false; nativeFile(true)"><ArrowDownToLine :size="15" /> 导出原生流文件 (.mitm)</button><hr /><button @click="loadDemo"><Layers3 :size="15" /> 浏览示例会话</button></div></template>
      </div><button @click="openModal('settings')">代理</button><button @click="openModal('certificate')">证书</button><button @click="openModal('tools')">调试规则</button><button @click="openModal('jobs')">重放任务<span v-if="jobs.some(job => job.status === 'running')" class="tiny-dot live" /></button><button @click="openModal('connect')">帮助</button></nav>
      <div class="header-right"><span class="engine-state" :class="{ 'is-live': running, 'is-error': state.status === 'error' }"><span class="tiny-dot" />{{ running ? '引擎运行中' : transitioning ? '引擎连接中' : state.status === 'error' ? '引擎异常' : '引擎待命' }}</span></div>
      <div v-if="isTauri" class="window-controls"><button title="最小化" @click="desktop?.minimize?.()"><Minus :size="15" /></button><button title="最大化或还原" @click="desktop?.toggleMaximize?.()"><Square :size="13" /></button><button class="window-close" title="关闭窗口" @click="desktop?.close?.()"><X :size="17" /></button></div>
    </header>
    <div class="toolbar"><div class="toolbar-left">
      <button class="capture-button" :class="{ recording: running }" :disabled="busy || transitioning" @click="toggle"><Square v-if="running" :size="12" fill="currentColor" /><Circle v-else :size="13" fill="currentColor" />{{ captureLabel }}<kbd>⌃ R</kbd></button><span class="separator" />
      <button class="tool-button" title="清空当前会话" :disabled="!flows.length || busy" @click="clear"><Trash2 :size="16" />清空</button>
      <button class="tool-button" :disabled="running || transitioning || busy || !desktop" @click="openHar">导入 HAR</button>
      <button class="tool-button" :disabled="!running || busy || demo" @click="openModal('curl')">导入 cURL</button>
      <button class="tool-button" :disabled="demo || !flows.length" @click="fileAction('save')"><Folder :size="16" />保存会话</button>
      <button class="tool-button" :disabled="demo || !flows.length" @click="fileAction('export')"><ArrowDownToLine :size="16" />导出</button>
    </div><div class="toolbar-right"><div class="capture-modes"><ModeSwitch label="代理" :checked="settings.captureProxy" :disabled="busy || running || transitioning" @change="changeMode('captureProxy')" /><ModeSwitch label="本地应用程序" :checked="settings.captureLocal" :disabled="busy || running || transitioning" @change="changeMode('captureLocal')" /></div><button class="proxy-pill" @click="openModal('settings')"><span class="tiny-dot" :class="running ? 'live' : 'idle'" /><span>{{ settings.captureLocal ? settings.localTargets || '全部本机应用' : `${settings.listenHost}:${settings.port}` }}</span><ChevronDown :size="12" /></button><button class="tool-button certificate-button" @click="openModal('certificate')"><ShieldCheck :size="16" />HTTPS 设置 <ArrowUpRight :size="12" /></button></div></div>
    <div class="workspace">
      <aside class="sidebar" :style="{ width: `clamp(200px, ${sidebarWidth}px, min(600px, 40vw))` }">
        <div class="workspace-label workspace-type-heading"><span>工作区</span><RequestTypeFilter v-model="selectedTypes" :flows="flows" /></div>
        <button class="sidebar-item" :class="{ active: scope === 'all' && !host }" @click="host = null; scope = 'all'; query = ''"><Layers3 :size="17" /><span>全部请求</span><b>{{ typeFlows.length }}</b></button>
        <button class="sidebar-item" :class="{ active: scope === 'starred' }" @click="host = null; scope = 'starred'; query = ''"><Star :size="17" /><span>收藏的请求</span><b v-if="starredCount">{{ starredCount }}</b></button>
        <button class="sidebar-item" :class="{ active: scope === 'errors' }" @click="host = null; scope = 'errors'; query = ''"><Zap :size="17" /><span>错误与异常</span><b v-if="errors" class="error-count">{{ errors }}</b></button>
        <div class="sidebar-divider" /><div class="host-heading">
          <div class="sidebar-view-picker" @keydown.esc="viewMenu = false">
            <button class="sidebar-view-trigger" title="切换左侧列表视图" aria-label="切换左侧列表视图" aria-haspopup="menu" :aria-expanded="viewMenu" @click="viewMenu = !viewMenu">
              <Network v-if="view === 'structure'" :size="14" /><List v-else :size="15" />
              <span>{{ view === 'structure' ? '域名结构' : '时间序列' }}</span><ChevronDown :size="12" />
            </button>
            <template v-if="viewMenu">
              <div class="menu-backdrop" @click="viewMenu = false" />
              <div class="sidebar-view-menu" role="menu" aria-label="左侧列表视图">
                <button role="menuitemradio" :aria-checked="view === 'structure'" @click="view = 'structure'; viewMenu = false"><Network :size="15" /><span>域名结构</span><Check v-if="view === 'structure'" :size="14" /></button>
                <button role="menuitemradio" :aria-checked="view === 'sequence'" @click="view = 'sequence'; viewMenu = false"><List :size="15" /><span>时间序列</span><Check v-if="view === 'sequence'" :size="14" /></button>
              </div>
            </template>
          </div>
          <span class="host-view-count">{{ view === 'structure' ? hosts.length : typeFlows.length }}</span>
          <div class="host-actions">
            <template v-if="view === 'structure'">
              <button class="icon-button" title="全部展开" aria-label="全部展开域名" :disabled="!hosts.length" @click="collapsed = new Set()"><ChevronsUpDown :size="15" /></button>
              <button class="icon-button" title="全部折叠" aria-label="全部折叠域名" :disabled="!hosts.length" @click="collapsed = new Set(hosts.map(([name]) => name))"><ChevronsDownUp :size="15" /></button>
            </template>
            <button v-else class="icon-button" :title="newestFirst ? '切换为最早优先' : '切换为最新优先'" aria-label="切换时间排序" @click="newestFirst = !newestFirst"><ArrowDown :size="15" :style="{ transform: newestFirst ? 'rotate(180deg)' : undefined }" /></button>
          </div>
        </div>
        <div class="host-list"><p v-if="!hosts.length" class="no-hosts">捕获的域名将显示在这里</p><template v-if="view === 'structure'">
          <div v-for="[name, items] in hosts" :key="name" class="host-group"><div class="host-row" :class="{ selected: host === name }"><button class="host-expand" :title="collapsed.has(name) ? '展开域名' : '折叠域名'" @click="toggleSet(collapsed, name)"><ChevronRight v-if="collapsed.has(name)" :size="12" /><ChevronDown v-else :size="12" /></button><button class="host-name" @click="host = name; scope = 'all'; query = ''"><Globe2 :size="14" /><span>{{ name }}</span><b>{{ items.length }}</b></button></div>
            <div v-if="!collapsed.has(name)" class="host-paths"><button v-for="part in paths(items)" :key="part" @click="host = name; scope = 'all'; query = part"><Folder :size="13" /><span>{{ part }}</span></button></div>
          </div>
        </template><template v-else><button v-for="flow in visible" :key="flow.id" class="sequence-item" :class="{ selected: selected === flow.id }" @click="selectFlow(flow)"><span>{{ time(flow.request.timestampStart) }}</span><code>{{ flow.request.method }}</code><small>{{ flow.request.host }}</small></button></template></div>
      </aside>
      <div class="sidebar-resizer" role="separator" aria-label="调整左侧边栏宽度" aria-orientation="vertical" :aria-valuenow="sidebarWidth" :aria-valuemin="200" :aria-valuemax="600" tabindex="0" title="拖动调整侧栏宽度，双击恢复默认" @dblclick="sidebarWidth = 230" @keydown="sidebarKey" @pointerdown="sidebarDrag" />
      <main class="main-workspace">
        <div class="session-bar"><div class="session-tab"><span class="tiny-dot" /><span>{{ sessionName }}</span><span v-if="demo" class="demo-tag">示例</span></div><button class="icon-button" title="打开已有会话" @click="fileAction('open')"><Plus :size="16" /></button><div class="session-bar-right"><button v-if="demo" class="text-button" @click="run(exitDemo)">退出示例 <X :size="12" /></button><span v-else><LockKeyhole :size="11" />流量仅保存在本机</span></div></div>
        <div v-if="demo" class="demo-banner"><span><Layers3 :size="13" />示例会话 · 当前显示模拟流量，可自由探索界面。</span><button @click="run(exitDemo)">连接真实流量 <ArrowUpRight :size="12" /></button></div>
        <div v-if="settings.upstreamEnabled" class="upstream-route"><ArrowUpRight :size="14" /><span>二级代理：</span><code>{{ settings.upstreamUrl }}</code><button class="text-button" @click="openModal('settings')">设置</button></div>
        <div ref="splitRef" class="workspace-content" :style="{ gridTemplateColumns: showInspector ? `minmax(0, ${requestRatio}fr) 5px minmax(0, ${1 - requestRatio}fr)` : 'minmax(0, 1fr)' }">
          <section class="traffic-panel">
            <div class="traffic-heading"><div><h1>请求列表</h1><div class="breadcrumb">{{ host || (scope === 'starred' ? '收藏的请求' : scope === 'errors' ? '错误与异常' : '全部请求') }}</div><span class="activity-label" :class="{ 'is-live': running }"><span class="tiny-dot" />{{ demo ? '示例' : running ? '捕获中' : '已停止' }}</span></div></div>
            <div class="search-controls">
            <div class="search-row"><div class="search-input"><Search :size="15" /><input ref="searchRef" v-model="query" placeholder="搜索 URL、方法或状态码…" /><button v-if="query" title="清空搜索" @click="query = ''"><X :size="13" /></button><kbd v-else>Ctrl K</kbd><button :aria-expanded="advancedSearch" :class="{ 'advanced-active': expression }" @click="advancedSearch = !advancedSearch">高级过滤{{ expression ? ' · 已填写' : '' }}</button></div></div>
            <div v-if="advancedSearch" class="search-row"><div class="search-input"><input v-model="expression" aria-label="mitmproxy 过滤表达式" placeholder="表达式：~m POST &amp; ~c 200" @keydown.enter="applyExpression" /><button :disabled="busy" @click="applyExpression">应用快照</button><button title="清除所有过滤" @click="resetFilters">清除</button></div><p class="debug-note">关键词搜索实时筛选 URL、方法和状态码；高级表达式还可匹配正文、报文头等，点击应用后筛选当前会话快照。</p></div>
            <button v-if="!showInspector" class="text-button" title="打开请求详情" @click="showInspector = true"><PanelLeftClose :size="16" />打开详情</button>
            </div>
            <div class="filter-row"><button v-for="tab in filterTabs" :key="tab.value" :class="{ active: filter === tab.value }" @click="filter = tab.value">{{ tab.label }}<span>{{ tab.count }}</span></button><button v-if="host || scope !== 'all' || query" class="reset-filter" @click="resetFilters">重置 <X :size="11" /></button></div>
            <div class="request-list">
              <div v-if="!flows.length" class="empty-state"><h2>{{ running ? '等待请求' : transitioning ? '正在连接引擎' : '尚无请求' }}</h2><p>{{ running ? '抓包正在运行，等待应用发出请求。' : state.error || '选择抓包方式后启动。本地应用程序模式无需设置代理。' }}</p><button class="primary" :disabled="busy || transitioning" @click="toggle"><Square v-if="running" :size="13" /><Play v-else :size="15" />{{ captureLabel }}</button><button class="text-button" :disabled="busy || running || transitioning" @click="loadDemo">打开示例会话</button></div>
              <div v-else-if="!visible.length" class="no-results"><h3>没有匹配的请求</h3><p>尝试其他关键词或清除过滤条件。</p><button class="text-button" @click="resetFilters">清除过滤条件</button></div>
              <RequestTable v-else :flows="visible" :selected="selected" :starred="starred" :newest-first="newestFirst" :sort-by-duration="sortByDuration" :reset-key="resetKey" @select="selectFlow" @sort="sortByDuration = !sortByDuration" />
            </div>
            <div class="list-footer"><span><span class="tiny-dot" :class="running ? 'live' : 'idle'" />{{ demo ? '示例数据' : running ? '正在监听新请求' : '代理已停止' }}</span><span>{{ host || `${hosts.length} 个域名` }}<span class="footer-divider">/</span>当前类型 · {{ typeFlows.length }} 条</span></div>
          </section>
          <template v-if="showInspector"><div class="resize-handle" role="separator" aria-label="请求列表与详情分隔线" aria-orientation="vertical" :aria-valuenow="Math.round(requestRatio * 100)" :aria-valuemin="15" :aria-valuemax="85" tabindex="0" title="拖动调整列表与详情比例；双击恢复 1:1" @dblclick="requestRatio = .5" @keydown="splitKey" @pointerdown="splitDrag" /><Inspector :flow="selectedFlow" :starred="selected ? starred.has(selected) : false" :running="running && !demo" :demo="demo" :transitioning="transitioning" :busy="busy" :has-compare-base="!!compareBase" @copy="copy" @star="selected && toggleSet(starred, selected)" @close="showInspector = false" @edit="editSelected()" @compare="compareSelected" @release="resolveBreakpoint()" @drop="resolveBreakpoint(true)" @edit-breakpoint="editSelected(true)" /></template>
        </div>
        <div v-if="showLogs" class="log-panel"><div><span><Terminal :size="13" />代理日志</span><button class="icon-button" title="关闭日志" @click="showLogs = false"><X :size="14" /></button></div><pre>{{ logs.length ? logs.map(log => `[${new Date(log.time).toLocaleTimeString()}] ${log.text}`).join('\n') : '暂无日志。' }}</pre></div>
      </main>
    </div>
    <footer class="statusbar"><span><span class="tiny-dot" :class="running ? 'live' : 'idle'" />{{ demo ? '演示模式' : running ? '抓包运行中' : transitioning ? captureLabel : state.status === 'error' ? '引擎异常' : '引擎待命' }}<span class="footer-divider">|</span><button @click="openModal('connect')">{{ captureDescription }}</button></span><span><button @click="showLogs = !showLogs"><Terminal :size="12" />日志</button><span class="footer-divider">|</span><ShieldCheck :size="12" />数据仅保存在本机<span class="footer-divider">|</span>{{ desktop?.runtime || '浏览器预览' }} · v{{ version }}</span></footer>
    <div v-if="toast" class="toast" role="status"><Check :size="16" /><span>{{ toast }}</span><button title="关闭提示" @click="toast = ''"><X :size="14" /></button></div>
    <div v-if="modal" class="modal-backdrop" @mousedown.self="modal = null"><section class="modal" :class="{ 'debug-modal': ['tools', 'editor', 'compare', 'jobs'].includes(modal) }" role="dialog" aria-modal="true" aria-labelledby="modal-title">
      <div class="modal-heading"><div class="modal-icon"><Settings2 v-if="modal === 'settings' || modal === 'tools'" :size="22" /><ShieldCheck v-else :size="22" /></div><button class="icon-button" title="关闭" @click="modal = null"><X :size="19" /></button></div><h2 id="modal-title">{{ ({ settings: '代理设置', certificate: 'HTTPS 证书', connect: '连接你的应用', tools: '调试规则', editor: '请求编辑', jobs: '重放任务', compare: '请求对比', curl: '导入 cURL' })[modal] }}</h2>
      <ToolsManager v-if="modal === 'tools'" :config="tools" :busy="busy" :running="running" @save="saveToolConfig" @close="modal = null" />
      <CurlImport v-else-if="modal === 'curl'" :busy="busy" @close="modal = null" @submit="request => run(async () => { await desktop?.control({ action: 'replay', requests: [request] }); modal = null })" />
      <RequestEditor v-else-if="modal === 'editor' && editingFlow" :flow="editingFlow" :mode="editorMode" :busy="busy" :needs-engine-start="!running" @submit="submitEdit" @close="modal = null" />
      <ReplayManager v-else-if="modal === 'jobs'" :flows="visible" :jobs="jobs" :busy="busy" :running="running && !demo" @start="replayVisible" @cancel="cancelReplay" @select="selectById" />
      <template v-else-if="modal === 'compare' && compareBase && compareRight"><FlowCompare :left="compareBase" :right="compareRight" /><div class="modal-actions"><button class="secondary" @click="compareBase = undefined; modal = null">清除对比基准</button><button class="primary" @click="modal = null">关闭</button></div></template>
      <template v-else-if="modal === 'settings'">
        <div class="settings-tabs" role="tablist" aria-label="设置分类"><button role="tab" :aria-selected="settingsTab === 'capture'" @click="settingsTab = 'capture'">抓包 / 转发</button><button role="tab" :aria-selected="settingsTab === 'rules'" @click="settingsTab = 'rules'">自动规则</button><button role="tab" :aria-selected="settingsTab === 'native'" @click="settingsTab = 'native'">mitmproxy 原生选项 ({{ Object.keys(draft.nativeOptions).length }})</button></div>
        <NativeOptions v-if="settingsTab === 'native'" v-model="draft" /><RuleSettings v-else-if="settingsTab === 'rules'" v-model="draft" /><template v-else><p>选择抓包方式，可以同时启用。停止抓包后可修改设置。</p><CaptureOptions v-model="draft" />
          <label v-if="draft.captureProxy || draft.extraModes.length" class="field-label">监听地址<input v-model="draft.listenHost" placeholder="127.0.0.1" /></label>
          <label v-if="draft.captureProxy" class="field-label">代理端口<input v-model.number="draft.port" type="number" min="1024" max="65535" /></label>
          <label class="field-label">附加抓包模式（每行一项）<textarea rows="2" :value="draft.extraModes.join('\n')" placeholder="reverse:https://example.com@8082" @input="draft.extraModes = ($event.target as HTMLTextAreaElement).value.split('\n').filter(Boolean)" /><small>支持 reverse、socks5、wireguard、dns、tun、transparent 等引擎原生模式。附加监听服务请使用 @端口分配独立端口，避免与普通代理重复。</small></label>
          <label class="field-label">mitmdump 可执行文件<span class="path-input"><input v-model="draft.executable" placeholder="自动检测系统安装位置" /><button title="选择可执行文件" @click="run(async () => { const path = await desktop?.pickExecutable(); if (path) draft.executable = path })"><FolderOpen :size="17" /></button></span></label>
        </template><div class="modal-actions"><button class="secondary" @click="modal = null">取消</button><button class="primary" :disabled="busy || running || transitioning" @click="saveSettings">保存设置</button></div><p v-if="running" class="danger-text small">请先停止抓包，再修改配置。</p>
      </template>
      <template v-else-if="modal === 'certificate'">
        <p>两种抓包模式都需要客户端信任 CA 才能解密 HTTPS。本应用的证书独立于 mitmweb，首次启动引擎后生成。</p>
        <ol class="guide-steps"><li><b>开始抓包</b><span>点击开始抓包，生成应用专用证书。</span></li><li><b>安装并信任 CA</b><span>打开证书目录，安装 mitmproxy-ca-cert.cer（Windows）或 mitmproxy-ca-cert.pem（macOS / Linux）。</span></li><li><b>重新发出请求</b><span>本地应用程序模式无需设置代理；普通代理模式需要填写监听地址和端口。</span></li></ol>
        <div class="notice">请勿分享 mitmproxy-ca.pem 私钥文件。证书固定的客户端可能无法解密。</div>
        <div class="modal-actions"><button class="secondary" @click="run(async () => desktop?.openDocs())">官方文档 <ArrowUpRight :size="13" /></button><button class="primary" @click="run(async () => desktop?.certificates())"><FolderOpen :size="15" />打开证书目录</button></div>
      </template>
      <template v-else>
        <CaptureConnections />
        <p>{{ settings.captureLocal ? '本地应用程序模式直接捕获本机出站连接，无需设置代理。' : '请在目标应用中设置 HTTP 与 HTTPS 代理。' }}</p>
        <div class="connection-address"><span>{{ settings.captureLocal ? '本地抓包目标' : 'HTTP / HTTPS 代理' }}</span><div><code>{{ settings.captureLocal ? settings.localTargets || '全部本机应用' : `${settings.listenHost}:${settings.port}` }}</code></div></div>
        <p>先启动抓包，再重新发出请求。HTTPS 需要安装 CA 证书；使用普通代理后，请在关闭应用时恢复客户端代理设置。</p>
        <button class="command-block" @click="copy(settings.captureLocal ? 'curl.exe --noproxy &quot;*&quot; http://example.com' : `curl.exe --noproxy &quot;&quot; -x http://127.0.0.1:${settings.port} http://mitm.it`)"><code>{{ settings.captureLocal ? 'curl.exe --noproxy "*" http://example.com' : `curl.exe -x http://127.0.0.1:${settings.port} http://mitm.it` }}</code><Copy :size="14" /></button>
        <div class="modal-actions"><button class="secondary" @click="openModal('settings')">抓包设置</button><button class="primary" @click="modal = 'certificate'">HTTPS 证书设置</button></div>
      </template>
    </section></div>
  </div>
</template>
