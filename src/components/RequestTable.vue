<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, watch, nextTick } from 'vue'
import { ArrowDown, LockKeyhole, RotateCcw, Star } from '@lucide/vue'
import type { Flow } from '../types'
import { bytes, contentKind, duration, elapsed } from '../utils'
import { drag } from '../composables'

const props = defineProps<{ flows: Flow[]; selected: string | null; starred: Set<string>; newestFirst: boolean; sortByDuration: boolean; resetKey: string }>()
defineEmits<{ select: [flow: Flow]; sort: [] }>()
const columns = [
  { key: 'number', label: '#', width: 76, min: 76 }, { key: 'method', label: '方法', width: 76, min: 64 },
  { key: 'name', label: '请求路径 / 域名', width: 310, min: 140 }, { key: 'status', label: '状态', width: 72, min: 64 },
  { key: 'type', label: '类型', width: 72, min: 64 }, { key: 'size', label: '大小', width: 90, min: 76 },
  { key: 'time', label: '耗时', width: 94, min: 80 },
]
const key = 'mitm-desktop:request-column-widths'
const widths = ref(columns.map(column => column.width))
try {
  const saved = JSON.parse(localStorage.getItem(key) || 'null')
  if (Array.isArray(saved)) widths.value = columns.map((column, i) => Number.isFinite(saved[i]) ? Math.max(column.min, Math.min(3000, saved[i])) : column.width)
} catch { /* optional preference */ }
watch(widths, value => { try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* optional preference */ } }, { deep: true })
const scroll = ref<HTMLDivElement>()
const scrollTop = ref(0)
const height = ref(600)
const effective = computed(() => widths.value.map((value, i) => i === 0 ? Math.max(value, String(props.flows.length).length * 10 + 28) : value))
const position = computed(() => Math.min(scrollTop.value, Math.max(0, props.flows.length * 32 + 32 - height.value)))
const first = computed(() => Math.max(0, Math.floor(position.value / 32) - 12))
const last = computed(() => Math.min(props.flows.length, Math.ceil((position.value + height.value) / 32) + 12))
const rows = computed(() => props.flows.slice(first.value, last.value).map((flow, offset) => ({ flow, index: first.value + offset })))
let observer: ResizeObserver | undefined
onMounted(() => {
  observer = new ResizeObserver(() => { height.value = scroll.value?.clientHeight || 600 })
  observer.observe(scroll.value!)
  height.value = scroll.value!.clientHeight
})
onBeforeUnmount(() => observer?.disconnect())
watch(() => props.resetKey, () => { if (scroll.value) scroll.value.scrollTop = 0; scrollTop.value = 0 }, { flush: 'post' })
watch(() => props.flows.length, async () => { await nextTick(); scrollTop.value = scroll.value?.scrollTop || 0 })
function resize(index: number, value: number) { widths.value[index] = Math.max(columns[index]!.min, Math.min(3000, value)) }
function startResize(event: PointerEvent, index: number) {
  const start = event.clientX
  const width = (event.currentTarget as HTMLElement).parentElement!.getBoundingClientRect().width
  drag(event, x => resize(index, width + x - start))
}
function resizeKey(event: KeyboardEvent, index: number) {
  if (['ArrowLeft', 'ArrowRight', 'Home'].includes(event.key)) {
    event.preventDefault()
    resize(index, event.key === 'Home' ? columns[index]!.width : effective.value[index]! + (event.key === 'ArrowRight' ? 10 : -10))
  }
}
</script>
<template>
  <div ref="scroll" class="virtual-table-scroll" @scroll="scrollTop = ($event.target as HTMLElement).scrollTop">
    <table class="flow-table resizable-table" :aria-rowcount="flows.length + 1" :style="{ width: `max(100%, ${effective.reduce((a, b) => a + b, 0)}px)` }">
      <colgroup><col v-for="(column, i) in columns" :key="column.key" :style="{ width: `${effective[i]}px` }" /></colgroup>
      <thead><tr><th v-for="(column, i) in columns" :key="column.key" :class="`${column.key}-col`">
        <button v-if="column.key === 'time'" :title="sortByDuration ? '恢复捕获顺序' : '按耗时从高到低排序'" @click="$emit('sort')">耗时 <ArrowDown :size="11" /></button><template v-else>{{ column.label }}</template>
        <span class="column-resizer" role="separator" :aria-label="`调整${column.label}列宽`" aria-orientation="vertical" :aria-valuenow="Math.round(effective[i]!)" :aria-valuemin="column.min" :aria-valuemax="3000" tabindex="0" title="拖动调整列宽，双击恢复默认" @dblclick.stop="resize(i, column.width)" @keydown="resizeKey($event, i)" @pointerdown.stop="startResize($event, i)" />
      </th></tr></thead>
      <tbody>
        <tr v-if="first > 0" class="virtual-spacer" aria-hidden="true"><td :colspan="7" :style="{ height: `${first * 32}px` }" /></tr>
        <tr v-for="{ flow, index } in rows" :key="flow.id" :aria-rowindex="index + 2" :class="{ selected: selected === flow.id, 'failed-row': flow.error }" tabindex="0" :aria-selected="selected === flow.id" @click="$emit('select', flow)" @keydown.enter="$emit('select', flow)">
          <td class="number-col"><Star v-if="starred.has(flow.id)" :size="11" fill="currentColor" class="is-starred" /><template v-else>{{ newestFirst ? flows.length - index : index + 1 }}</template></td>
           <td><span class="request-method"><span class="method" :class="`method-${flow.request.method.toLowerCase()}`">{{ flow.request.method }}</span><span v-if="flow.replayJobId" class="replay-marker" title="重放请求" role="img" aria-label="重放请求"><RotateCcw :size="12" aria-hidden="true" /></span></span></td>
           <td class="request-name"><div><span v-if="flow.breakpoint" class="breakpoint-marker" :title="flow.breakpoint === 'request' ? '请求断点等待中' : '响应断点等待中'">Ⅱ</span><span :title="flow.request.url">{{ flow.request.path }}</span><LockKeyhole v-if="flow.request.scheme === 'https'" :size="10" /></div><small>{{ flow.request.host }}</small></td>
          <td><span class="status-code" :class="{ error: flow.error || (flow.response?.statusCode || 0) >= 400, redirect: !flow.error && (flow.response?.statusCode || 0) >= 300 && (flow.response?.statusCode || 0) < 400 }">{{ flow.error ? 'ERR' : flow.response?.statusCode || '•••' }}</span></td>
          <td><span class="content-type" :class="`type-${contentKind(flow).toLowerCase()}`">{{ contentKind(flow) }}</span></td>
          <td class="numeric">{{ flow.response ? bytes(flow.response.bodySize) : '—' }}</td>
          <td class="numeric">{{ flow.response ? elapsed(duration(flow)) : flow.error ? '—' : '等待中' }}</td>
        </tr>
        <tr v-if="last < flows.length" class="virtual-spacer" aria-hidden="true"><td :colspan="7" :style="{ height: `${(flows.length - last) * 32}px` }" /></tr>
      </tbody>
    </table>
  </div>
</template>
