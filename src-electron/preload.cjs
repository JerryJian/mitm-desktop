const { contextBridge, ipcRenderer } = require('electron')

const subscribe = channel => callback => {
  const listener = (_event, payload) => callback(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

contextBridge.exposeInMainWorld('desktop', {
  platform: process.platform,
  runtime: 'electron',
  minimize: () => ipcRenderer.invoke('window:minimize'),
  toggleMaximize: () => ipcRenderer.invoke('window:toggle-maximize'),
  close: () => ipcRenderer.invoke('window:close'),
  snapshot: () => ipcRenderer.invoke('proxy:snapshot'),
  control: command => ipcRenderer.invoke('proxy:control', command),
  replay: command => ipcRenderer.invoke('proxy:replay', command),
  dataTask: task => ipcRenderer.invoke('proxy:data-task', task),
  tools: () => ipcRenderer.invoke('tools:get'),
  saveTools: tools => ipcRenderer.invoke('tools:save', tools),
  pickLocalFile: () => ipcRenderer.invoke('tools:pick-file'),
  readDataFile: () => ipcRenderer.invoke('file:read-data'),
  saveDataFile: (name, content) => ipcRenderer.invoke('file:save-data', name, content),
  importFlows: flows => ipcRenderer.invoke('session:import', flows),
  onJob: subscribe('proxy:job'),
  start: options => ipcRenderer.invoke('proxy:start', options),
  stop: () => ipcRenderer.invoke('proxy:stop'),
  clear: ids => ipcRenderer.invoke('proxy:clear', ids),
  settings: () => ipcRenderer.invoke('app:settings'),
  engineOptions: executable => ipcRenderer.invoke('app:engine-options', executable),
  saveSettings: settings => ipcRenderer.invoke('app:save-settings', settings),
  saveSession: ids => ipcRenderer.invoke('session:save', ids),
  openSession: () => ipcRenderer.invoke('session:open'),
  exportHar: ids => ipcRenderer.invoke('session:har', ids),
  certificates: () => ipcRenderer.invoke('app:certificates'),
  pickExecutable: () => ipcRenderer.invoke('app:pick-executable'),
  openDocs: () => ipcRenderer.invoke('app:docs'),
  writeClipboard: text => ipcRenderer.invoke('app:clipboard', text),
  onFlow: subscribe('proxy:flow'),
  onState: subscribe('proxy:state'),
  onLog: subscribe('proxy:log'),
  onMenu: subscribe('app:menu'),
})
