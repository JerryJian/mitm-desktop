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
function list(name: string) { const value = model.value.nativeOptions[name]; return Array.isArray(value) ? value.join('\n') : '' }
</script>
<template>
  <details class="tool-rule"><summary>TLS 证书与协议</summary>
    <label class="field-label">自定义服务端证书（每行 domain=绝对路径）<textarea :value="list('certs')" placeholder="example.com=/path/to/cert-and-key.pem" @input="model.nativeOptions.certs = ($event.target as HTMLTextAreaElement).value.split('\n').filter(Boolean)" /></label>
    <label class="field-label">客户端证书文件或目录<input :value="model.nativeOptions.client_certs || ''" @input="model.nativeOptions.client_certs = ($event.target as HTMLInputElement).value || null" /></label>
    <label class="field-label">上游信任 CA 文件<input :value="model.nativeOptions.ssl_verify_upstream_trusted_ca || ''" @input="model.nativeOptions.ssl_verify_upstream_trusted_ca = ($event.target as HTMLInputElement).value || null" /></label>
    <label><input type="checkbox" :checked="!!model.nativeOptions.ssl_insecure" @change="model.nativeOptions.ssl_insecure = ($event.target as HTMLInputElement).checked" />不验证目标服务器证书</label>
    <label v-for="name in ['http2', 'http3', 'websocket', 'rawtcp']" :key="name" class="field-label"><span><input type="checkbox" :checked="model.nativeOptions[name] !== false" @change="model.nativeOptions[name] = ($event.target as HTMLInputElement).checked" />启用 {{ name.toUpperCase() }}</span></label>
    <p class="debug-note">客户端仍需信任代理 CA。HTTP/3 需要支持 QUIC 的抓包模式；开启协议选项不会自动改变客户端路由。TLS 版本与加密套件可在原生选项中调整。</p>
  </details>
  <details class="tool-rule"><summary>TLS 密钥日志 / Wireshark</summary>
    <p class="debug-note">为新建 TLS 连接记录会话密钥。保存设置并重启抓包后生效。Wireshark → 首选项 → Protocols → TLS → (Pre)-Master-Secret log filename 选择该文件。密钥可解密对应抓包，请妥善保管。</p>
    <label class="field-label">密钥日志绝对路径（留空关闭）<input v-model="model.tlsKeyLog" placeholder="选择本地输出文件" /></label>
    <button class="secondary" @click="choose">新建密钥日志文件</button><button class="secondary" @click="model.tlsKeyLog = ''">关闭记录</button>
    <p v-if="error" class="notice error-notice">{{ error }}</p>
  </details>
</template>
