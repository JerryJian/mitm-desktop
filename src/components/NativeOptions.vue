<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { EngineOptions, NativeValue, Settings } from '../types'
import { desktop } from '../desktop'
import ModeSwitch from './ModeSwitch.vue'
const model = defineModel<Settings>({ required: true })
const labels: Record<string, string> = {
  ssl_insecure: '不验证目标服务器证书', ssl_verify_upstream_trusted_ca: '上游信任 CA',
  tls_version_client_min: '客户端最低 TLS 版本', tls_version_server_min: '服务端最低 TLS 版本',
  client_certs: '客户端证书', certs: '自定义证书', cert_passphrase: '私钥密码',
  http2: 'HTTP/2', http3: 'HTTP/3', websocket: 'WebSocket', rawtcp: '原始 TCP',
  anticache: '禁用客户端缓存', anticomp: '请求不压缩响应', normalize_outbound_headers: '规范化出站报文头',
  ignore_hosts: '忽略的域名', allow_hosts: '仅捕获指定域名', block_list: '阻断规则',
  block_global: '阻止公网客户端', block_private: '阻止内网客户端', connection_strategy: '连接策略',
  upstream_cert: '获取上游证书', upstream_auth: '上游代理认证（username:password）', proxyauth: '客户端代理认证',
  body_size_limit: '正文大小上限', stream_large_bodies: '流式转发阈值', store_streamed_bodies: '保留流式正文',
  map_local: '本地映射规则', map_remote: '远程映射规则', modify_headers: '报文头修改规则', modify_body: '正文替换规则',
  client_replay: '客户端重放文件', server_replay: '服务端重放文件', save_stream_file: '原生保存文件',
  rfile: '启动读取文件', scripts: '附加插件脚本路径', dns_name_servers: 'DNS 服务器', dns_use_hosts_file: 'DNS 使用 hosts',
  ssl_verify_upstream_trusted_confdir: '上游信任证书目录', tls_version_client_max: '客户端最高 TLS 版本',
  tls_version_server_max: '服务端最高 TLS 版本', ciphers_client: '客户端 TLS 加密套件',
  ciphers_server: '服务端 TLS 加密套件', tcp_hosts: '按原始 TCP 处理的域名', udp_hosts: '按原始 UDP 处理的域名',
  stream_websockets: 'WebSocket 流式转发', save_stream_filter: '原生保存过滤表达式',
  keep_host_header: '保留 Host 报文头', http2_ping_keepalive: 'HTTP/2 保活间隔',
}
const defaults: Record<string, NativeValue> = { stream_large_bodies: '2m', store_streamed_bodies: true }
const groups = ['常用', 'TLS / 证书', 'HTTP / 连接', '过滤 / DNS', '映射 / 修改', '重放 / 存储', '全部']
const common = new Set(['ssl_insecure', 'http2', 'http3', 'websocket', 'anticache', 'anticomp', 'ignore_hosts', 'allow_hosts', 'body_size_limit', 'stream_large_bodies', 'upstream_auth', 'proxyauth', 'save_stream_file'])
function category(name: string) {
  if (/ssl|tls|cert|cipher/.test(name)) return 'TLS / 证书'
  if (/map_|modify_/.test(name)) return '映射 / 修改'
  if (/replay|save_|stream_|rfile|readfile/.test(name)) return '重放 / 存储'
  if (/hosts|block_|dns_/.test(name)) return '过滤 / DNS'
  return 'HTTP / 连接'
}
const schema = ref<EngineOptions>()
const error = ref('')
const query = ref('')
const group = ref('常用')
const changedOnly = ref(false)
let generation = 0
async function load() {
  const current = ++generation
  error.value = ''; schema.value = undefined
  try {
    if (!desktop) throw new Error('请在桌面应用中读取 mitmdump 原生选项。')
    const result = await desktop.engineOptions(model.value.executable)
    if (generation === current) schema.value = result
  } catch (reason) { if (generation === current) error.value = String(reason) }
}
watch(() => model.value.executable, load, { immediate: true })
const items = computed(() => Object.entries(schema.value?.options || {}).filter(([name, option]) =>
  (group.value === '全部' || (group.value === '常用' ? common.has(name) : category(name) === group.value)) &&
  (!changedOnly.value || Object.hasOwn(model.value.nativeOptions, name)) &&
  `${name} ${labels[name] || ''} ${option.help}`.toLowerCase().includes(query.value.toLowerCase()),
).map(([name, option]) => ({
  name, option, label: labels[name] || name, custom: Object.hasOwn(model.value.nativeOptions, name),
  value: Object.hasOwn(model.value.nativeOptions, name) ? model.value.nativeOptions[name]! : defaults[name] ?? option.default,
  managed: model.value.upstreamEnabled && ['connection_strategy', 'upstream_cert'].includes(name) ? '二级代理启用时由桌面管理。' : option.managed,
})))
function set(name: string, value: NativeValue) { model.value.nativeOptions = { ...model.value.nativeOptions, [name]: value } }
function reset(name: string) { const next = { ...model.value.nativeOptions }; delete next[name]; model.value.nativeOptions = next }
function inputValue(event: Event) { return (event.target as HTMLInputElement).value }
</script>
<template>
  <section class="native-options">
    <div class="native-summary"><span>{{ schema ? `mitmdump ${schema.version} · ${Object.keys(schema.options).length} 项原生配置` : error ? '读取失败' : '正在读取配置…' }}</span><button class="text-button" @click="model.nativeOptions = {}">清除全部自定义</button><button class="text-button" @click="load">重新读取</button></div>
    <div class="native-search"><input v-model="query" aria-label="搜索原生选项" placeholder="搜索选项名、中文名称或引擎说明" /><label><input v-model="changedOnly" type="checkbox" />仅已修改</label></div>
    <div class="native-groups"><button v-for="value in groups" :key="value" :class="{ active: group === value }" @click="group = value">{{ value }}</button></div>
    <div v-if="error" class="notice error-notice">{{ error }}</div><p class="native-hint">勾选“自定义”后修改，保存后重新开始抓包生效。列表选项每行一项。</p>
    <div class="native-option-list"><div v-for="item in items" :key="item.name" class="native-option">
      <div class="native-option-title"><strong>{{ item.label }}</strong><label><input type="checkbox" :aria-label="`自定义 ${item.name}`" :checked="item.custom" :disabled="!!item.managed" @change="($event.target as HTMLInputElement).checked ? set(item.name, item.value) : reset(item.name)" />自定义</label></div>
      <div class="native-option-meta"><code>{{ item.name }}</code><span>{{ item.option.type }}</span><button class="text-button" :disabled="!item.custom" @click="reset(item.name)">恢复默认</button></div>
      <p v-if="item.managed" class="native-managed">{{ item.managed }}</p>
      <ModeSwitch v-else-if="item.option.type === 'bool'" :label="item.label" :checked="Boolean(item.value)" :disabled="!item.custom" @change="set(item.name, !item.value)" />
      <textarea v-else-if="item.option.type === 'sequence of str'" :aria-label="item.label" :disabled="!item.custom" rows="3" :value="Array.isArray(item.value) ? item.value.join('\n') : ''" @input="set(item.name, inputValue($event).split('\n').filter(Boolean))" />
      <select v-else-if="item.option.choices?.length" :aria-label="item.label" :disabled="!item.custom" :value="item.value === null ? '__unset__' : item.value" @change="set(item.name, inputValue($event) === '__unset__' ? null : inputValue($event))"><option v-if="item.option.type.startsWith('optional')" value="__unset__">未设置</option><option v-for="choice in item.option.choices" :key="choice">{{ choice }}</option></select>
      <input v-else-if="item.option.type.includes('int')" :aria-label="item.label" type="number" :disabled="!item.custom" :value="item.value ?? ''" @input="set(item.name, inputValue($event) === '' ? null : Number(inputValue($event)))" />
      <div v-else class="native-string"><input :aria-label="item.label" :type="/auth|password|passphrase/.test(item.name) ? 'password' : 'text'" autocomplete="off" :disabled="!item.custom" :value="item.value ?? ''" @input="set(item.name, inputValue($event))" /><button v-if="item.option.type.startsWith('optional')" class="text-button" :disabled="!item.custom" @click="set(item.name, null)">置空</button></div>
      <details><summary>说明 / 默认值</summary><p class="native-help">{{ item.option.help }}</p><p class="native-default">引擎默认：{{ JSON.stringify(item.option.default) }}<template v-if="Object.hasOwn(defaults, item.name)">；桌面默认：{{ JSON.stringify(defaults[item.name]) }}</template></p></details>
    </div></div>
  </section>
</template>
