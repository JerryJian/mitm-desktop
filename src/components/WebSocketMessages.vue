<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { Flow } from '../types'
import { messagePreview } from '../debug'
const props = defineProps<{ flow: Flow }>()
const emit = defineEmits<{ copy: [text: string] }>()
const follow = ref(true)
const selected = ref(0)
const list = ref<HTMLDivElement>()
const messages = computed(() => props.flow.websocket?.messages || [])
const current = computed(() => messages.value[selected.value])
watch([() => props.flow.id, () => messages.value.length], async () => {
  if (follow.value) { selected.value = Math.max(0, messages.value.length - 1); await nextTick(); if (list.value) list.value.scrollTop = list.value.scrollHeight }
}, { immediate: true })
</script>
<template>
  <div class="websocket-view">
    <div class="section-title"><span>{{ flow.websocket?.closed ? '连接已关闭' : '连接进行中' }} · {{ messages.length }} 条消息<template v-if="flow.websocket?.closeCode"> · {{ flow.websocket.closeCode }}</template></span><label><input v-model="follow" type="checkbox" />跟随最新</label></div>
    <p v-if="flow.websocket?.closeReason" class="debug-note">{{ flow.websocket.closeReason }}</p>
    <div ref="list" class="websocket-list"><table class="headers-table websocket-table"><thead><tr><th>#</th><th>方向 / 类型</th><th>时间</th><th>大小</th></tr></thead><tbody><tr v-for="(message, index) in messages" :key="message.index" :class="{ selected: selected === index }" tabindex="0" @click="selected = index; follow = false" @keydown.enter="selected = index; follow = false"><td>{{ index + 1 }}</td><td>{{ message.fromClient ? '客户端 → 服务端' : '服务端 → 客户端' }} · {{ message.isText ? '文本' : '二进制' }}{{ message.dropped ? '（已丢弃）' : '' }}</td><td>{{ new Date(message.timestamp * 1000).toLocaleTimeString() }}</td><td>{{ Math.floor(message.content.length * 3 / 4) - (message.content.endsWith('==') ? 2 : message.content.endsWith('=') ? 1 : 0) }} B</td></tr></tbody></table></div>
    <div v-if="current" class="websocket-payload"><div class="section-title"><span>消息 {{ current.index + 1 }} · {{ current.isText ? 'UTF-8' : '十六进制' }}</span><button class="text-button" @click="emit('copy', messagePreview(current))">复制消息</button></div><pre>{{ messagePreview(current) }}</pre></div>
    <p v-else class="muted-note">尚未收到 WebSocket 消息；历史握手数据可能不含消息。</p>
  </div>
</template>
