export type Header = [string, string]
export type DataTask = { operation: 'filter'; expression: string; flows: Flow[] }
  | { operation: 'writeNative'; flows: Flow[] }
  | { operation: 'readNative'; content: string }
export interface DataResult { ids?: string[]; flows?: Flow[]; content?: string }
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
  kind?: 'http' | 'dns' | 'tcp' | 'udp'
  nativeFlow?: string
  protocolData?: { request?: unknown; response?: unknown; messages?: WebSocketMessage[]; closed?: boolean }
  id: string
  request: Request
  response: Response | null
  error: string | null
  client: string
  server: string
  breakpoint?: 'request' | 'response' | null
  replayJobId?: string | null
  sourceId?: string | null
  sse?: { closed: boolean; error?: string | null; buffered?: boolean } | null
  websocket?: {
    holding?: boolean
    pending?: number[]
    messages: WebSocketMessage[]
    closed: boolean
    closeCode: number | null
    closeReason: string | null
  } | null
}
export interface WebSocketMessage {
  index: number; fromClient: boolean; isText: boolean; content: string; timestamp: number; dropped: boolean
}
export interface ReplayRequest { method: string; url: string; headers: Header[]; body: string; sourceId?: string }
export interface ReplayJob {
  id: string; status: 'running' | 'stopping' | 'completed' | 'cancelled' | 'failed'
  total: number; completed: number; failed: number; flowIds: string[]; startedAt: number; finishedAt: number | null; error?: string
}
export interface MatchRule { id: string; enabled: boolean; filter: string }
export interface ToolConfig {
  breakpoints: (MatchRule & { stage: 'request' | 'response' })[]
  mapLocal: (MatchRule & { file: string; statusCode: number; contentType: string })[]
  mapRemote: (MatchRule & { url: string })[]
}
export type ControlCommand =
  | { action: 'websocket'; flowId: string; operation: 'hold' | 'inject' | 'resolve'; enabled?: boolean; index?: number; content?: string; isText?: boolean; toClient?: boolean; drop?: boolean }
  | { action: 'serverReplay'; flows?: Flow[]; stop?: boolean; reuse?: boolean; extra?: string }
  | { action: 'status' }
  | { action: 'configure'; tools: ToolConfig }
  | { action: 'replay'; requests: ReplayRequest[]; repeat?: number; interval?: number }
  | { action: 'cancelReplay'; jobId: string }
  | { action: 'resolve'; flowId: string; stage: 'request' | 'response'; drop?: boolean;
      edit?: ReplayRequest | { statusCode: number; headers: Header[]; body: string } }
export interface ControlResult { tools?: ToolConfig; jobs?: ReplayJob[]; job?: ReplayJob; serverReplayCount?: number
  servers?: { type: string; full_spec: string; is_running: boolean; wireguard_conf?: string; tun_name?: string; last_exception?: string }[] }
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
  systemProxy: boolean
  tlsKeyLog?: string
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
import type { DesktopAPI } from './platform/contract'
export type { DesktopAPI } from './platform/contract'
declare global { interface Window { desktop?: DesktopAPI } }
