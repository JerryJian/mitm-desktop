<script setup lang="ts">
import type { Settings } from '../types'
import ModeSwitch from './ModeSwitch.vue'
const model = defineModel<Settings>({ required: true })
</script>
<template>
  <div class="capture-options">
    <div class="mode-option"><ModeSwitch label="代理" :checked="model.captureProxy" @change="model.captureProxy = !model.captureProxy" /><p>HTTP / HTTPS 正向代理，需要客户端配置代理地址。</p></div>
    <div class="mode-option"><ModeSwitch label="本地应用程序" :checked="model.captureLocal" @change="model.captureLocal = !model.captureLocal" /><p>直接捕获本机应用发出的连接，无需修改系统或应用的代理设置。</p></div>
    <label v-if="model.captureLocal" class="field-label">应用筛选（进程名或 PID）<input v-model="model.localTargets" placeholder="留空捕获全部；例如 chrome.exe,12345" /><small>逗号分隔多个进程；!chrome.exe 表示排除。系统可能请求管理员授权。</small></label>
    <div class="mode-option"><ModeSwitch label="二级代理（上游代理）" :checked="model.upstreamEnabled" @change="model.upstreamEnabled = !model.upstreamEnabled" /><p>将抓到的 HTTP/HTTPS 请求转发至指定代理，适用于代理和本地应用程序模式。</p></div>
    <label v-if="model.upstreamEnabled" class="field-label">上游代理地址<input v-model="model.upstreamUrl" type="url" placeholder="http://127.0.0.1:7890" /><small>支持 HTTP / HTTPS 代理。认证在原生选项 upstream_auth 中设置。暂不支持 SOCKS5 上游。</small></label>
  </div>
</template>
