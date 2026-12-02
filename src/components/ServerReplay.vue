<script setup lang="ts">
import { ref } from 'vue'
import type { Flow, Settings } from '../types'
import { desktop } from '../desktop'
const props = defineProps<{ flows?: Flow[]; running?: boolean }>()
const model = defineModel<Settings>({ required: false })
const reuse = ref(true), extra = ref('forward'), status = ref(''), busy = ref(false)
async function control(stop = false) {
  if (!desktop) return
  busy.value = true
  try {
    const result = await desktop.control({ action: 'serverReplay', flows: props.flows, stop, reuse: reuse.value, extra: extra.value })
    status.value = `当前可重放响应数：${result.serverReplayCount}`
  } catch (error) { status.value = String(error) } finally { busy.value = false }
}
async function addFile() {
  try {
    const file = await desktop?.pickLocalFile()
    if (!file || !model.value) return
    const files = model.value.nativeOptions.server_replay
    model.value.nativeOptions.server_replay = [...(Array.isArray(files) ? files : []), file]
  } catch (error) { status.value = String(error) }
}
</script>
<template>
  <section class="tool-rule">
    <h3>服务端重放 / 模拟服务</h3><p class="debug-note">按 URL、方法和请求正文匹配录制响应，默认忽略请求报文头。匹配成功直接返回录制响应，不访问目标服务。仅当前引擎有效。</p>
    <template v-if="model">
      <button class="secondary" @click="addFile">选择启动时加载的 .mitm 文件</button>
      <label class="field-label">录制文件路径（每行一项）<textarea :value="Array.isArray(model.nativeOptions.server_replay) ? model.nativeOptions.server_replay.join('\n') : ''" @input="model.nativeOptions.server_replay = ($event.target as HTMLTextAreaElement).value.split('\n').filter(Boolean)" /></label>
      <label><input type="checkbox" :checked="!!model.nativeOptions.server_replay_reuse" @change="model.nativeOptions.server_replay_reuse = ($event.target as HTMLInputElement).checked" />重复使用录制响应</label>
      <label class="field-label">未匹配请求<select :value="model.nativeOptions.server_replay_extra || 'forward'" @change="model.nativeOptions.server_replay_extra = ($event.target as HTMLSelectElement).value"><option value="forward">正常转发</option><option value="kill">断开连接</option><option value="404">返回 404</option><option value="500">返回 500</option></select></label>
      <label><input type="checkbox" :checked="model.nativeOptions.server_replay_refresh !== false" @change="model.nativeOptions.server_replay_refresh = ($event.target as HTMLInputElement).checked" />刷新录制响应日期与 Cookie 过期时间</label>
      <label v-for="[name, label] in [['server_replay_use_headers', '参与匹配的报文头'], ['server_replay_ignore_params', '忽略的查询参数'], ['server_replay_ignore_payload_params', '忽略的表单参数']]" :key="name" class="field-label">{{ label }}（每行一项）<textarea :value="Array.isArray(model.nativeOptions[name!]) ? (model.nativeOptions[name!] as string[]).join('\n') : ''" @input="model.nativeOptions[name!] = ($event.target as HTMLTextAreaElement).value.split('\n').filter(Boolean)" /></label>
      <label v-for="[name, label] in [['server_replay_ignore_content', '忽略请求正文'], ['server_replay_ignore_host', '忽略目标主机'], ['server_replay_ignore_port', '忽略目标端口']]" :key="name" class="field-label"><span><input type="checkbox" :checked="!!model.nativeOptions[name!]" @change="model.nativeOptions[name!] = ($event.target as HTMLInputElement).checked" />{{ label }}</span></label>
    </template>
    <template v-else>
      <label><input v-model="reuse" type="checkbox" />重复使用响应</label><label class="field-label">未匹配请求<select v-model="extra"><option value="forward">正常转发</option><option value="kill">断开连接</option><option value="404">返回 404</option><option value="500">返回 500</option></select></label>
      <div class="modal-actions"><button class="secondary" :disabled="!running || busy || !flows?.length" @click="control()">用当前筛选结果启动模拟</button><button class="secondary" :disabled="!running || busy" @click="control(true)">停止服务端重放</button></div>
    </template>
    <p v-if="status" class="notice">{{ status }}</p>
  </section>
</template>
