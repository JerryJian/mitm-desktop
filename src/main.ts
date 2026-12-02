import { createApp } from 'vue'
import App from './App.vue'
import { initializeDesktop } from './desktop'
import './styles.css'
import './readability.css'
import './typography.css'
import './theme.css'
import './debug.css'

initializeDesktop().then(() => createApp(App).mount('#root')).catch(error => {
  document.getElementById('root')!.textContent = `桌面接口初始化失败：${String(error)}`
})
