<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Message } from '../types'
import { decodeBase64 } from '../debug'
import { formFields, inspectProtobuf, messageContentType, decodeJwt, previewText } from '../content-views'
import type { PreviewFormat } from '../content-views'
import JsonCode from './JsonCode.vue'
import XmlCode from './XmlCode.vue'
import CodeViewer from './CodeViewer.vue'
const props = defineProps<{ message: Message; format: PreviewFormat; wrap?: boolean }>()
const contentType = computed(() => messageContentType(props.message))
const mime = computed(() => contentType.value.split(';')[0]?.trim().toLowerCase() || '')
const image = computed(() => props.format === 'image' && ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'image/bmp', 'image/x-icon', 'image/vnd.microsoft.icon', 'image/svg+xml'].includes(mime.value))
const imageError = ref('')
watch(() => props.message.body, () => { imageError.value = '' })
function claimDate(value: unknown) {
  const date = new Date(Number(value) * 1000)
  return Number.isFinite(date.getTime()) ? date.toISOString() : '日期超出有效范围'
}
const preview = computed(() => {
  try {
    if (props.format === 'jwt') return { jwt: decodeJwt(decodeBase64(props.message.body)) }
    if (props.format === 'json') return { json: JSON.stringify(JSON.parse(decodeBase64(props.message.body)), null, 2) }
    if (props.format === 'text') return { text: decodeBase64(props.message.body) }
    if (props.format.startsWith('code:')) return { code: decodeBase64(props.message.body) }
    if (props.format === 'html' || (props.format === 'xml' && /^\s*<!doctype\s+html(?:\s|>)/i.test(decodeBase64(props.message.body)))) return { html: decodeBase64(props.message.body) }
    if (props.format === 'xml') return { xml: previewText(props.message, 'xml') }
    if (props.format === 'protobuf') {
      let data = Uint8Array.from(atob(props.message.body), c => c.charCodeAt(0))
      if (mime.value.includes('grpc')) {
        const frames = []
        while (data.length) {
          if (data.length < 5 || data[0] !== 0) throw new Error('仅支持完整、未压缩的 gRPC 消息帧。')
          const size = new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(1)
          if (data.length < size + 5) throw new Error('gRPC 消息帧不完整。')
          frames.push(inspectProtobuf(data.slice(5, size + 5)))
          data = data.slice(size + 5)
        }
        return { protobuf: frames }
      }
      return { protobuf: [inspectProtobuf(data)] }
    }
    if (props.format === 'form') return { form: formFields(decodeBase64(props.message.body), contentType.value.toLowerCase().includes('multipart/form-data') ? contentType.value : 'application/x-www-form-urlencoded') }
    return {}
  } catch (error) { return { error: String(error) } }
})
</script>
<template>
  <div class="content-preview" :class="{ 'wrap-body': wrap }">
    <template v-if="image"><img :src="`data:${mime};base64,${message.body}`" alt="正文图片预览" style="max-width:100%;object-fit:contain" @error="imageError = '图片解码失败，请使用原始或十六进制视图。'" /><p v-if="imageError" class="notice">{{ imageError }}</p></template>
    <template v-else-if="preview.jwt"><p class="debug-note">JWT 仅解码展示，未验证签名。</p><h4>Header</h4><JsonCode :wrap="wrap" :text="JSON.stringify(preview.jwt.header, null, 2)" /><h4>Payload</h4><JsonCode :wrap="wrap" :text="JSON.stringify(preview.jwt.payload, null, 2)" /><table class="headers-table"><tbody><tr v-for="claim in ['iat', 'nbf', 'exp'].filter(key => typeof preview.jwt!.payload[key] === 'number')" :key="claim"><th>{{ claim }}</th><td>{{ claimDate(preview.jwt.payload[claim]) }}</td></tr></tbody></table><h4>Signature（Base64URL）</h4><pre>{{ preview.jwt.signature || '（空签名）' }}</pre></template>
    <JsonCode v-else-if="preview.json !== undefined" :wrap="wrap" :text="preview.json" />
    <XmlCode v-else-if="preview.xml !== undefined" :wrap="wrap" :text="preview.xml" />
    <CodeViewer v-else-if="preview.html !== undefined" :wrap="wrap" :text="preview.html" language="html" label="HTML 预览" />
    <CodeViewer v-else-if="preview.text !== undefined" :wrap="wrap" :text="preview.text" label="文本预览" />
    <CodeViewer v-else-if="preview.code !== undefined" :wrap="wrap" :text="preview.code" :language="format as `code:${string}`" :label="`${format.slice(5)} 预览`" />
    <template v-else-if="preview.protobuf"><p class="muted-note">无 schema 解析：仅显示字段编号和 wire type；有符号数、枚举、嵌套消息需要 .proto 才能准确解释。</p><section v-for="(frame, index) in preview.protobuf" :key="index"><b>消息 {{ index + 1 }}</b><p v-if="frame.error" class="notice error-notice">{{ frame.error }} 已保留此前读取的字段；这不代表整段数据是有效 Protobuf。请确认正文是否完整、Content-Type 是否正确，以及是否存在自定义封装、压缩或加密。</p><table v-if="frame.fields.length" class="headers-table"><thead><tr><th>字段</th><th>Wire type</th><th>值</th></tr></thead><tbody><tr v-for="(field, i) in frame.fields" :key="i"><td>{{ field.number }}</td><td>{{ field.wire }}</td><td><pre>{{ field.value }}</pre></td></tr></tbody></table></section></template>
    <table v-else-if="preview.form" class="headers-table"><thead><tr><th>字段</th><th>值</th></tr></thead><tbody><tr v-for="([name, value], index) in preview.form" :key="index"><th>{{ name }}</th><td><pre>{{ value }}</pre></td></tr></tbody></table>
    <template v-else><p class="notice">{{ preview.error || '该内容无法按所选格式预览，请切换格式、原始或十六进制视图。' }}</p><pre>{{ decodeBase64(message.body) }}</pre></template>
  </div>
</template>
