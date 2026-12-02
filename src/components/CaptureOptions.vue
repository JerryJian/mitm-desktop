<script setup lang="ts">
import type { Settings } from '../types'
import ModeSwitch from './ModeSwitch.vue'
import { desktop } from '../desktop'
import ModeBuilder from './ModeBuilder.vue'
import AccessSettings from './AccessSettings.vue'
import PluginSettings from './PluginSettings.vue'
import ServerReplay from './ServerReplay.vue'
import TlsSettings from './TlsSettings.vue'
const model = defineModel<Settings>({ required: true })
</script>
<template>
  <div class="capture-options">
    <ModeBuilder v-model="model" />
    <AccessSettings v-model="model" />
    <PluginSettings v-model="model" />
    <TlsSettings v-model="model" />
    <ServerReplay v-model="model" />
    <div class="mode-option"><ModeSwitch label="代理" :checked="model.captureProxy" @change="model.captureProxy = !model.captureProxy" /><p>HTTP / HTTPS 正向代理，需要客户端配置代理地址。</p></div>
    <div v-if="model.captureProxy && desktop" class="mode-option"><ModeSwitch :label="desktop.platform === 'win32' ? '自动设置 Windows 系统代理' : '自动设置系统代理'" :checked="model.systemProxy" @change="model.systemProxy = !model.systemProxy" /><p>抓包就绪后自动设置 HTTP / HTTPS 系统代理，停止或退出时恢复原配置。临时停用自动代理脚本与自动检测，并取消 Chromium 的默认本地地址绕过；仅影响遵守系统代理的客户端。</p><p v-if="desktop.platform === 'linux'">Linux 支持 GNOME / GSettings 桌面，需要可访问当前用户的 D-Bus 会话；KDE 和无桌面环境请手动配置。</p><p v-if="desktop.platform === 'darwin'">macOS 使用 networksetup，可能需要系统授权；现有需要账号密码的系统代理请手动配置，避免无法恢复钥匙串凭证。</p></div>
    <div class="mode-option"><ModeSwitch label="本地应用程序" :checked="model.captureLocal" @change="model.captureLocal = !model.captureLocal" /><p>直接捕获本机应用发出的连接，无需修改系统或应用的代理设置。</p></div>
    <div v-if="model.captureLocal && desktop?.platform === 'win32'" class="notice">Windows 本地抓包组件会跳过回环连接，不能直接捕获 127.0.0.1、localhost 或 ::1 的流量。抓取本机服务时请启用普通代理，并在客户端关闭本地地址的代理绕过规则。</div>
    <label v-if="model.captureLocal" class="field-label">应用筛选（进程名或 PID）<input v-model="model.localTargets" placeholder="留空捕获全部；例如 chrome.exe,12345" /><small>逗号分隔多个进程；!chrome.exe 表示排除。系统可能请求管理员授权。</small></label>
    <div class="mode-option"><ModeSwitch label="二级代理（上游代理）" :checked="model.upstreamEnabled" @change="model.upstreamEnabled = !model.upstreamEnabled" /><p>将抓到的 HTTP/HTTPS 请求转发至指定代理，适用于代理和本地应用程序模式。</p></div>
    <label v-if="model.upstreamEnabled" class="field-label">上游代理地址<input v-model="model.upstreamUrl" type="url" placeholder="http://127.0.0.1:7890" /><small>支持 HTTP / HTTPS 代理。认证在原生选项 upstream_auth 中设置。暂不支持 SOCKS5 上游。</small></label>
  </div>
</template>
