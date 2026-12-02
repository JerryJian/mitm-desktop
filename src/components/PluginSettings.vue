<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Settings } from '../types'
import { desktop } from '../desktop'
const model = defineModel<Settings>({ required: true })
const error = ref('')
const scripts = computed(() => Array.isArray(model.value.nativeOptions.scripts) ? model.value.nativeOptions.scripts : [])
function update(index: number, value?: string) {
  const next = [...scripts.value]
  if (value === undefined) next.splice(index, 1)
  else next[index] = value
  model.value.nativeOptions.scripts = next
}
async function add() {
  try {
    const file = await desktop?.pickLocalFile()
    if (file && !scripts.value.includes(file)) model.value.nativeOptions.scripts = [...scripts.value, file]
  } catch (reason) { error.value = String(reason) }
}
function move(index: number, direction: number) {
  const next = [...scripts.value], other = index + direction
  if (other < 0 || other >= next.length) return
  ;[next[index], next[other]] = [next[other]!, next[index]!]
  model.value.nativeOptions.scripts = next
}
</script>
<template>
  <details class="tool-rule">
    <summary>Python 插件管理（{{ scripts.length }}）</summary>
    <p class="debug-note">按顺序加载本地 mitmproxy Python 插件。插件具有引擎进程的本机权限。保存后重新开始抓包生效；运行错误在代理日志中显示。</p>
    <button type="button" class="secondary" @click="add">选择并添加插件</button>
    <article v-for="(script, index) in scripts" :key="index" class="tool-rule">
      <label class="field-label">脚本绝对路径<input :value="script" @input="update(index, ($event.target as HTMLInputElement).value)" /></label>
      <button :disabled="index === 0" @click="move(index, -1)">上移</button><button :disabled="index === scripts.length - 1" @click="move(index, 1)">下移</button><button @click="update(index)">移除</button>
    </article>
    <p v-if="error" class="notice error-notice">{{ error }}</p>
  </details>
</template>
