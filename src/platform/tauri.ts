import type { DesktopAPI } from './contract'
export async function createTauriAdapter(): Promise<DesktopAPI> {
  const { invoke } = await import('@tauri-apps/api/core')
  const { listen } = await import('@tauri-apps/api/event')
  const { getCurrentWindow } = await import('@tauri-apps/api/window')
  const handlers = new Map<string, Set<(payload: any) => void>>()
  for (const event of ['proxy:flow', 'proxy:state', 'proxy:log', 'proxy:job', 'app:menu']) {
    handlers.set(event, new Set())
    await listen(event, message => handlers.get(event)?.forEach(callback => callback(message.payload)))
  }
  const subscribe = (event: string) => (callback: (payload: any) => void) => {
    handlers.get(event)!.add(callback)
    return () => { handlers.get(event)!.delete(callback) }
  }
  const host = getCurrentWindow()
  return {
    platform: await invoke<string>('platform'), runtime: 'tauri',
    snapshot: () => invoke('snapshot'), start: () => invoke('start'), stop: () => invoke('stop'),
    control: command => invoke('control', { command }),
    replay: command => invoke('replay', { command }),
    dataTask: task => invoke('data_task', { task }),
    tools: () => invoke('tools'),
    saveTools: value => invoke('save_tools', { value }),
    pickLocalFile: () => invoke('pick_local_file'),
    readDataFile: () => invoke('read_data_file'),
    saveDataFile: (name, content) => invoke('save_data_file', { name, content }),
    importFlows: flows => invoke('import_flows', { flows }),
    onJob: subscribe('proxy:job'),
    clear: ids => invoke('clear', { ids }), settings: () => invoke('settings'),
    saveSettings: value => invoke('save_settings', { value }),
    engineOptions: executable => invoke('engine_options', { executable }),
    saveSession: ids => invoke('save_session', { ids }), exportHar: ids => invoke('export_har', { ids }),
    openSession: () => invoke('open_session'), certificates: () => invoke('certificates'),
    pickExecutable: () => invoke('pick_executable'), openDocs: () => invoke('open_docs'),
    writeClipboard: text => invoke('write_clipboard', { text }),
    onFlow: subscribe('proxy:flow'), onState: subscribe('proxy:state'),
    onLog: subscribe('proxy:log'), onMenu: subscribe('app:menu'),
    minimize: () => host.minimize(), toggleMaximize: () => host.toggleMaximize(),
    close: () => host.close(), startDragging: () => host.startDragging(),
  }
}
