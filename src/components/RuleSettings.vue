<script setup lang="ts">
import type { Settings } from '../types'
import NativeRuleEditor from './NativeRuleEditor.vue'
const model = defineModel<Settings>({ required: true })
</script>
<template>
  <NativeRuleEditor v-model="model" name="block_list" title="请求阻断" :fields="['匹配条件', '响应状态码（444 直接断开）']" :initial="['~d example.com', '403']" note="使用 mitmproxy 过滤表达式匹配请求，例如 ~u /ads/。444 会直接断开连接，不返回 HTTP 响应。" />
</template>
