<script setup lang="ts">
import { ref } from 'vue'
import type { Settings } from '../types'
import { desktop } from '../desktop'
const model = defineModel<Settings>({ required: true })
const error = ref('')
async function choose() {
  try {
    const path = await desktop?.saveDataFile('tls-keys.log', '')
    if (path) model.value.tlsKeyLog = path
  } catch (reason) { error.value = String(reason) }
}
</script>
<template>
  <details class="tool-rule"><summary>TLS 密钥日志 / Wireshark</summary>
    <p class="debug-note">为新建 TLS 连接记录会话密钥。保存设置并重启抓包后生效。Wireshark → 首选项 → Protocols → TLS → (Pre)-Master-Secret log filename 选择该文件。密钥可解密对应抓包，请妥善保管。</p>
    <label class="field-label">密钥日志绝对路径（留空关闭）<input v-model="model.tlsKeyLog" placeholder="选择本地输出文件" /></label>
    <button class="secondary" @click="choose">新建密钥日志文件</button><button class="secondary" @click="model.tlsKeyLog = ''">关闭记录</button>
    <p v-if="error" class="notice error-notice">{{ error }}</p>
  </details>
</template>
