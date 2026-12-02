<script setup lang="ts">
import type { Settings } from '../types'
const model = defineModel<Settings>({ required: true })
function list(name: string) { const value = model.value.nativeOptions[name]; return Array.isArray(value) ? value.join('\n') : '' }
function update(name: string, value: string) { model.value.nativeOptions[name] = value.split('\n').map(line => line.trim()).filter(Boolean) }
</script>
<template>
  <details class="tool-rule">
    <summary>代理认证与域名规则</summary>
    <label class="field-label">客户端代理认证<input type="password" autocomplete="off" :value="model.nativeOptions.proxyauth || ''" placeholder="留空关闭；username:password；any；@htpasswd 文件" @input="model.nativeOptions.proxyauth = ($event.target as HTMLInputElement).value || null" /><small>HTTP Basic 认证，凭证不转发给目标服务器。SOCKS5 不支持此认证。</small></label>
    <label class="field-label">上游代理认证<input type="password" autocomplete="off" :value="model.nativeOptions.upstream_auth || ''" placeholder="username:password" @input="model.nativeOptions.upstream_auth = ($event.target as HTMLInputElement).value || null" /></label>
    <label class="field-label">仅捕获这些域名（正则，每行一项）<textarea :value="list('allow_hosts')" rows="3" placeholder="example\.com:443" @input="update('allow_hosts', ($event.target as HTMLTextAreaElement).value)" /></label>
    <label class="field-label">忽略这些域名（正则，每行一项）<textarea :value="list('ignore_hosts')" rows="3" placeholder="private\.example\.com" @input="update('ignore_hosts', ($event.target as HTMLTextAreaElement).value)" /><small>未解密连接可能无法用域名匹配，以引擎可见的目标地址为准。保存并重启抓包生效。</small></label>
  </details>
</template>
