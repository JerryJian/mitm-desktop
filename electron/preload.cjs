const { contextBridge, ipcRenderer } = require('electron')

const subscribe = channel => callback => {
  const listener = (_event, payload) => callback(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

contextBridge.exposeInMainWorld('desktop', {
  snapshot: () => ipcRenderer.invoke('proxy:snapshot'),
  start: options => ipcRenderer.invoke('proxy:start', options),
  stop: () => ipcRenderer.invoke('proxy:stop'),
  clear: () => ipcRenderer.invoke('proxy:clear'),
  settings: () => ipcRenderer.invoke('app:settings'),
  engineOptions: executable => ipcRenderer.invoke('app:engine-options', executable),
  saveSettings: settings => ipcRenderer.invoke('app:save-settings', settings),
  saveSession: () => ipcRenderer.invoke('session:save'),
  openSession: () => ipcRenderer.invoke('session:open'),
  exportHar: () => ipcRenderer.invoke('session:har'),
  certificates: () => ipcRenderer.invoke('app:certificates'),
  pickExecutable: () => ipcRenderer.invoke('app:pick-executable'),
  openDocs: () => ipcRenderer.invoke('app:docs'),
  onFlow: subscribe('proxy:flow'),
  onState: subscribe('proxy:state'),
  onLog: subscribe('proxy:log'),
  onMenu: subscribe('app:menu'),
})
