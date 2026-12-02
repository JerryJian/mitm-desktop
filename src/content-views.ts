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
  if (contentType.includes('application/x-www-form-urlencoded')) return [...new URLSearchParams(text)]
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
