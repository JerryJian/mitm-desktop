<script setup lang="ts">
import { ref } from 'vue'
import type { Settings } from '../types'
const model = defineModel<Settings>({ required: true })
const target = ref('http://127.0.0.1:3000')
const port = ref(8082)
const error = ref('')
function reverse() {
  try {
    const url = new URL(target.value)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error('目标必须为不含路径、账号密码的 HTTP/HTTPS 地址。')
    if (!Number.isInteger(port.value) || port.value < 1024 || port.value > 65535) throw new Error('端口必须在 1024–65535 之间。')
    if (model.value.captureProxy && port.value === model.value.port) throw new Error('端口不能与普通代理重复。')
    const mode = `reverse:${url.origin}@${port.value}`
    if (!model.value.extraModes.includes(mode)) model.value.extraModes.push(mode)
    error.value = ''
  } catch (reason) { error.value = String(reason) }
}
</script>
<template>
  <details class="tool-rule">
    <summary>添加反向代理</summary>
    <p class="debug-note">客户端无需支持代理，将业务服务地址改为本工具的监听地址即可。路径与查询参数会转发至目标服务。监听主机使用下方“监听地址”。</p>
    <label class="field-label">目标服务<input v-model="target" placeholder="http://127.0.0.1:4135" /></label>
    <label class="field-label">反向代理端口<input v-model.number="port" type="number" min="1024" max="65535" /></label>
    <button type="button" class="secondary" @click="reverse">添加至附加模式</button>
    <p class="muted-note">客户端访问示例：http://127.0.0.1:{{ port }}/原业务路径。添加后可在下方附加模式中修改或删除。</p>
    <p v-if="error" class="notice error-notice">{{ error }}</p>
  </details>
</template>
