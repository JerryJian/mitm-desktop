<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { Flow } from '../types'
import { messagePreview, encodeText, decodeBase64 } from '../debug'
import { desktop } from '../desktop'
import type { ControlCommand } from '../types'
const props = defineProps<{ flow: Flow }>()
const emit = defineEmits<{ copy: [text: string] }>()
const follow = ref(true)
const selected = ref(0)
const list = ref<HTMLDivElement>()
const payload = ref(''), binary = ref(false), toClient = ref(false), error = ref(''), busy = ref(false)
async function send(operation: 'hold' | 'inject' | 'resolve', drop = false) {
  if (!desktop) return
  busy.value = true
  try {
    const command: ControlCommand = { action: 'websocket', flowId: props.flow.id, operation }
    if (operation === 'hold') command.enabled = !props.flow.websocket?.holding
    if (operation === 'inject') Object.assign(command, { content: binary.value ? payload.value : encodeText(payload.value), isText: !binary.value, toClient: toClient.value })
    if (operation === 'resolve') Object.assign(command, { index: current.value?.index, drop, ...(!drop ? { content: current.value?.isText ? encodeText(payload.value) : payload.value } : {}) })
    await desktop.control(command)
    error.value = ''
  } catch (reason) { error.value = String(reason) } finally { busy.value = false }
}
const messages = computed(() => props.flow.websocket?.messages || [])
const current = computed(() => messages.value[selected.value])
watch(current, message => { if (message) payload.value = message.isText ? decodeBase64(message.content) : message.content })
watch([() => props.flow.id, () => messages.value.length], async () => {
  if (follow.value) { selected.value = Math.max(0, messages.value.length - 1); await nextTick(); if (list.value) list.value.scrollTop = list.value.scrollHeight }
}, { immediate: true })
</script>
<template>
  <div class="websocket-view">
    <div class="section-title"><span>{{ flow.websocket?.closed ? '连接已关闭' : '连接进行中' }} · {{ messages.length }} 条消息<template v-if="flow.websocket?.closeCode"> · {{ flow.websocket.closeCode }}</template></span><label><input v-model="follow" type="checkbox" />跟随最新</label></div>
    <p v-if="flow.websocket?.closeReason" class="debug-note">{{ flow.websocket.closeReason }}</p>
    <details v-if="!flow.websocket?.closed && desktop" class="tool-rule"><summary>消息注入与拦截</summary>
      <p class="debug-note">开启拦截后，新收到的消息等待放行，可修改或丢弃。历史消息无法撤回；注入消息不触发此拦截。</p>
      <button :disabled="busy" @click="send('hold')">{{ flow.websocket?.holding ? '关闭拦截并放行' : '拦截后续消息' }}</button>
      <label class="field-label">消息内容（文本或 Base64 二进制）<textarea v-model="payload" rows="5" /></label>
      <label><input v-model="binary" type="checkbox" />注入二进制（Base64）</label><label><input v-model="toClient" type="checkbox" />注入到客户端（否则到服务端）</label>
      <button :disabled="busy" @click="send('inject')">注入消息</button>
      <template v-if="current && flow.websocket?.pending?.includes(current.index)"><button :disabled="busy" @click="send('resolve')">修改后放行当前消息</button><button :disabled="busy" @click="send('resolve', true)">丢弃当前消息</button></template>
      <p v-if="error" class="notice error-notice">{{ error }}</p>
    </details>
    <div ref="list" class="websocket-list"><table class="headers-table websocket-table"><thead><tr><th>#</th><th>方向 / 类型</th><th>时间</th><th>大小</th></tr></thead><tbody><tr v-for="(message, index) in messages" :key="message.index" :class="{ selected: selected === index }" tabindex="0" @click="selected = index; follow = false" @keydown.enter="selected = index; follow = false"><td>{{ index + 1 }}</td><td>{{ message.fromClient ? '客户端 → 服务端' : '服务端 → 客户端' }} · {{ message.isText ? '文本' : '二进制' }}{{ message.dropped ? '（已丢弃）' : '' }}</td><td>{{ new Date(message.timestamp * 1000).toLocaleTimeString() }}</td><td>{{ Math.floor(message.content.length * 3 / 4) - (message.content.endsWith('==') ? 2 : message.content.endsWith('=') ? 1 : 0) }} B</td></tr></tbody></table></div>
    <div v-if="current" class="websocket-payload"><div class="section-title"><span>消息 {{ current.index + 1 }} · {{ current.isText ? 'UTF-8' : '十六进制' }}</span><button class="text-button" @click="emit('copy', messagePreview(current))">复制消息</button></div><pre>{{ messagePreview(current) }}</pre></div>
    <p v-else class="muted-note">尚未收到 WebSocket 消息；历史握手数据可能不含消息。</p>
  </div>
</template>
