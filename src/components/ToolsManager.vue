<script setup lang="ts">
import { ref } from 'vue'
import { Plus, Trash2, FolderOpen } from '@lucide/vue'
import type { ToolConfig } from '../types'
import { desktop } from '../desktop'
import { encodeText, decodeBase64, emptyTools } from '../debug'
const props = defineProps<{ config: ToolConfig; busy: boolean; running: boolean }>()
const emit = defineEmits<{ save: [value: ToolConfig]; close: [] }>()
const draft = ref<ToolConfig>(JSON.parse(JSON.stringify(props.config)))
const tab = ref<keyof ToolConfig>('breakpoints')
const error = ref('')
async function exportRules() {
  try { await desktop?.saveDataFile('debug-rules.json', encodeText(JSON.stringify({ format: 'mitm-desktop-rules', version: 1, tools: draft.value }, null, 2))) }
  catch (reason) { error.value = String(reason) }
}
async function importRules() {
  try {
    const file = await desktop?.readDataFile()
    if (!file) return
    const value = JSON.parse(decodeBase64(file.content))
    if (value.format !== 'mitm-desktop-rules' || value.version !== 1 || !value.tools ||
      Object.keys(emptyTools()).some(group => !Array.isArray(value.tools[group]))) throw new Error('无效的调试规则文件。')
    for (const group of Object.keys(emptyTools())) {
      const ids = new Set()
      if (value.tools[group].length > 200) throw new Error('每类规则最多支持 200 项。')
      for (const rule of value.tools[group]) {
        if (!rule || typeof rule.id !== 'string' || ids.has(rule.id) || typeof rule.enabled !== 'boolean' || typeof rule.filter !== 'string' ||
            (group === 'breakpoints' && !['request', 'response'].includes(rule.stage)) ||
            (group === 'mapLocal' && (typeof rule.file !== 'string' || !Number.isInteger(rule.statusCode) || typeof rule.contentType !== 'string')) ||
            (group === 'mapRemote' && typeof rule.url !== 'string')) throw new Error('规则字段格式无效。')
        ids.add(rule.id)
      }
    }
    draft.value = value.tools
    error.value = ''
  } catch (reason) { error.value = String(reason) }
}
function add() {
  const base = { id: crypto.randomUUID(), enabled: true, filter: '~u example.com' }
  if (tab.value === 'breakpoints') draft.value.breakpoints.push({ ...base, stage: 'request' })
  else if (tab.value === 'mapLocal') draft.value.mapLocal.push({ ...base, file: '', statusCode: 200, contentType: '' })
  else draft.value.mapRemote.push({ ...base, url: 'https://example.com/' })
}
async function choose(index: number) {
  try {
    const file = await desktop?.pickLocalFile()
    if (file) draft.value.mapLocal[index]!.file = file
  } catch (reason) { error.value = String(reason) }
}
function move(index: number, direction: number) {
  const items = draft.value[tab.value]
  const other = index + direction
  if (other < 0 || other >= items.length) return
  ;[items[index], items[other]] = [items[other]!, items[index]!]
}
</script>
<template>
  <div class="tools-manager">
    <div class="settings-tabs"><button v-for="[value, label] in [['breakpoints', '断点拦截'], ['mapLocal', 'Map Local 本地映射'], ['mapRemote', 'Map Remote 远程映射']]" :key="value" :class="{ active: tab === value }" @click="tab = value as keyof ToolConfig">{{ label }}</button></div>
    <p class="debug-note">匹配条件使用 mitmproxy 过滤表达式：<code>~u /api/</code> 匹配 URL，<code>~d example.com</code> 匹配域名，<code>~m POST</code> 匹配方法。可用 &amp;、|、! 组合。映射按顺序使用首条匹配规则。</p>
    <div class="modal-actions"><button class="secondary" @click="add"><Plus :size="14" />添加规则</button><button class="secondary" :disabled="!desktop" @click="importRules">导入规则</button><button class="secondary" :disabled="!desktop" @click="exportRules">导出规则</button></div>
    <div class="tool-rule-list">
      <article v-for="(rule, index) in draft[tab]" :key="rule.id" class="tool-rule">
        <div class="rule-heading"><label><input v-model="rule.enabled" type="checkbox" />启用规则 {{ index + 1 }}</label><div><button class="icon-button" title="上移规则" :disabled="index === 0" @click="move(index, -1)">↑</button><button class="icon-button" title="下移规则" :disabled="index === draft[tab].length - 1" @click="move(index, 1)">↓</button><button class="icon-button" title="删除规则" @click="draft[tab].splice(index, 1)"><Trash2 :size="14" /></button></div></div>
        <label class="field-label">匹配条件<input v-model="rule.filter" placeholder="~u /api/" /></label>
        <label v-if="'stage' in rule" class="field-label">拦截阶段<select v-model="rule.stage"><option value="request">请求：发送至服务器前</option><option value="response">响应：返回客户端前</option></select></label>
        <template v-if="'file' in rule">
          <label class="field-label">本地文件<span class="path-input"><input v-model="rule.file" placeholder="选择完整文件路径" /><button title="选择本地文件" @click="choose(index)"><FolderOpen :size="16" /></button></span></label>
          <div class="editor-request-line"><label class="field-label">响应状态码<input v-model.number="rule.statusCode" type="number" min="200" max="599" /></label><label class="field-label">Content-Type<input v-model="rule.contentType" placeholder="留空根据文件扩展名推断" /></label></div>
        </template>
        <label v-if="'url' in rule" class="field-label">目标完整 URL<input v-model="rule.url" placeholder="https://target.example.com/api" /><small>完整替换原请求地址（含路径与查询参数），保留方法与正文。</small></label>
      </article>
      <p v-if="!draft[tab].length" class="muted-note">尚无规则。</p>
    </div>
    <div v-if="error" class="notice error-notice">{{ error }}</div>
    <p class="debug-note">{{ running ? '保存后立即应用于新请求；已暂停请求需要手动放行或终止。' : '停止状态保存后，下次启动引擎生效。表达式语法由 mitmproxy 校验。' }}响应断点会先缓冲正文，不适合无限流。</p>
    <div class="modal-actions"><button class="secondary" @click="emit('close')">取消</button><button class="primary" :disabled="busy" @click="emit('save', JSON.parse(JSON.stringify(draft)))">保存规则</button></div>
  </div>
</template>
