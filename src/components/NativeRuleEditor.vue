<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Settings } from '../types'
import { splitRule, joinRule } from '../native-rules'
const props = defineProps<{ name: string; title: string; fields: string[]; initial: string[]; note: string }>()
const model = defineModel<Settings>({ required: true })
const error = ref('')
const rows = computed(() => {
  const value = model.value.nativeOptions[props.name]
  return Array.isArray(value) ? value : []
})
function update(index: number, column: number, value: string) {
  const parts = splitRule(rows.value[index]!, props.fields.length)
  if (!parts) return
  parts[column] = value
  try { replace(index, joinRule(parts)); error.value = '' } catch (reason) { error.value = String(reason) }
}
function replace(index: number, value?: string) {
  const next = [...rows.value]
  if (value === undefined) next.splice(index, 1)
  else next[index] = value
  model.value.nativeOptions[props.name] = next
}
function add() {
  try { model.value.nativeOptions[props.name] = [...rows.value, joinRule(props.initial)] }
  catch (reason) { error.value = String(reason) }
}
</script>
<template>
  <section class="tool-rule-list">
    <h3>{{ title }}</h3><p class="debug-note">{{ note }} 保存设置后，重新开始抓包生效。规则按列表顺序执行。</p>
    <button class="secondary" @click="add">添加规则</button>
    <article v-for="(row, index) in rows" :key="index" class="tool-rule">
      <div class="rule-heading"><strong>规则 {{ index + 1 }}</strong><button type="button" @click="replace(index)">删除</button></div>
      <template v-if="splitRule(row, fields.length)">
        <label v-for="(field, column) in fields" :key="field" class="field-label">{{ field }}<input :value="splitRule(row, fields.length)![column]" @input="update(index, column, ($event.target as HTMLInputElement).value)" /></label>
      </template>
      <label v-else class="field-label">原始规则（保留现有内容）<input :value="row" @input="replace(index, ($event.target as HTMLInputElement).value)" /></label>
    </article>
    <p v-if="!rows.length" class="muted-note">尚无规则。</p><p v-if="error" class="notice error-notice">{{ error }}</p>
  </section>
</template>
