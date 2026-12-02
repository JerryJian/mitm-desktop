<script setup lang="ts">
import { ref } from 'vue'
import { desktop } from '../desktop'
import type { ControlResult } from '../types'
import { encodeText } from '../debug'
const servers = ref<NonNullable<ControlResult['servers']>>([])
const error = ref('')
async function load() {
  try { servers.value = (await desktop?.control({ action: 'status' }))?.servers || []; error.value = '' }
  catch (reason) { error.value = String(reason) }
}
async function save(content: string) {
  try { await desktop?.saveDataFile('wireguard-client.conf', encodeText(content)) }
  catch (reason) { error.value = String(reason) }
}
</script>
<template>
  <details class="tool-rule" @toggle="($event.target as HTMLDetailsElement).open && load()">
    <summary>运行中模式 / WireGuard 客户端配置</summary>
    <button class="text-button" @click="load">刷新接入信息</button>
    <article v-for="server in servers" :key="server.full_spec" class="tool-rule">
      <b>{{ server.full_spec }}</b><span> · {{ server.is_running ? '运行中' : '未运行' }}</span>
      <p v-if="server.last_exception" class="danger-text">{{ server.last_exception }}</p>
      <p v-if="server.tun_name">TUN 接口：{{ server.tun_name }}</p>
      <template v-if="server.wireguard_conf"><p class="debug-note">导入到目标设备的 WireGuard 客户端；Endpoint 必须为设备可达的本机 IP。配置含客户端私钥，请勿公开。</p><pre style="white-space:pre-wrap">{{ server.wireguard_conf }}</pre><button class="secondary" @click="save(server.wireguard_conf)">导出客户端配置</button></template>
    </article>
    <p v-if="error" class="notice error-notice">{{ error }}</p>
  </details>
</template>
