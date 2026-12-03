<script setup lang="ts">
import { ref } from 'vue'
import type { Flow, ReplayRequest } from '../types'
import { parseCurl } from '../curl-import'
import RequestEditor from './RequestEditor.vue'
defineProps<{ busy: boolean; needsEngineStart?: boolean }>()
const emit = defineEmits<{ submit: [request: ReplayRequest]; close: []; editing: [value: boolean] }>()
const source = ref('')
const error = ref('')
const flow = ref<Flow>()
function parse() {
  try {
    const request = parseCurl(source.value), url = new URL(request.url), now = Date.now() / 1000
    flow.value = { id: crypto.randomUUID(), request: { ...request, host: url.hostname, port: Number(url.port || (url.protocol === 'https:' ? 443 : 80)),
      path: url.pathname + url.search, scheme: url.protocol.slice(0, -1), bodySize: atob(request.body).length,
      contentType: request.headers.find(([name]) => name.toLowerCase() === 'content-type')?.[1] || '', httpVersion: 'HTTP/1.1', truncated: false, timestampStart: now, timestampEnd: now },
      response: null, error: null, client: '', server: '' }
    error.value = ''
    emit('editing', true)
  } catch (reason) { error.value = String(reason) }
}
</script>
<template>
  <RequestEditor v-if="flow" :flow="flow" mode="replay" :busy="busy" :needs-engine-start="needsEngineStart" @submit="emit('submit', $event as ReplayRequest)" @close="flow = undefined; emit('editing', false)" />
  <div v-else class="curl-import">
    <p class="debug-note">粘贴 Bash / zsh 格式的 cURL。只解析请求数据，不执行 shell；解析后可编辑并确认发送。客户端 TLS、代理及重定向参数使用当前引擎设置。</p>
    <label class="field-label">cURL 命令<textarea v-model="source" class="curl-command-input" rows="10" aria-label="cURL 命令" spellcheck="false" placeholder="curl 'https://example.com/api' -H 'Accept: application/json'" /></label>
    <p v-if="error" class="notice error-notice">{{ error }}</p>
    <div class="modal-actions"><button class="secondary" @click="emit('close')">取消</button><button class="primary" @click="parse">解析并编辑</button></div>
  </div>
</template>
