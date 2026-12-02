import type { Flow, Header, ReplayRequest, WebSocketMessage } from './types'

export const emptyTools = () => ({ breakpoints: [], mapLocal: [], mapRemote: [] })
export const requestForReplay = (flow: Flow): ReplayRequest => {
  if (flow.kind && flow.kind !== 'http') throw new Error('客户端重放仅支持 HTTP 请求，请先过滤 DNS / TCP / UDP 会话。')
  return ({
  method: flow.request.method, url: flow.request.url,
  headers: flow.request.headers.filter(([name]) => !name.startsWith(':')).map(([name, value]) => [name, value]),
  body: flow.request.body, sourceId: flow.id,
  })
}
export function encodeText(text: string) {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 8192) binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192))
  return btoa(binary)
}
export function decodeBase64(body: string) {
  return new TextDecoder().decode(Uint8Array.from(atob(body), char => char.charCodeAt(0)))
}
export function parseHeaders(text: string): Header[] {
  return text.split(/\r?\n/).filter(line => line.trim()).map(line => {
    const split = line.indexOf(':')
    if (split <= 0) throw new Error('报文头格式应为“名称: 值”，每行一项，不支持伪报文头。')
    return [line.slice(0, split).trim(), line.slice(split + 1).trim()] as Header
  })
}
export function messagePreview(message: WebSocketMessage) {
  if (message.isText) return decodeBase64(message.content)
  return [...atob(message.content)].map(char => char.charCodeAt(0).toString(16).padStart(2, '0')).join(' ')
}
export const jobLabels = { running: '运行中', stopping: '停止后续中', completed: '已完成', cancelled: '已停止', failed: '失败' }
