import type { DesktopAPI } from './contract'
export function createElectronAdapter(): DesktopAPI | undefined {
  const api = window.desktop
  return api ? {
    ...api, runtime: 'electron',
    saveSettings: value => api.saveSettings(JSON.parse(JSON.stringify(value))),
    control: command => api.control(JSON.parse(JSON.stringify(command))),
    replay: command => api.replay(JSON.parse(JSON.stringify(command))),
    saveTools: value => api.saveTools(JSON.parse(JSON.stringify(value))),
    importFlows: value => api.importFlows(JSON.parse(JSON.stringify(value))),
    dataTask: value => api.dataTask(JSON.parse(JSON.stringify(value))),
  } : undefined
}
