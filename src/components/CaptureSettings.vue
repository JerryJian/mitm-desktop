<script setup lang="ts">
import { ref } from 'vue'
import type { Settings } from '../types'
import { desktop } from '../desktop'
import CaptureOptions from './CaptureOptions.vue'
import ModeBuilder from './ModeBuilder.vue'
import AccessSettings from './AccessSettings.vue'
import TlsSettings from './TlsSettings.vue'
import ServerReplay from './ServerReplay.vue'
import PluginSettings from './PluginSettings.vue'
const model = defineModel<Settings>({ required: true })
const section = ref('basic')
const error = ref('')
const sections = [
  ['basic', '基础抓包'], ['modes', '附加模式'], ['access', '认证与域名'],
  ['tls', 'TLS / 证书'], ['replay', '服务端重放'], ['plugins', '插件'], ['engine', '引擎路径'],
]
async function pickEngine() {
  try { const file = await desktop?.pickExecutable(); if (file) model.value.executable = file }
  catch (reason) { error.value = String(reason) }
}
</script>
<template>
  <div class="settings-split">
    <nav class="settings-section-nav" aria-label="抓包转发分类"><button v-for="[key, label] in sections" :key="key" :class="{ active: section === key }" :aria-pressed="section === key" @click="section = key!">{{ label }}</button></nav>
    <div class="settings-section-content">
      <section v-show="section === 'basic'"><h3>基础抓包</h3><p class="debug-note">选择抓包方式，可以同时启用。保存后下次启动生效。</p><CaptureOptions v-model="model" />
        <div class="settings-field-grid"><label class="field-label">监听地址<input v-model="model.listenHost" placeholder="127.0.0.1" /></label><label v-if="model.captureProxy" class="field-label">代理端口<input v-model.number="model.port" type="number" min="1024" max="65535" /></label></div>
      </section>
      <section v-show="section === 'modes'"><h3>附加抓包模式</h3><p class="debug-note">按需添加监听服务。各服务请分配独立端口，避免与普通代理冲突。</p>
        <label class="field-label">附加抓包模式（每行一项）<textarea rows="3" :value="model.extraModes.join('\n')" placeholder="reverse:https://example.com@8082" @input="model.extraModes = ($event.target as HTMLTextAreaElement).value.split('\n').filter(Boolean)" /></label>
        <ModeBuilder v-model="model" />
      </section>
      <section v-show="section === 'access'"><h3>认证与域名</h3><AccessSettings v-model="model" /></section>
      <section v-show="section === 'tls'"><h3>TLS / 证书</h3><TlsSettings v-model="model" /></section>
      <section v-show="section === 'replay'"><ServerReplay v-model="model" /></section>
      <section v-show="section === 'plugins'"><h3>插件管理</h3><PluginSettings v-model="model" /></section>
      <section v-show="section === 'engine'"><h3>引擎路径</h3><p class="debug-note">默认自动检测系统安装的 mitmdump，也可指定可执行文件。</p>
        <label class="field-label">mitmdump 可执行文件<span class="path-input"><input v-model="model.executable" placeholder="自动检测系统安装位置" /><button title="选择可执行文件" @click="pickEngine">选择</button></span></label><p v-if="error" class="notice error-notice">{{ error }}</p>
      </section>
    </div>
  </div>
</template>
