import type { Flow } from './types'

export const requestTypes = [
  { value: 'http', label: 'HTTP / HTTPS' },
  { value: 'dns', label: 'DNS' },
  { value: 'transport', label: 'TCP / UDP' },
  { value: 'other', label: '其他' },
] as const
export type RequestType = typeof requestTypes[number]['value']
export const allRequestTypes = (): RequestType[] => requestTypes.map(item => item.value)

export function requestType(flow: Flow): RequestType {
  if (flow.request.method.toUpperCase() === 'CONNECT') return 'other'
  const kind = flow.kind || flow.request.scheme.toLowerCase()
  if (kind === 'tcp' || kind === 'udp') return 'transport'
  if (kind === 'dns') return 'dns'
  if (flow.websocket || /^wss?$/i.test(flow.request.scheme) ||
      flow.request.headers.some(([name, value]) => name.toLowerCase() === 'upgrade' && value.toLowerCase() === 'websocket')) return 'http'
  if (kind === 'http' || kind === 'https' || /^https?:\/\//i.test(flow.request.url)) return 'http'
  return 'other'
}
