import type { Flow, Header } from './types'

export const categories = [
  { value: 'all', label: '全部' },
  { value: 'api', label: '接口' },
  { value: 'document', label: '文档' },
  { value: 'assets', label: '静态资源' },
  { value: 'media', label: '媒体' },
  { value: 'file', label: '文件' },
  { value: 'connection', label: '长连接' },
  { value: 'other', label: '其他' },
] as const
export type Category = Exclude<typeof categories[number]['value'], 'all'>
export interface Classification { category: Category; kind: string }

const header = (headers: Header[] | undefined, name: string) =>
  (headers || []).filter(([key]) => key.toLowerCase() === name).map(([, value]) => value).join(',').toLowerCase()
const extensions: Record<string, Classification> = {
  json: { category: 'api', kind: 'JSON' }, xml: { category: 'api', kind: 'XML' },
  html: { category: 'document', kind: 'HTML' }, htm: { category: 'document', kind: 'HTML' },
  js: { category: 'assets', kind: 'JS' }, mjs: { category: 'assets', kind: 'JS' }, css: { category: 'assets', kind: 'CSS' },
}
function byExtension(extension: string): Classification | undefined {
  if (extensions[extension]) return extensions[extension]
  if (/^(png|jpe?g|gif|webp|svg|ico|bmp|avif|heic|tiff?)$/.test(extension)) return { category: 'assets', kind: '图片' }
  if (/^(woff2?|ttf|otf|eot)$/.test(extension)) return { category: 'assets', kind: '字体' }
  if (/^(mp4|webm|mkv|mov|avi|m4v|mpeg|mpg|ts|m4s)$/.test(extension)) return { category: 'media', kind: '视频' }
  if (/^(mp3|wav|ogg|oga|aac|flac|m4a|opus)$/.test(extension)) return { category: 'media', kind: '音频' }
  if (/^(m3u8?|mpd)$/.test(extension)) return { category: 'media', kind: extension === 'mpd' ? 'DASH' : 'HLS' }
  if (/^(pdf|zip|gz|gzip|tar|rar|7z|bz2|xz|zst|exe|msi|dmg|apk|bin|wasm|docx?|xlsx?|pptx?|csv|epub)$/.test(extension)) {
    return { category: 'file', kind: extension === 'pdf' ? 'PDF' : extension === 'zip' ? 'ZIP' : '文件' }
  }
}

/** Exclusive categories: a flow counts once. Protocol > attachment > MIME >
 * extension fallback. Long-connection classification does not imply a message viewer.
 */
export function classifyFlow(flow: Flow): Classification {
  if (flow.kind === 'dns') return { category: 'api', kind: 'DNS' }
  if (flow.kind === 'tcp' || flow.kind === 'udp') return { category: 'connection', kind: flow.kind.toUpperCase() }
  const request = flow.request, response = flow.response
  const mime = (response?.contentType || header(response?.headers, 'content-type')).split(';')[0]!.trim().toLowerCase()
  const upgrade = `${header(request.headers, 'upgrade')},${header(response?.headers, 'upgrade')}`
  if (flow.websocket || /^wss?:/i.test(request.url) || /(^|,)\s*websocket\s*(,|$)/.test(upgrade) ||
      header(request.headers, ':protocol') === 'websocket' || header(response?.headers, 'sec-websocket-accept')) {
    return { category: 'connection', kind: 'WebSocket' }
  }
  if (mime === 'text/event-stream' || (!response && header(request.headers, 'accept').split(',').some(value => value.trim().split(';')[0] === 'text/event-stream'))) {
    return { category: 'connection', kind: 'SSE' }
  }
  let pathname = request.path.split('?')[0]!.split('#')[0]!
  try { pathname = new URL(request.url).pathname } catch { /* incomplete URL */ }
  const extension = pathname.split('/').pop()?.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase() || ''
  const fallback = byExtension(extension)
  if (/(^|,)\s*attachment(?:\s*;|,|$)/.test(header(response?.headers, 'content-disposition'))) {
    return { category: 'file', kind: mime === 'application/pdf' ? 'PDF' : mime.includes('zip') ? 'ZIP' : '文件' }
  }
  if (mime.startsWith('audio/')) return { category: 'media', kind: /mpegurl/.test(mime) ? 'HLS' : '音频' }
  if (mime.startsWith('video/')) return { category: 'media', kind: '视频' }
  if (['application/vnd.apple.mpegurl', 'application/x-mpegurl', 'application/mpegurl'].includes(mime)) return { category: 'media', kind: 'HLS' }
  if (mime === 'application/dash+xml') return { category: 'media', kind: 'DASH' }
  if (mime.startsWith('image/')) return { category: 'assets', kind: '图片' }
  if (mime.startsWith('font/') || /(?:font|woff|opentype|truetype)/.test(mime)) return { category: 'assets', kind: '字体' }
  if (/(?:javascript|ecmascript)/.test(mime)) return { category: 'assets', kind: 'JS' }
  if (mime === 'text/css') return { category: 'assets', kind: 'CSS' }
  if (mime === 'text/html' || mime === 'application/xhtml+xml') return { category: 'document', kind: 'HTML' }
  if (mime.includes('json')) return { category: 'api', kind: 'JSON' }
  if (mime === 'application/xml' || mime === 'text/xml' || mime.endsWith('+xml')) return { category: 'api', kind: 'XML' }
  if (/^(application\/(grpc(?:[+.-].*)?|(?:x-)?protobuf|x-www-form-urlencoded))$/.test(mime)) return { category: 'api', kind: mime.includes('grpc') ? 'gRPC' : '接口' }
  if (mime === 'application/pdf') return { category: 'file', kind: 'PDF' }
  if (/zip|compressed|archive|application\/(?:msword|vnd\.(?:ms-|openxmlformats|oasis)|x-executable|wasm)|text\/csv/.test(mime)) {
    return { category: 'file', kind: mime.includes('zip') ? 'ZIP' : '文件' }
  }
  if (!mime || ['application/octet-stream', 'binary/octet-stream'].includes(mime)) {
    if (fallback) return fallback
    if (mime) return { category: 'file', kind: '文件' }
    const requestType = request.contentType.toLowerCase()
    if (!response && requestType.includes('json')) return { category: 'api', kind: 'JSON' }
  }
  return { category: 'other', kind: '其他' }
}
