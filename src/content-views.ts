import type { Message } from './types'

export type PreviewFormat = 'json' | 'text' | 'image' | 'form' | 'protobuf' | 'jwt'
export const previewFormats: { value: PreviewFormat; label: string }[] = [
  { value: 'json', label: 'JSON' }, { value: 'text', label: '文本' },
  { value: 'image', label: '图片' }, { value: 'form', label: '表单' },
  { value: 'protobuf', label: 'Protobuf / gRPC' }, { value: 'jwt', label: 'JWT' },
]
export function messageContentType(message?: Message | null) {
  return message?.contentType || message?.headers.find(([name]) => name.toLowerCase() === 'content-type')?.[1] || ''
}
export function bodyString(message: Message) {
  return new TextDecoder().decode(Uint8Array.from(atob(message.body), char => char.charCodeAt(0)))
}
export function detectPreview(message?: Message | null): PreviewFormat {
  const mime = messageContentType(message).split(';')[0]!.trim().toLowerCase()
  if (mime.includes('json')) return 'json'
  if (mime.startsWith('image/')) return 'image'
  if (mime.includes('form-urlencoded') || mime === 'multipart/form-data') return 'form'
  if (mime.includes('protobuf') || mime.includes('proto') || mime.includes('grpc')) return 'protobuf'
  if (mime === 'application/jwt' || mime.endsWith('+jwt') || mime === 'application/jose') return 'jwt'
  if (message && (!mime || mime === 'text/plain')) {
    try {
      const text = bodyString(message).trim().replace(/^Bearer\s+/i, '')
      if (/^[\w-]+\.[\w-]+\.[\w-]*$/.test(text)) { decodeJwt(text); return 'jwt' }
      if (!mime && (text.startsWith('{') || text.startsWith('['))) { JSON.parse(text); return 'json' }
    } catch { /* Content-Type is absent or payload is not a supported structured format. */ }
  }
  return 'text'
}

export function decodeJwt(source: string) {
  const token = source.trim().replace(/^Bearer\s+/i, '')
  const parts = token.split('.')
  if (parts.length === 5) throw new Error('这是加密的 JWE，无法直接解码载荷。')
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts.every(part => /^[A-Za-z0-9_-]*$/.test(part))) throw new Error('JWT 应包含 Header.Payload.Signature 三段 Base64URL 数据。')
  function json(part: string) {
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/')
    const bytes = Uint8Array.from(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')), char => char.charCodeAt(0))
    const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('JWT Header 和 Payload 必须是 JSON 对象。')
    return value as Record<string, unknown>
  }
  return { header: json(parts[0]), payload: json(parts[1]), signature: parts[2]!, verified: false }
}

export function previewText(message: Message, format: PreviewFormat) {
  const text = bodyString(message)
  if (format === 'json') return JSON.stringify(JSON.parse(text), null, 2)
  if (format === 'jwt') return JSON.stringify(decodeJwt(text), null, 2)
  return text
}

export function protobufFields(bytes: Uint8Array) {
  let offset = 0
  function varint() {
    let value = 0n
    for (let shift = 0n; shift < 70n && offset < bytes.length; shift += 7n) {
      const byte = bytes[offset++]!
      value |= BigInt(byte & 127) << shift
      if (!(byte & 128)) return value
    }
    throw new Error('Protobuf varint 不完整或过长。')
  }
  function take(length: number) {
    if (!Number.isSafeInteger(length) || length < 0 || offset + length > bytes.length) throw new Error('Protobuf 字段越出正文范围。')
    const value = bytes.slice(offset, offset + length); offset += length; return value
  }
  const fields: { number: number; wire: number; value: string }[] = []
  while (offset < bytes.length) {
    const tag = varint(), number = Number(tag >> 3n), wire = Number(tag & 7n)
    if (number < 1 || number > 536870911) throw new Error('Protobuf 字段编号无效。')
    let value: string
    if (wire === 0) value = varint().toString()
    else if (wire === 1 || wire === 5) {
      const data = take(wire === 1 ? 8 : 4)
      const view = new DataView(data.buffer)
      value = `${wire === 1 ? view.getFloat64(0, true) : view.getFloat32(0, true)} / 0x${[...data].reverse().map(n => n.toString(16).padStart(2, '0')).join('')}`
    } else if (wire === 2) {
      const data = take(Number(varint()))
      try {
        const text = new TextDecoder('utf-8', { fatal: true }).decode(data)
        value = /[\x00-\x08\x0e-\x1f]/.test(text) ? `hex: ${[...data].map(n => n.toString(16).padStart(2, '0')).join(' ')}` : text
      } catch { value = `hex: ${[...data].map(n => n.toString(16).padStart(2, '0')).join(' ')}` }
    } else throw new Error(`不支持的 Protobuf wire type ${wire}，请使用十六进制视图。`)
    fields.push({ number, wire, value })
  }
  return fields
}

export function formFields(text: string, contentType: string): [string, string][] {
  if (contentType.toLowerCase().includes('application/x-www-form-urlencoded')) return [...new URLSearchParams(text)]
  const boundary = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType)
  if (!boundary) throw new Error('Multipart 缺少 boundary。')
  return text.split('--' + (boundary[1] || boundary[2])).slice(1).filter(part => !part.startsWith('--')).map(part => {
    const split = part.indexOf('\r\n\r\n')
    if (split < 0) throw new Error('Multipart 分段缺少报文头。')
    const headers = part.slice(0, split)
    const name = /\bname="([^"]*)"/i.exec(headers)?.[1] || '(未命名)'
    const file = /\bfilename="([^"]*)"/i.exec(headers)?.[1]
    return [file ? `${name} (${file})` : name, part.slice(split + 4).replace(/\r\n$/, '')]
  })
}
