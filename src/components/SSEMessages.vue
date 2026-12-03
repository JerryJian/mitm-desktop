<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { Flow } from '../types'
import { bytes } from '../utils'
import { parseSSE, sseDataLanguage, sseRowData } from '../sse'
import CodeViewer from './CodeViewer.vue'
const props = defineProps<{ flow: Flow; wrap?: boolean }>()
defineEmits<{ copy: [text: string] }>()
const follow = ref(true), selected = ref(0), list = ref<HTMLDivElement>()
const parsed = computed(() => {
  try { return props.flow.response ? parseSSE(props.flow.response) : { messages: [] } }
  catch (error) { return { messages: [], error: String(error) } }
})
const messages = computed(() => parsed.value.messages)
const rows = computed(() => messages.value.map(message => ({ ...message, summary: sseRowData(message.data) })))
const current = computed(() => messages.value[selected.value])
const language = computed(() => sseDataLanguage(current.value?.data || ''))
const payload = computed(() => current.value ? language.value === 'json' ? JSON.stringify(JSON.parse(current.value.data), null, 2) : current.value.data : '')
function dataSize(data: string) { return bytes(new TextEncoder().encode(data).length) }
const closed = computed(() => props.flow.sse?.closed ?? (!!props.flow.error || props.flow.response?.timestampEnd !== null))
watch([() => props.flow.id, () => messages.value.length], async ([id], previous) => {
  if (id !== previous?.[0]) { selected.value = 0; follow.value = true }
  if (follow.value) {
    selected.value = Math.max(0, messages.value.length - 1)
    await nextTick()
    if (list.value) list.value.scrollTop = list.value.scrollHeight
  }
}, { immediate: true })
watch(follow, async value => { if (value) { selected.value = Math.max(0, messages.value.length - 1); await nextTick(); if (list.value) list.value.scrollTop = list.value.scrollHeight } })
</script>
<template>
  <div class="websocket-view sse-view">
    <div class="section-title"><span>SSE · {{ closed ? '连接已结束' : '接收中' }} · {{ messages.length }} 条消息</span><label><input v-model="follow" type="checkbox" />跟随最新</label></div>
    <p v-if="'retry' in parsed && parsed.retry !== undefined" class="debug-note">服务端建议重连间隔：{{ parsed.retry }} ms</p>
    <p v-if="flow.sse?.buffered" class="notice">响应断点启用了正文缓冲，流结束或放行后才能查看完整消息。</p>
    <p v-if="flow.sse?.error || ('error' in parsed && parsed.error)" class="notice error-notice">{{ flow.sse?.error || ('error' in parsed && parsed.error) }}</p>
    <div ref="list" class="websocket-list"><table class="headers-table sse-table"><colgroup><col class="sse-index-col" /><col class="sse-event-col" /><col /><col class="sse-size-col" /></colgroup><thead><tr><th>#</th><th>Event</th><th>Data</th><th>大小</th></tr></thead><tbody><tr v-for="message in rows" :key="message.index" :class="{ selected: selected === message.index }" tabindex="0" @click="selected = message.index; follow = false" @keydown.enter="selected = message.index; follow = false"><td>{{ message.index + 1 }}</td><td :title="message.event">{{ message.event }}</td><td class="sse-summary" :title="message.data">{{ message.summary }}</td><td>{{ dataSize(message.data) }}</td></tr></tbody></table></div>
    <div v-if="current" class="websocket-payload"><div class="section-title"><span>消息 {{ current.index + 1 }} · {{ current.event }}<template v-if="current.id !== undefined"> · ID: {{ current.id }}</template></span><button class="text-button" @click="$emit('copy', current.data)">复制 Data</button></div><CodeViewer :text="payload" :language="language" :wrap="wrap" label="SSE 消息内容" max-height="none" /></div>
    <p v-else class="muted-note">等待完整 SSE 事件（以空行分隔）；注释和心跳不会作为消息显示。</p>
  </div>
</template>
