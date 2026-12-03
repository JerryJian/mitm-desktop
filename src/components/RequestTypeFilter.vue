<script setup lang="ts">
import { computed, ref } from 'vue'
import { Filter } from '@lucide/vue'
import type { Flow } from '../types'
import { requestTypes, allRequestTypes, requestType } from '../request-types'
import type { RequestType } from '../request-types'
const props = defineProps<{ flows: Flow[] }>()
const selected = defineModel<RequestType[]>({ required: true })
const open = ref(false)
const counts = computed(() => {
  const result = Object.fromEntries(requestTypes.map(item => [item.value, 0]))
  for (const flow of props.flows) result[requestType(flow)]!++
  return result
})
function toggle(value: RequestType) {
  selected.value = selected.value.includes(value) ? selected.value.filter(item => item !== value) : [...selected.value, value]
}
</script>
<template>
  <div class="request-type-filter" @keydown.esc="open = false">
    <button class="text-button request-type-trigger" :class="{ active: selected.length !== requestTypes.length }" aria-label="筛选请求类型" :aria-expanded="open" @click="open = !open"><Filter :size="15" />筛选<span v-if="selected.length !== requestTypes.length">{{ selected.length }}/{{ requestTypes.length }}</span></button>
    <template v-if="open">
      <div class="type-filter-backdrop" @click="open = false" />
      <div class="type-filter-menu" role="group" aria-label="请求类型多选">
        <div class="type-filter-heading"><strong>请求类型</strong><button class="text-button" @click="selected = allRequestTypes()">全选</button><button class="text-button" @click="selected = []">清空</button></div>
        <label v-for="item in requestTypes" :key="item.value"><input type="checkbox" :aria-label="item.label" :checked="selected.includes(item.value)" @change="toggle(item.value)" /><span>{{ item.label }}</span><small>{{ counts[item.value] }}</small></label>
        <p>最前置过滤：影响左侧数量、域名及后续搜索和分类。HTTP/HTTPS 包含 WebSocket；其他包含 CONNECT 隧道。</p>
        <button class="text-button" @click="open = false">完成</button>
      </div>
    </template>
  </div>
</template>
