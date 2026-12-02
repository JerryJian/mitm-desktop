<script setup lang="ts">
import { ref } from 'vue'
import type { Flow } from '../types'
import { decodeBase64, messagePreview } from '../debug'
defineProps<{ flow: Flow }>()
defineEmits<{ copy: [text: string] }>()
const hex = ref(true)
</script>
<template>
  <div class="websocket-view">
    <div class="section-title"><span>{{ flow.kind?.toUpperCase() }} · {{ flow.protocolData?.messages?.length || 0 }} 条消息</span><label><input v-model="hex" type="checkbox" />十六进制</label></div>
    <p class="debug-note">TCP 按引擎收到的数据块展示，不代表应用层完整报文；UDP 按数据报展示。</p>
    <article v-for="message in flow.protocolData?.messages || []" :key="message.index" class="tool-rule">
      <div class="section-title"><span>#{{ message.index + 1 }} {{ message.fromClient ? '客户端 → 服务端' : '服务端 → 客户端' }} · {{ new Date(message.timestamp * 1000).toLocaleTimeString() }}</span><button class="text-button" @click="$emit('copy', hex ? messagePreview(message) : decodeBase64(message.content))">复制</button></div>
      <pre>{{ hex ? messagePreview(message) : decodeBase64(message.content) }}</pre>
    </article>
  </div>
</template>
