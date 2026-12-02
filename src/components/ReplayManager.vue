<script setup lang="ts">
import ServerReplay from './ServerReplay.vue'
import { ref } from 'vue'
import type { Flow, ReplayJob } from '../types'
import { jobLabels } from '../debug'
defineProps<{ flows: Flow[]; jobs: ReplayJob[]; busy: boolean; running: boolean }>()
defineEmits<{ start: [repeat: number, interval: number]; cancel: [id: string]; select: [id: string] }>()
const repeat = ref(1)
const interval = ref(0)
</script>
<template>
  <div class="replay-manager">
    <ServerReplay :flows="flows" :running="running" />
    <p class="debug-note">批量重放当前完整筛选结果（保持顺序），每次只发送一条请求。重放不会触发桌面断点；WebSocket 和 CONNECT 隧道不能作为普通请求重放，请先过滤。</p>
    <div class="editor-request-line"><label class="field-label">重复次数<input v-model.number="repeat" aria-label="重放次数" type="number" min="1" max="100" /></label><label class="field-label">请求间隔（毫秒）<input v-model.number="interval" aria-label="重放间隔" type="number" min="0" max="60000" /></label></div>
    <button class="primary" :disabled="busy || !running || !flows.length || jobs.some(job => ['running', 'stopping'].includes(job.status))" @click="$emit('start', repeat, interval)">重放筛选结果（{{ flows.length }} 条）</button>
    <p v-if="!running" class="debug-note">请先开始抓包；打开的历史会话也可以在引擎启动后重放。</p>
    <p class="debug-note">任务最多 10,000 条请求。停止后续重放会等待当前请求结束，不会中断其他客户端连接；单条请求最多等待 120 秒。</p>
    <div class="tool-rule-list"><article v-for="job in [...jobs].reverse()" :key="job.id" class="tool-rule">
      <div class="rule-heading"><strong>{{ jobLabels[job.status] }}</strong><code>{{ new Date(job.startedAt * 1000).toLocaleTimeString() }}</code></div>
      <p>完成 {{ job.completed }} / {{ job.total }} · 失败 {{ job.failed }}</p><progress :value="job.completed" :max="job.total" />
      <p v-if="job.error" class="danger-text">{{ job.error }}</p>
      <div class="job-actions"><button v-if="job.status === 'running'" class="secondary" :disabled="busy" @click="$emit('cancel', job.id)">停止后续重放</button><button v-if="job.flowIds.length" class="secondary" @click="$emit('select', job.flowIds[job.flowIds.length - 1]!)">查看最近请求</button></div>
    </article><p v-if="!jobs.length" class="muted-note">尚无重放任务。</p></div>
  </div>
</template>
