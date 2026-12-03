<script setup lang="ts">
import type { Settings } from '../types'
import NativeRuleEditor from './NativeRuleEditor.vue'
import ConvenienceSettings from './ConvenienceSettings.vue'
import { ref } from 'vue'
const model = defineModel<Settings>({ required: true })
const section = ref('block_list')
const sections = [['block_list', '请求阻断'], ['modify_headers', '修改报文头'], ['modify_body', '替换正文'], ['map_remote', '远程映射'], ['map_local', '本地映射'], ['session', '会话与缓存']]
</script>
<template>
  <div class="settings-split">
  <nav class="settings-section-nav" aria-label="自动规则分类"><button v-for="[key, label] in sections" :key="key" :class="{ active: section === key }" :aria-pressed="section === key" @click="section = key!">{{ label }}<small v-if="key !== 'session'">{{ Array.isArray(model.nativeOptions[key!]) ? (model.nativeOptions[key!] as string[]).length : 0 }}</small></button></nav>
  <div class="settings-section-content">
  <ConvenienceSettings v-if="section === 'session'" v-model="model" />
  <NativeRuleEditor v-else-if="section === 'block_list'" v-model="model" name="block_list" title="请求阻断" :fields="['匹配条件', '响应状态码（444 直接断开）']" :initial="['~d example.com', '403']" note="使用 mitmproxy 过滤表达式匹配请求，例如 ~u /ads/。444 会直接断开连接，不返回 HTTP 响应。" />
  <NativeRuleEditor v-else-if="section === 'modify_headers'" v-model="model" name="modify_headers" title="自动修改报文头" :fields="['匹配条件（~q 请求 / ~s 响应）', '报文头名称', '值（留空删除；@绝对路径读取文件）']" :initial="['~q', 'X-Debug', 'true']" note="覆盖或删除匹配报文的指定报文头。使用 ~q 或 ~s 限制请求或响应阶段，重复规则按顺序执行。" />
  <NativeRuleEditor v-else-if="section === 'modify_body'" v-model="model" name="modify_body" title="自动替换正文" :fields="['匹配条件（~q 请求 / ~s 响应）', 'Python 正则表达式', '替换内容（支持反向引用与 @文件路径）']" :initial="['~s', 'old', 'new']" note="对缓冲的正文执行正则替换。流式转发正文不参与替换；需要处理大正文时，在原生选项中将 stream_large_bodies 置空。" />
  <NativeRuleEditor v-else-if="section === 'map_remote'" v-model="model" name="map_remote" title="正则远程映射" :fields="['匹配条件', 'URL 正则表达式', '替换地址（支持 \\1 等捕获组引用）']" :initial="['~q', '//example.com/', '//localhost:3000/']" note="对 URL 的匹配部分执行替换，可仅更换域名并保留路径。与顶部调试规则中的完整 URL 映射分别管理，避免对同一请求重复映射。" />
  <NativeRuleEditor v-else-if="section === 'map_local'" v-model="model" name="map_local" title="本地目录映射" :fields="['匹配条件', 'URL 前缀正则（可用第一捕获组指定相对路径）', '本地目录或文件绝对路径']" :initial="['~m GET', 'https://example.com/static/', 'C:/www/static']" note="目录映射将 URL 匹配部分之后的路径拼接到本地目录，忽略查询参数；有捕获组时使用第一组。找不到文件时尝试 index.html，仍不存在返回 404。引擎会阻止越出映射目录。" />
  </div></div>
</template>
