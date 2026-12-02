import type { Flow, Header, Message } from './types'

function text(value: unknown, fallback = '') { return typeof value === 'string' ? value : fallback }
function headers(value: any): Header[] {
  if (!Array.isArray(value)) return []
  return value.map(item => {
    if (typeof item?.name !== 'string' || typeof item?.value !== 'string') throw new Error('HAR 报文头格式无效。')
    return [item.name, item.value]
  })
}
function encode(value: string) { return btoa(Array.from(new TextEncoder().encode(value), byte => String.fromCharCode(byte)).join('')) }
export function importHar(value: any): Flow[] {
  if (!Array.isArray(value?.log?.entries)) throw new Error('HAR 缺少 log.entries。')
  return value.log.entries.map((entry: any, index: number) => {
    const q = entry.request, r = entry.response
    if (!q || typeof q.method !== 'string') throw new Error(`HAR 第 ${index + 1} 条请求无效。`)
    const url = new URL(q.url)
    if (!['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol)) throw new Error('HAR 请求地址协议不支持。')
    const start = Date.parse(entry.startedDateTime) / 1000
    if (!Number.isFinite(start)) throw new Error('HAR 请求时间无效。')
    const send = Math.max(0, Number(entry.timings?.send) || 0) / 1000
    const wait = Math.max(0, Number(entry.timings?.wait) || 0) / 1000
    const receive = Math.max(0, Number(entry.timings?.receive) || 0) / 1000
    function message(raw: any, body: string, begin: number, end: number, contentType: string): Message {
      let bodySize: number
      try { bodySize = atob(body).length } catch { throw new Error('HAR 包含无效 Base64 正文。') }
      return { headers: headers(raw.headers), httpVersion: text(raw.httpVersion, 'HTTP/1.1'),
        body, bodySize, truncated: false, contentType, timestampStart: begin, timestampEnd: end }
    }
    const requestMime = text(q.postData?.mimeType) || headers(q.headers).find(([name]) => name.toLowerCase() === 'content-type')?.[1] || ''
    const responseMime = text(r?.content?.mimeType) || headers(r?.headers).find(([name]) => name.toLowerCase() === 'content-type')?.[1] || ''
    const formBody = requestMime.includes('application/x-www-form-urlencoded') && Array.isArray(q.postData?.params)
      ? new URLSearchParams(q.postData.params.map((item: any) => [text(item.name), text(item.value)])).toString() : ''
    const requestBody = q.postData?.encoding === 'base64' ? text(q.postData.text) : encode(text(q.postData?.text, formBody))
    const responseBody = r?.content?.encoding === 'base64' ? text(r.content.text) : encode(text(r?.content?.text))
    const request = { ...message(q, requestBody, start, start + send, requestMime),
      method: q.method, url: url.href, host: url.hostname, port: Number(url.port || (url.protocol === 'https:' || url.protocol === 'wss:' ? 443 : 80)),
      scheme: url.protocol.slice(0, -1), path: url.pathname + url.search }
    const response = r && Number.isInteger(r.status) && r.status > 0 ? {
      ...message(r, responseBody, start + send + wait, start + send + wait + receive, responseMime),
      statusCode: r.status, reason: text(r.statusText),
    } : null
    return { id: crypto.randomUUID(), request, response, error: response ? null : 'HAR 未包含响应',
      client: '', server: text(entry.serverIPAddress), breakpoint: null }
  })
}
