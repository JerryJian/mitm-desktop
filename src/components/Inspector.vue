<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ArrowLeftRight, ChevronDown, ChevronUp, Code2, Copy, FileCode2, LockKeyhole, Star, X, Send, GitCompare } from '@lucide/vue'
import type { Flow } from '../types'
import { bytes, decodeBody, duration, elapsed, hexBody, toCurl } from '../utils'
import WebSocketMessages from './WebSocketMessages.vue'
import { desktop } from '../desktop'
import ContentPreview from './ContentPreview.vue'
import ProtocolMessages from './ProtocolMessages.vue'
import CodeViewer from './CodeViewer.vue'
import { detectPreview, previewFormats, previewText } from '../content-views'
import type { PreviewFormat } from '../content-views'
import { storedBoolean } from '../composables'
import { bodyFilename } from '../body-filename'
import { isSSE } from '../sse'
import SSEMessages from './SSEMessages.vue'
const props = defineProps<{ flow?: Flow; starred: boolean; running: boolean; busy: boolean; hasCompareBase: boolean; demo?: boolean; transitioning?: boolean }>()
const emit = defineEmits<{ copy: [text: string, label?: string]; star: []; close: []; edit: []; compare: []; release: []; drop: []; editBreakpoint: [] }>()
const side = ref<'request' | 'response'>('response')
const tab = ref('body')
const urlExpanded = ref(false)
watch(() => props.flow?.id, () => { urlExpanded.value = false })
watch(() => props.flow?.id, () => {
  if ((tab.value === 'websocket' && !props.flow?.websocket) || (tab.value === 'sse' && !isSSE(props.flow))) tab.value = 'body'
})
const format = ref('preview')
const wrapBody = storedBoolean('mitm-desktop:body-wrap')
const previewFormat = ref<PreviewFormat | 'auto'>('auto')
const fileError = ref('')
const fileStatus = ref('')
async function saveBody() {
  if (!message.value || !desktop) return
  try {
    const name = bodyFilename(props.flow!, side.value, message.value)
    const path = await desktop.saveDataFile(name, message.value.body)
    fileStatus.value = path ? `正文已保存：${path}` : ''
    fileError.value = ''
  } catch (error) { fileError.value = String(error) }
}
const tabs = computed(() => [
  ['overview', '概览'], ['headers', '报文头'], ['body', '正文'], ['timing', '耗时'],
  ...(props.flow?.websocket ? [['websocket', '消息']] : []),
  ...(isSSE(props.flow) ? [['sse', '消息']] : []),
  ...(props.flow?.protocolData?.messages ? [['protocol', '数据消息']] : []),
])
const message = computed(() => props.flow?.[side.value])
const replayDisabledReason = computed(() => {
  if (!desktop) return '请在桌面应用中编辑重发。'
  if (props.demo) return '示例会话不能发送真实请求。'
  if (props.busy || props.transitioning) return '请等待当前操作完成。'
  if (props.flow?.websocket) return 'WebSocket 请使用消息页的注入功能。'
  if (props.flow?.request.method === 'CONNECT') return 'CONNECT 隧道不能作为 HTTP 请求重发。'
  if (props.flow?.kind && props.flow.kind !== 'http') return '编辑重发仅支持 HTTP/HTTPS 请求。'
  if (!/^https?:\/\//i.test(props.flow?.request.url || '')) return '该记录没有可重发的 HTTP/HTTPS 完整地址。'
  return ''
})
const detectedFormat = computed(() => detectPreview(message.value))
const activePreview = computed(() => previewFormat.value === 'auto' ? detectedFormat.value : previewFormat.value)
const singleCodeView = computed(() => format.value !== 'preview' ||
  ['json', 'xml', 'html', 'text'].includes(activePreview.value) || activePreview.value.startsWith('code:'))
const detectedLabel = computed(() => previewFormats.find(item => item.value === detectedFormat.value)?.label ||
  (detectedFormat.value.startsWith('code:') ? detectedFormat.value.slice(5) : '文本'))
watch([() => props.flow?.id, side], () => {
  previewFormat.value = 'auto'; format.value = 'preview'; fileStatus.value = ''; fileError.value = ''
})
const bodyText = computed(() => {
  if (!message.value) return ''
  if (format.value === 'hex') return hexBody(message.value)
  if (format.value === 'preview') {
    try { return previewText(message.value, activePreview.value) } catch { /* copy the original text if preview cannot decode it */ }
  }
  return decodeBody(message.value)
})
const overview = computed(() => {
  const flow = props.flow
  if (!flow) return []
  return [['请求地址', flow.request.url], ['请求方法', flow.request.method],
    ['状态', flow.error || (flow.response ? `${flow.response.statusCode} ${flow.response.reason}` : '等待响应')],
    ['协议', flow.request.httpVersion], ['开始时间', new Date(flow.request.timestampStart * 1000).toLocaleString()],
    ['总耗时', flow.response ? elapsed(duration(flow)) : '—'], ['请求正文', bytes(flow.request.bodySize)],
    ['响应正文', bytes(flow.response?.bodySize || 0)], ['客户端', flow.client || '—'], ['远程地址', flow.server || '—']]
})
const timings = computed(() => {
  if (!props.flow) return []
  const { request: q, response: r } = props.flow
  return [
    { label: '发送请求', value: Math.max(0, ((q.timestampEnd || q.timestampStart) - q.timestampStart) * 1000), kind: 'send' },
    { label: '等待响应 (TTFB)', value: r ? Math.max(0, (r.timestampStart - (q.timestampEnd || q.timestampStart)) * 1000) : 0, kind: 'wait' },
    { label: '接收响应', value: r?.timestampEnd ? Math.max(0, (r.timestampEnd - r.timestampStart) * 1000) : 0, kind: 'receive' },
  ]
})
</script>
<template>
  <aside class="inspector">
    <div class="inspector-heading"><span><Code2 :size="16" /> 请求详情<span v-if="flow?.replayJobId" class="replay-badge">重放请求</span></span><div><button class="icon-button" :class="{ 'is-starred': starred }" title="收藏请求" :disabled="!flow" @click="emit('star')"><Star :size="15" :fill="starred ? 'currentColor' : 'none'" /></button><button class="icon-button" title="关闭详情" @click="emit('close')"><X :size="16" /></button></div></div>
    <div v-if="!flow" class="inspector-empty"><ArrowLeftRight :size="32" /><h3>请求检查器</h3><p>选择一条请求，查看报文头、正文与耗时。</p></div>
    <template v-else>
      <div class="inspector-url"><div class="request-summary"><div class="request-meta"><span class="method" :class="`method-${flow.request.method.toLowerCase()}`">{{ flow.request.method }}</span><span class="protocol"><LockKeyhole :size="11" /> {{ flow.request.scheme.toUpperCase() }}</span><span class="request-version">{{ flow.request.httpVersion }}</span></div>
        <div class="url-actions"><span class="status-text" :title="flow.error || (flow.response ? `${flow.response.statusCode} ${flow.response.reason}` : '等待响应…')" :class="{ 'danger-text': flow.error || (flow.response?.statusCode || 0) >= 400 }"><span class="tiny-dot" />{{ flow.error ? '请求失败' : flow.response ? `${flow.response.statusCode} ${flow.response.reason}` : '等待响应…' }}</span><button class="text-button" @click="emit('copy', toCurl(flow), 'cURL 已复制（Bash / zsh 格式）')"><Copy :size="12" /> 复制 cURL</button></div></div>
        <div class="request-url-row"><div id="inspector-request-url" class="url-text" :class="{ expanded: urlExpanded }" tabindex="0">{{ flow.request.url }}</div><button class="icon-button url-toggle" :title="urlExpanded ? '收起地址' : '展开地址'" :aria-label="urlExpanded ? '收起地址' : '展开地址'" :aria-expanded="urlExpanded" aria-controls="inspector-request-url" @click="urlExpanded = !urlExpanded"><ChevronUp v-if="urlExpanded" :size="14" /><ChevronDown v-else :size="14" /></button></div>
      </div>
      <div class="inspector-debug-actions"><button class="text-button" :title="replayDisabledReason || (running ? '使用运行中的引擎发送' : '使用独立引擎发送，不开启抓包')" :disabled="!!replayDisabledReason" @click="emit('edit')"><Send :size="13" />编辑重发</button><button class="text-button" @click="emit('compare')"><GitCompare :size="14" />{{ hasCompareBase ? '与基准对比' : '设为对比基准' }}</button></div>
      <div v-if="flow.breakpoint" class="breakpoint-bar"><strong>{{ flow.breakpoint === 'request' ? '请求已暂停' : '响应已暂停' }}</strong><button :disabled="busy || !running" @click="emit('release')">继续</button><button :disabled="busy || !running" @click="emit('editBreakpoint')">修改后放行</button><button class="danger-text" :disabled="busy || !running" @click="emit('drop')">终止</button></div>
      <div class="message-switch"><button :class="{ active: side === 'request' }" @click="side = 'request'">请求</button><button :class="{ active: side === 'response' }" @click="side = 'response'">响应<i v-if="flow.response" /></button></div>
      <div class="detail-tabs"><button v-for="[value, label] in tabs" :key="value" :class="{ active: tab === value }" @click="tab = value!">{{ label }}<span v-if="value === 'headers' && message">{{ message.headers.length }}</span><span v-if="value === 'websocket'">{{ flow.websocket?.messages.length || 0 }}</span></button></div>
      <div class="detail-content" :class="{ 'body-detail': tab === 'body', 'sse-detail': tab === 'sse' }">
        <div v-if="tab === 'overview'" class="overview"><div class="section-label">基本信息</div><div v-for="[label, value] in overview" :key="label" class="overview-row"><span>{{ label }}</span><code>{{ value }}</code></div><div v-if="flow.error" class="notice error-notice">{{ flow.error }}</div></div>
        <div v-if="tab === 'headers'" class="headers-view"><div class="section-title"><span>{{ side === 'response' ? '响应报文头' : '请求报文头' }}</span><button class="icon-button" title="复制报文头" :disabled="!message?.headers.length" @click="emit('copy', (message?.headers || []).map(([k, v]) => `${k}: ${v}`).join('\n'))"><Copy :size="13" /></button></div>
          <table v-if="message?.headers.length" class="headers-table" :aria-label="side === 'response' ? '响应报文头' : '请求报文头'"><colgroup><col class="header-name-column" /><col /></colgroup><thead><tr><th scope="col">名称</th><th scope="col">值</th></tr></thead><tbody><tr v-for="([key, value], i) in message.headers" :key="i" class="header-entry"><th scope="row"><code>{{ key }}</code></th><td><code>{{ value }}</code></td></tr></tbody></table><div v-else class="muted-note">{{ message ? '此报文没有报文头。' : '尚未收到响应。' }}</div>
        </div>
        <template v-if="tab === 'body'"><div class="body-toolbar"><div class="format-switch"><button v-for="[value, label] in [['preview', '预览'], ['raw', '原始'], ['hex', '十六进制']]" :key="value" :class="{ active: format === value }" @click="format = value!">{{ label }}</button></div><div><button class="text-button" :disabled="!message || !desktop" @click="saveBody">正文另存为</button><select v-model="previewFormat" class="body-format-select" aria-label="正文预览格式" :disabled="!message" @change="format = 'preview'"><option value="auto">自动（{{ detectedLabel }}）</option><option v-for="item in previewFormats" :key="item.value" :value="item.value">{{ item.label }}</option></select><button class="icon-button" title="复制正文" :disabled="!message?.body" @click="emit('copy', bodyText)"><Copy :size="13" /></button></div></div>
          <p v-if="fileError" class="notice error-notice">{{ fileError }}</p>
          <p v-if="fileStatus" class="notice" role="status">{{ fileStatus }}</p>
          <div v-if="message?.truncated" class="notice">此旧会话的正文已被截断。</div>
          <div v-if="message?.body" class="body-code" :class="{ 'single-code-view': singleCodeView }"><ContentPreview v-if="format === 'preview'" :wrap="wrapBody" :message="message" :format="activePreview" /><CodeViewer v-else :wrap="wrapBody" :text="bodyText" :label="format === 'hex' ? '十六进制正文' : '原始正文'" /></div><div v-else class="body-empty"><FileCode2 :size="28" /><span>{{ message ? message.streamed ? '此正文已流式转发，未保留预览。' : '此报文没有正文' : flow.error || '等待服务器响应' }}</span></div>
          <div class="body-footer"><span>{{ bytes(message?.bodySize || 0) }}</span><span class="body-footer-options"><label class="body-wrap-option"><input v-model="wrapBody" type="checkbox" />自动换行</label>UTF-8 <span class="footer-divider">/</span>{{ message?.httpVersion || '—' }}</span></div>
        </template>
        <div v-if="tab === 'timing'" class="timing-view"><div class="section-label">请求耗时</div><div class="timing-total">{{ flow.response ? elapsed(duration(flow)) : '—' }}<span>总耗时</span></div><div v-for="item in timings" :key="item.kind" class="timing-row"><div><span>{{ item.label }}</span><code>{{ elapsed(item.value) }}</code></div><div class="timing-track"><span :class="item.kind" :style="{ width: `${Math.max(1, item.value / Math.max(duration(flow), 1) * 100)}%` }" /></div></div><div class="notice">耗时来自 mitmproxy 的报文时间戳，不含独立的 DNS 与 TLS 阶段。</div></div>
        <WebSocketMessages v-if="tab === 'websocket' && flow.websocket" :flow="flow" @copy="emit('copy', $event)" />
        <ProtocolMessages v-if="tab === 'protocol'" :flow="flow" @copy="emit('copy', $event)" />
        <SSEMessages v-if="tab === 'sse'" :flow="flow" :wrap="wrapBody" @copy="emit('copy', $event)" />
      </div>
    </template>
  </aside>
</template>
