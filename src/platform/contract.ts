import type { ControlCommand, ControlResult, DataTask, DataResult, EngineOptions, Flow, Log, ProxyState, ReplayJob, Settings, ToolConfig } from '../types'

/** OS operations available to the shared Vue workspace.
 * Implementations own transport, dialogs, storage, subprocesses and event cleanup.
 * Components must not import Electron, Tauri commands or filesystem APIs.
 */
export interface DesktopAPI {
  platform: string
  runtime: 'electron' | 'tauri'
  snapshot(): Promise<{ state: ProxyState; flows: Flow[]; logs: Log[]; jobs?: ReplayJob[] }>
  control(command: ControlCommand): Promise<ControlResult>
  replay(command: Extract<ControlCommand, { action: 'replay' }>): Promise<ControlResult>
  tools(): Promise<ToolConfig>
  saveTools(tools: ToolConfig): Promise<ToolConfig>
  pickLocalFile(): Promise<string | null>
  readDataFile(): Promise<{ name: string; content: string } | null>
  saveDataFile(name: string, content: string): Promise<string | null>
  importFlows(flows: Flow[]): Promise<void>
  dataTask(task: DataTask): Promise<DataResult>
  onJob(callback: (job: ReplayJob) => void): () => void
  start(): Promise<ProxyState>
  stop(): Promise<ProxyState>
  clear(ids?: string[]): Promise<void>
  settings(): Promise<Settings>
  engineOptions(executable?: string): Promise<EngineOptions>
  saveSettings(settings: Settings): Promise<Settings>
  saveSession(ids: string[]): Promise<string | null>
  openSession(): Promise<{ flows: Flow[]; name: string } | null>
  exportHar(ids: string[]): Promise<string | null>
  certificates(): Promise<void>
  pickExecutable(): Promise<string | null>
  openDocs(): Promise<void>
  writeClipboard(text: string): Promise<void>
  onFlow(callback: (flow: Flow) => void): () => void
  onState(callback: (state: ProxyState) => void): () => void
  onLog(callback: (log: Log) => void): () => void
  onMenu(callback: (action: string) => void): () => void
  minimize(): Promise<void>
  toggleMaximize(): Promise<void>
  close(): Promise<void>
  /** Tauri uses a command; Electron uses native CSS draggable regions. */
  startDragging?(): Promise<void>
}
