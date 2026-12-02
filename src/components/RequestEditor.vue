<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Flow, Header, ReplayRequest } from '../types'
import { decodeBase64, encodeText, parseHeaders } from '../debug'
const props = defineProps<{ flow: Flow; mode: 'replay' | 'request' | 'response'; busy: boolean }>()
const emit = defineEmits<{ submit: [edit: ReplayRequest | { statusCode: number; headers: Header[]; body: string }]; close: [] }>()
const message = props.mode === 'response' ? props.flow.response! : props.flow.request
const method = ref(props.flow.request.method)
const url = ref(props.flow.request.url)
const status = ref(props.flow.response?.statusCode || 200)
const headers = ref(message.headers.filter(([name]) => !name.startsWith(':')).map(([name, value]) => `${name}: ${value}`).join('\n'))
const encoding = ref<'text' | 'base64'>(!message.body || /text|json|xml|javascript|form/.test(message.contentType) ? 'text' : 'base64')
const body = ref(encoding.value === 'text' ? decodeBase64(message.body) : message.body)
const originalText = body.value
const originalEncoding = encoding.value
const error = ref('')
const title = computed(() => props.mode === 'replay' ? '编辑并重发请求' : props.mode === 'request' ? '修改请求并放行' : '修改响应并放行')
function changeEncoding(event: Event) {
  try {
    const next = (event.target as HTMLSelectElement).value as 'text' | 'base64'
    if (next === encoding.value) return
    body.value = next === 'base64' ? encodeText(body.value) : decodeBase64(body.value)
    encoding.value = next; error.value = ''
  } catch { error.value = 'Base64 正文无效。' }
}
function submit() {
  try {
    const encoded = encoding.value === 'base64' ? body.value : originalEncoding === 'text' && body.value === originalText ? message.body : encodeText(body.value)
    atob(encoded)
    const parsed = parseHeaders(headers.value)
    error.value = ''
    if (props.mode === 'response') emit('submit', { statusCode: status.value, headers: parsed, body: encoded })
    else emit('submit', { method: method.value, url: url.value, headers: parsed, body: encoded, sourceId: props.flow.id })
  } catch (reason) { error.value = reason instanceof Error ? reason.message : String(reason) }
}
</script>
<template>
  <div class="request-editor">
    <h3>{{ title }}</h3>
    <div v-if="mode !== 'response'" class="editor-request-line"><label class="field-label">方法<input v-model="method" aria-label="请求方法" /></label><label class="field-label">请求地址<input v-model="url" aria-label="请求地址" /></label></div>
    <label v-else class="field-label">响应状态码<input v-model.number="status" type="number" min="100" max="599" /></label>
    <label class="field-label">报文头<textarea v-model="headers" aria-label="编辑报文头" rows="6" spellcheck="false" /><small>每行“名称: 值”，允许重复名称。Content-Length 自动计算；重发时 Host 根据 URL 更新。</small></label>
    <label class="field-label">正文编码<select :value="encoding" aria-label="正文编码" @change="changeEncoding"><option value="text">UTF-8 文本</option><option value="base64">Base64（二进制）</option></select></label>
    <textarea v-model="body" class="editor-body" aria-label="编辑正文" rows="12" spellcheck="false" />
    <div v-if="error" class="notice error-notice">{{ error }}</div>
    <p class="debug-note">{{ mode === 'replay' ? '发送后创建独立请求，保留原请求。重发使用当前引擎的代理、TLS 和映射规则，不触发桌面断点。' : '修改后作用于当前等待中的连接。二进制正文请使用 Base64 编码。' }}</p>
    <div class="modal-actions"><button class="secondary" @click="emit('close')">取消</button><button class="primary" :disabled="busy" @click="submit">{{ mode === 'replay' ? '发送请求' : '保存并放行' }}</button></div>
  </div>
</template>
