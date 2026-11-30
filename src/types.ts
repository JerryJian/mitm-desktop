export type Header = [string, string]
export interface Message {
  headers: Header[]
  httpVersion: string
  body: string
  bodySize: number
  truncated: boolean
  streamed?: boolean
  contentType: string
  timestampStart: number
  timestampEnd: number | null
}
export interface Request extends Message {
  method: string
  url: string
  host: string
  port: number
  scheme: string
  path: string
}
export interface Response extends Message { statusCode: number; reason: string }
export interface Flow {
  id: string
  request: Request
  response: Response | null
  error: string | null
  client: string
  server: string
}
export interface ProxyState {
  status: 'stopped' | 'starting' | 'running' | 'stopping' | 'error'
  port: number
  error: string | null
  executable: string
}
export interface Settings {
  port: number
  executable: string
  captureProxy: boolean
  captureLocal: boolean
  localTargets: string
  upstreamEnabled: boolean
  upstreamUrl: string
  listenHost: string
  extraModes: string[]
  nativeOptions: Record<string, NativeValue>
}
export type NativeValue = string | number | boolean | string[] | null
export interface NativeOption {
  type: string
  default: NativeValue
  value: NativeValue
  help: string
  choices: string[] | null
  managed: string | null
}
export interface EngineOptions { version: string; options: Record<string, NativeOption> }
export interface Log { time: number; text: string }
export interface DesktopAPI {
  platform: string
  snapshot(): Promise<{ state: ProxyState; flows: Flow[]; logs: Log[] }>
  start(): Promise<ProxyState>
  stop(): Promise<ProxyState>
  clear(): Promise<void>
  settings(): Promise<Settings>
  engineOptions(executable?: string): Promise<EngineOptions>
  saveSettings(settings: Settings): Promise<Settings>
  saveSession(ids: string[]): Promise<string | null>
  openSession(): Promise<{ flows: Flow[]; name: string } | null>
  exportHar(ids: string[]): Promise<string | null>
  certificates(): Promise<void>
  pickExecutable(): Promise<string | null>
  openDocs(): Promise<void>
  onFlow(callback: (flow: Flow) => void): () => void
  onState(callback: (state: ProxyState) => void): () => void
  onLog(callback: (log: Log) => void): () => void
  onMenu(callback: (action: string) => void): () => void
}
declare global { interface Window { desktop?: DesktopAPI } }
