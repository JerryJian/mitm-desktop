import type { Message } from './types'
import { jwtDecode } from 'jwt-decode'
import protobuf from 'protobufjs/minimal.js'
import xmlFormat from 'xml-formatter'
import { codeFormats, codeFormatForMime } from './code-languages.ts'
import type { CodeFormat } from './code-languages.ts'

export type PreviewFormat = 'json' | 'xml' | 'html' | 'text' | 'image' | 'form' | 'protobuf' | 'jwt' | CodeFormat
export const previewFormats: { value: PreviewFormat; label: string }[] = [
  { value: 'json', label: 'JSON' }, { value: 'xml', label: 'XML' }, { value: 'html', label: 'HTML' }, { value: 'text', label: '文本' },
  { value: 'image', label: '图片' }, { value: 'form', label: '表单' },
  { value: 'protobuf', label: 'Protobuf / gRPC' }, { value: 'jwt', label: 'JWT' },
  ...codeFormats,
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
  if (mime === 'text/html') return 'html'
  const code = codeFormatForMime(mime)
  if (code) return code
  if (mime.startsWith('image/')) return 'image'
  if (mime === 'application/xml' || mime === 'text/xml' || mime.endsWith('+xml')) return 'xml'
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
  function object(value: unknown) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('JWT Header 和 Payload 必须是 JSON 对象。')
    return value as Record<string, unknown>
  }
  return { header: object(jwtDecode(token, { header: true })), payload: object(jwtDecode(token)), signature: parts[2]!, verified: false }
}

export function previewText(message: Message, format: PreviewFormat) {
  const text = bodyString(message)
  if (format === 'json') return JSON.stringify(JSON.parse(text), null, 2)
  if (format === 'jwt') return JSON.stringify(decodeJwt(text), null, 2)
  if (format === 'xml') return formatXml(text)
  if (format === 'html') return text
  return text
}

export function formatXml(text: string): string {
  // HTML documents are not subject to XML's case-sensitive DOCTYPE and tag rules.
  if (/^\s*<!doctype\s+html(?:\s|>)/i.test(text)) return text
  try { return xmlFormat(text, { indentation: '  ', collapseContent: true, lineSeparator: '\n', throwOnFailure: true, strictMode: true }) }
  catch { throw new Error('XML 格式无效，请检查标签闭合、属性和实体转义。') }
}

export interface ProtobufField { number: number; wire: number; value: string }
export class ProtobufDecodeError extends Error {
  offset: number
  fields: ProtobufField[]
  constructor(reason: string, offset: number, fields: ProtobufField[]) {
    super(`偏移 0x${offset.toString(16).padStart(4, '0')}：${reason}`)
    this.name = 'ProtobufDecodeError'
    this.offset = offset
    this.fields = [...fields]
  }
}
export function protobufFields(bytes: Uint8Array) {
  const reader = protobuf.Reader.create(bytes)
  let fieldOffset = 0
  const fields: ProtobufField[] = []
  function varint() {
    const start = reader.pos
    const value = reader.uint64()
    // protobuf.js accepts overflowing tenth bytes; diagnostics keep strict uint64 bounds.
    if (reader.pos - start === 10 && bytes[reader.pos - 1]! > 1) throw new Error('Protobuf varint 超出 uint64 范围。')
    return BigInt(value.toString())
  }
  function parse(group?: number, depth = 0) {
    if (depth > 64) throw new Error('Protobuf 分组嵌套超过 64 层。')
    while (reader.pos < reader.len) {
      fieldOffset = reader.pos
      const tag = varint(), number = Number(tag >> 3n), wire = Number(tag & 7n)
      if (number < 1 || number > 536870911) throw new Error('Protobuf 字段编号无效。')
      if (wire === 4) {
        if (group === undefined) throw new Error(`字段 ${number} 出现未配对的分组结束标记（wire type 4）。`)
        if (group !== number) throw new Error(`分组结束字段 ${number} 与开始字段 ${group} 不匹配。`)
        fields.push({ number, wire, value: `${'  '.repeat(depth - 1)}分组结束` })
        return
      }
      if (wire === 3) {
        fields.push({ number, wire, value: `${'  '.repeat(depth)}分组开始` })
        parse(number, depth + 1)
        continue
      }
      let value: string
      if (wire === 0) value = varint().toString()
      else if (wire === 1 || wire === 5) {
        const start = reader.pos
        const numberValue = wire === 1 ? reader.double() : reader.float()
        const data = bytes.subarray(start, reader.pos)
        value = `${numberValue} / 0x${[...data].reverse().map(n => n.toString(16).padStart(2, '0')).join('')}`
      } else if (wire === 2) {
        const data = reader.bytes()
        try {
          const text = new TextDecoder('utf-8', { fatal: true }).decode(data)
          value = /[\x00-\x08\x0e-\x1f]/.test(text) ? `hex: ${[...data].map(n => n.toString(16).padStart(2, '0')).join(' ')}` : text
        } catch { value = `hex: ${[...data].map(n => n.toString(16).padStart(2, '0')).join(' ')}` }
      } else throw new Error(`无效的 Protobuf wire type ${wire}（有效值为 0–5）。`)
      fields.push({ number, wire, value: '  '.repeat(depth) + value })
    }
    if (group !== undefined) {
      fieldOffset = reader.pos
      throw new Error(`字段 ${group} 的分组缺少结束标记，数据可能被截断。`)
    }
  }
  try { parse() } catch (error) {
    const reason = error instanceof RangeError ? 'Protobuf 字段越出正文范围或数据被截断。'
      : error instanceof Error ? /varint/i.test(error.message) ? 'Protobuf varint 无效或超出 uint64 范围。' : error.message : String(error)
    throw new ProtobufDecodeError(reason, fieldOffset, fields)
  }
  return fields
}

export function inspectProtobuf(bytes: Uint8Array): { fields: ProtobufField[]; error?: string } {
  try { return { fields: protobufFields(bytes) } } catch (error) {
    if (error instanceof ProtobufDecodeError) return { fields: error.fields, error: error.message }
    return { fields: [], error: String(error) }
  }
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
