import type { Flow, Message } from './types'

export const bytes = (value: number) => value < 1024 ? `${value} B` : value < 1024 ** 2 ? `${(value / 1024).toFixed(1)} KB` : `${(value / 1024 ** 2).toFixed(2)} MB`
export const duration = (flow: Flow) => flow.response?.timestampEnd
  ? Math.max(0, (flow.response.timestampEnd - flow.request.timestampStart) * 1000) : 0
export const elapsed = (value: number) => value >= 1000 ? `${(value / 1000).toFixed(2)} s` : `${Math.round(value)} ms`
export const time = (timestamp: number) => new Date(timestamp * 1000).toLocaleTimeString('en-GB', { hour12: false })
export const contentKind = (flow: Flow) => {
  const type = flow.response?.contentType || ''
  if (type.includes('json')) return 'JSON'
  if (type.includes('javascript')) return 'JS'
  if (type.includes('css')) return 'CSS'
  if (type.includes('html')) return 'HTML'
  if (type.startsWith('image/')) return 'Image'
  if (type.includes('font')) return 'Font'
  return type.split(';')[0].split('/').pop()?.toUpperCase() || '—'
}
export const decodeBody = (message: Message) => {
  try {
    const raw = Uint8Array.from(atob(message.body), char => char.charCodeAt(0))
    return new TextDecoder().decode(raw)
  } catch { return '无法解码正文。' }
}
export const prettyBody = (message: Message) => {
  const text = decodeBody(message)
  if (message.contentType.includes('json')) {
    try { return JSON.stringify(JSON.parse(text), null, 2) } catch { /* truncated or non-JSON */ }
  }
  return text
}
export const hexBody = (message: Message) => {
  try {
    const raw = atob(message.body)
    const lines: string[] = []
    for (let i = 0; i < Math.min(raw.length, 16384); i += 16) {
      const slice = raw.slice(i, i + 16)
      const hex = [...slice].map(char => char.charCodeAt(0).toString(16).padStart(2, '0')).join(' ').padEnd(47)
      const ascii = [...slice].map(char => char.charCodeAt(0) >= 32 && char.charCodeAt(0) < 127 ? char : '.').join('')
      lines.push(`${i.toString(16).padStart(6, '0')}  ${hex}  ${ascii}`)
    }
    if (raw.length > 16384) lines.push('… Hex 视图仅显示前 16 KiB')
    return lines.join('\n')
  } catch { return '无法解码正文。' }
}
export const toCurl = (flow: Flow) => {
  const quote = (value: string) => `'${value.replace(/'/g, "'\\''")}'`
  return [
    `curl -X ${quote(flow.request.method)} ${quote(flow.request.url)}`,
    ...flow.request.headers.filter(([name]) => !['host', 'content-length', 'connection', 'accept-encoding'].includes(name.toLowerCase()))
      .map(([name, value]) => `  -H ${quote(`${name}: ${value}`)}`),
    ...(flow.request.bodySize ? [`  --data-raw ${quote(decodeBody(flow.request))}`] : []),
  ].join(' \\\n')
}
