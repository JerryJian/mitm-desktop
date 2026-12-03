import type { Flow, Message } from './types'
import { messageContentType } from './content-views.ts'

const extensions: Record<string, string> = {
  'application/json': 'json', 'application/ld+json': 'json',
  'application/xml': 'xml', 'text/xml': 'xml', 'text/html': 'html',
  'text/plain': 'txt', 'text/css': 'css', 'text/csv': 'csv',
  'application/javascript': 'js', 'text/javascript': 'js', 'application/x-javascript': 'js',
  'application/typescript': 'ts', 'text/typescript': 'ts',
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp',
  'image/svg+xml': 'svg', 'image/avif': 'avif', 'image/x-icon': 'ico',
  'application/pdf': 'pdf', 'application/zip': 'zip', 'application/gzip': 'gz',
  'application/x-www-form-urlencoded': 'txt', 'application/jwt': 'jwt',
  'application/x-protobuf': 'pb', 'application/protobuf': 'pb',
  'audio/mpeg': 'mp3', 'video/mp4': 'mp4', 'application/wasm': 'wasm',
}
function clean(value: string) {
  const safe = value.normalize('NFC').replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, '_').replace(/[. ]+$/g, '')
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(safe) ? '_' + safe : safe
}

export function bodyFilename(flow: Flow, side: 'request' | 'response', message: Message): string {
  let name = ''
  let fromPath = false
  try {
    const url = new URL(flow.request.url)
    // Ignore queries and fragments; percent-decode only the last path segment.
    const segment = url.pathname.split('/').filter(Boolean).pop()
    if (segment) {
      fromPath = true
      try { name = decodeURIComponent(segment) } catch { name = segment }
    } else name = url.hostname
  } catch {
    name = flow.request.path.split(/[?#]/)[0]?.split('/').filter(Boolean).pop() || flow.request.host
    fromPath = !!flow.request.path.split(/[?#]/)[0]?.split('/').filter(Boolean).length
  }
  name = clean(name || 'body')
  if (!name || name === '.' || name === '..') name = 'body'
  // Preserve an existing URL extension, including versioned asset names.
  const suffix = fromPath ? name.match(/\.([a-zA-Z0-9]{1,12})$/)?.[0] : undefined
  const mime = messageContentType(message).split(';')[0]!.trim().toLowerCase()
  const extension = extensions[mime] || (mime.endsWith('+json') ? 'json' : mime.endsWith('+xml') ? 'xml' : 'bin')
  const ending = suffix || '.' + extension
  const stem = suffix ? name.slice(0, -suffix.length) : name
  const prefix = side === 'request' ? 'request-' : ''
  // Keep Windows dialog defaults comfortably below the filesystem component limit.
  return prefix + stem.slice(0, 140 - prefix.length).replace(/[. ]+$/g, '') + ending
}
