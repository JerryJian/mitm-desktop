<script setup lang="ts">
import { computed } from 'vue'
import type { Message } from '../types'
import { decodeBase64 } from '../debug'
import { formFields, protobufFields } from '../content-views'
const props = defineProps<{ message: Message }>()
const mime = computed(() => props.message.contentType.split(';')[0]?.trim().toLowerCase() || '')
const image = computed(() => ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'image/bmp', 'image/x-icon'].includes(mime.value))
const preview = computed(() => {
  try {
    if (mime.value.includes('protobuf') || mime.value.includes('proto') || mime.value.includes('grpc')) {
      let data = Uint8Array.from(atob(props.message.body), c => c.charCodeAt(0))
      if (mime.value.includes('grpc')) {
        const frames = []
        while (data.length) {
          if (data.length < 5 || data[0] !== 0) throw new Error('仅支持完整、未压缩的 gRPC 消息帧。')
          const size = new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(1)
          if (data.length < size + 5) throw new Error('gRPC 消息帧不完整。')
          frames.push(protobufFields(data.slice(5, size + 5)))
          data = data.slice(size + 5)
        }
        return { protobuf: frames }
      }
      return { protobuf: [protobufFields(data)] }
    }
    if (mime.value.includes('form-urlencoded') || mime.value.includes('multipart/form-data')) return { form: formFields(decodeBase64(props.message.body), props.message.contentType) }
    return {}
  } catch (error) { return { error: String(error) } }
})
</script>
<template>
  <div class="content-preview">
    <img v-if="image" :src="`data:${mime};base64,${message.body}`" alt="响应图片预览" style="max-width:100%;object-fit:contain" />
    <template v-else-if="preview.protobuf"><p class="muted-note">无 schema 解析：仅显示字段编号和 wire type；有符号数、枚举、嵌套消息需要 .proto 才能准确解释。</p><section v-for="(frame, index) in preview.protobuf" :key="index"><b>消息 {{ index + 1 }}</b><table class="headers-table"><thead><tr><th>字段</th><th>Wire type</th><th>值</th></tr></thead><tbody><tr v-for="(field, i) in frame" :key="i"><td>{{ field.number }}</td><td>{{ field.wire }}</td><td><pre>{{ field.value }}</pre></td></tr></tbody></table></section></template>
    <table v-else-if="preview.form" class="headers-table"><thead><tr><th>字段</th><th>值</th></tr></thead><tbody><tr v-for="([name, value], index) in preview.form" :key="index"><th>{{ name }}</th><td><pre>{{ value }}</pre></td></tr></tbody></table>
    <p v-else class="notice">{{ preview.error || '该类型暂无专用预览，请选择格式化、原始或十六进制视图。' }}</p>
  </div>
</template>
