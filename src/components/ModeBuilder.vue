<script setup lang="ts">
import { ref } from 'vue'
import type { Settings } from '../types'
import { desktop } from '../desktop'
const model = defineModel<Settings>({ required: true })
const target = ref('http://127.0.0.1:3000')
const port = ref(8082)
const error = ref('')
const socksPort = ref(1080)
const dnsPort = ref(5353)
const wgPort = ref(51820)
const tunName = ref('mitm-tun')
const transparentPort = ref(8083)
const rawTarget = ref('tcp://127.0.0.1:9000')
const rawPort = ref(9001)
function addRaw() {
  try {
    const url = new URL(rawTarget.value)
    if (!['tcp:', 'tls:', 'udp:', 'dtls:', 'quic:', 'http3:'].includes(url.protocol) || !url.hostname || !url.port || url.username || url.password || !['', '/'].includes(url.pathname)) throw new Error('填写 tcp / tls / udp / dtls / quic / http3 地址和端口。')
    addPortMode(`reverse:${rawTarget.value.replace(/\/$/, '')}`, rawPort.value)
  } catch (reason) { error.value = String(reason) }
}
function addTun() {
  if (!/^[a-zA-Z0-9_-]{1,15}$/.test(tunName.value)) { error.value = '接口名限 1–15 位字母、数字、下划线或连字符。'; return }
  const mode = `tun:${tunName.value}`
  if (!model.value.extraModes.includes(mode)) model.value.extraModes.push(mode)
  error.value = ''
}
function addPortMode(name: string, value: number) {
  if (!Number.isInteger(value) || value < 1024 || value > 65535) { error.value = '端口必须在 1024–65535 之间。'; return }
  if (model.value.captureProxy && value === model.value.port) { error.value = '端口不能与普通代理重复。'; return }
  const mode = `${name}@${value}`
  if (!model.value.extraModes.includes(mode)) model.value.extraModes.push(mode)
  error.value = ''
}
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
  <details class="tool-rule"><summary>添加原始 TCP / UDP 反向代理</summary>
    <label class="field-label">目标协议及地址<input v-model="rawTarget" placeholder="tcp://127.0.0.1:9000" /></label><label class="field-label">监听端口<input v-model.number="rawPort" type="number" /></label>
    <button class="secondary" @click="addRaw">添加至附加模式</button><p class="debug-note">tcp / tls 捕获 TCP 数据块，udp / dtls 捕获 UDP 数据报。需要将客户端目标改为本工具监听端口；TLS / DTLS 解密需客户端信任 CA。</p>
    <p v-if="error" class="notice error-notice">{{ error }}</p>
  </details>
  <details class="tool-rule"><summary>添加 DNS 代理</summary>
    <label class="field-label">DNS 端口<input v-model.number="dnsPort" type="number" /></label>
    <label class="field-label">上游 DNS 服务器（每行一项，留空使用系统解析）<textarea :value="Array.isArray(model.nativeOptions.dns_name_servers) ? model.nativeOptions.dns_name_servers.join('\n') : ''" @input="model.nativeOptions.dns_name_servers = ($event.target as HTMLTextAreaElement).value.split('\n').filter(Boolean)" /></label>
    <label><input type="checkbox" :checked="model.nativeOptions.dns_use_hosts_file !== false" @change="model.nativeOptions.dns_use_hosts_file = ($event.target as HTMLInputElement).checked" />解析时使用 hosts 文件</label>
    <button class="secondary" @click="addPortMode('dns', dnsPort)">添加 DNS 模式</button>
    <p class="debug-note">在客户端 DNS 工具中指定本机地址及此端口。查询、应答、TTL、记录类型及返回码会在请求列表和 JSON 正文显示。应用不修改系统 DNS 设置。</p>
    <p v-if="error" class="notice error-notice">{{ error }}</p>
  </details>
  <details class="tool-rule">
    <summary>添加 WireGuard / TUN / 透明代理</summary>
    <label class="field-label">WireGuard UDP 端口<input v-model.number="wgPort" type="number" /></label>
    <button type="button" class="secondary" @click="addPortMode('wireguard', wgPort)">添加 WireGuard</button>
    <p class="debug-note">适用于外部设备或 Android 应用。监听地址应可从设备访问，防火墙需允许此 UDP 端口。密钥位于证书目录 wireguard.conf；开始抓包后在「帮助 → 运行中模式」导出客户端配置。不要将本机全部流量路由回本机 WireGuard。HTTPS 仍需信任 CA。</p>
    <template v-if="desktop?.platform === 'linux'">
      <label class="field-label">TUN 接口名<input v-model="tunName" /></label><button type="button" class="secondary" @click="addTun">添加 TUN</button>
      <p class="debug-note">Linux 专用，需要 root 或 CAP_NET_ADMIN。引擎创建虚拟接口，流量路由到该接口后才能捕获。应用不自动修改路由表。</p>
    </template><p v-else class="muted-note">TUN 模式仅支持 Linux。</p>
    <template v-if="desktop?.platform !== 'win32'">
      <label class="field-label">透明代理端口<input v-model.number="transparentPort" type="number" /></label><button type="button" class="secondary" @click="addPortMode('transparent', transparentPort)">添加透明代理</button>
      <p class="debug-note">Linux / macOS 专用，需要提前配置操作系统转发和重定向，并保留原始目标地址。该模式不支持 UDP，应用不自动修改防火墙。</p>
    </template><p v-else class="muted-note">透明代理模式不支持 Windows；可使用本地应用程序或 WireGuard。</p>
    <a href="https://docs.mitmproxy.org/stable/concepts/modes/" target="_blank" rel="noreferrer">模式与接入指引</a>
    <p v-if="error" class="notice error-notice">{{ error }}</p>
  </details>
  <details class="tool-rule">
    <summary>添加 SOCKS5 代理</summary>
    <label class="field-label">SOCKS5 端口<input v-model.number="socksPort" type="number" min="1024" max="65535" /></label>
    <p class="debug-note">在客户端选择 SOCKS5，并填写本机监听地址和此端口。HTTPS 解密仍需信任 CA；引擎暂不支持 SOCKS5 用户名密码认证。</p>
    <button type="button" class="secondary" @click="addPortMode('socks5', socksPort)">添加至附加模式</button>
    <p v-if="error" class="notice error-notice">{{ error }}</p>
  </details>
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
