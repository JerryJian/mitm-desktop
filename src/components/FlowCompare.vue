<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Flow } from '../types'
import { decodeBody } from '../utils'
const props = defineProps<{ left: Flow; right: Flow }>()
const side = ref<'request' | 'response'>('request')
const section = ref('headers')
const leftMessage = computed(() => props.left[side.value])
const rightMessage = computed(() => props.right[side.value])
function text(flow: Flow) {
  const message = flow[side.value]
  if (!message) return '（尚无响应）'
  if (section.value === 'body') return decodeBody(message)
  if (section.value === 'headers') return message.headers.map(([key, value]) => `${key}: ${value}`).join('\n')
  return side.value === 'request' ? `${flow.request.method} ${flow.request.url}\n${flow.request.httpVersion}` :
    `${flow.response?.statusCode} ${flow.response?.reason}\n${flow.response?.httpVersion}`
}
const rows = computed(() => {
  const left = text(props.left).split('\n'), right = text(props.right).split('\n')
  return Array.from({ length: Math.max(left.length, right.length) }, (_, index) => ({
    index: index + 1, left: left[index], right: right[index], changed: left[index] !== right[index],
  }))
})
const differences = computed(() => rows.value.filter(row => row.changed).length)
</script>
<template>
  <div class="flow-compare">
    <div class="message-switch"><button :class="{ active: side === 'request' }" @click="side = 'request'">请求</button><button :class="{ active: side === 'response' }" @click="side = 'response'">响应</button></div>
    <div class="settings-tabs"><button v-for="[value, label] in [['general', '基本信息'], ['headers', '报文头'], ['body', '正文']]" :key="value" :class="{ active: section === value }" @click="section = value!">{{ label }}</button></div>
    <p class="debug-note">按相同行号对比，{{ differences }} 行不同。报文头保留顺序与重复项；正文按 UTF-8 解码，二进制请在详情十六进制视图查看。</p>
    <div class="compare-urls"><code>基准：{{ left.request.url }}</code><code>当前：{{ right.request.url }}</code></div>
    <div class="compare-scroll"><table class="compare-table"><thead><tr><th>#</th><th>基准 {{ leftMessage?.bodySize || 0 }} B</th><th>当前 {{ rightMessage?.bodySize || 0 }} B</th></tr></thead><tbody><tr v-for="row in rows" :key="row.index" :class="{ changed: row.changed }"><td>{{ row.index }}</td><td><pre>{{ row.left ?? '（无此行）' }}</pre></td><td><pre>{{ row.right ?? '（无此行）' }}</pre></td></tr></tbody></table></div>
  </div>
</template>
