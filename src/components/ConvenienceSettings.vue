<script setup lang="ts">
import type { Settings, NativeValue } from '../types'
const model = defineModel<Settings>({ required: true })
const toggles = [
  ['anticache', '禁用条件缓存：移除 If-None-Match / If-Modified-Since'],
  ['anticomp', '请求不压缩响应：移除压缩协商'],
]
function set(name: string, value: NativeValue) { model.value.nativeOptions[name] = value }
</script>
<template>
  <section class="tool-rule-list">
    <h3>会话与缓存</h3>
    <label v-for="[name, label] in toggles" :key="name" class="field-label"><span><input type="checkbox" :checked="!!model.nativeOptions[name!]" @change="set(name!, ($event.target as HTMLInputElement).checked)" />{{ label }}</span></label>
    <label class="field-label">Sticky Cookie 匹配条件<input :value="model.nativeOptions.stickycookie || ''" placeholder="留空关闭；.* 匹配全部；~d example.com" @input="set('stickycookie', ($event.target as HTMLInputElement).value || null)" /><small>为未携带 Cookie 的请求补充已捕获的会话 Cookie。</small></label>
    <label class="field-label">Sticky Auth 匹配条件<input :value="model.nativeOptions.stickyauth || ''" placeholder="留空关闭；~d example.com" @input="set('stickyauth', ($event.target as HTMLInputElement).value || null)" /><small>复用已捕获的 Authorization；不支持 HTTP Digest 重放。</small></label>
    <p class="debug-note">保存设置后重新开始抓包生效。认证和 Cookie 状态只保留于当前引擎进程。</p>
  </section>
</template>
