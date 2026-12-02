<script setup lang="ts">
import type { Settings } from '../types'
import NativeRuleEditor from './NativeRuleEditor.vue'
const model = defineModel<Settings>({ required: true })
</script>
<template>
  <NativeRuleEditor v-model="model" name="block_list" title="请求阻断" :fields="['匹配条件', '响应状态码（444 直接断开）']" :initial="['~d example.com', '403']" note="使用 mitmproxy 过滤表达式匹配请求，例如 ~u /ads/。444 会直接断开连接，不返回 HTTP 响应。" />
  <NativeRuleEditor v-model="model" name="modify_headers" title="自动修改报文头" :fields="['匹配条件（~q 请求 / ~s 响应）', '报文头名称', '值（留空删除；@绝对路径读取文件）']" :initial="['~q', 'X-Debug', 'true']" note="覆盖或删除匹配报文的指定报文头。使用 ~q 或 ~s 限制请求或响应阶段，重复规则按顺序执行。" />
</template>
