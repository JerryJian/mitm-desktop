// Rasterize the small, hand-drawn waveform mark without extra build dependencies.
const fs = require('node:fs')
const path = require('node:path')
const zlib = require('node:zlib')
function crc32(buffer) {
  let crc = 0xffffffff
  for (const byte of buffer) {
    crc ^= byte
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0)
  }
  return (crc ^ 0xffffffff) >>> 0
}
function chunk(name, data) {
  const type = Buffer.from(name)
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const checksum = Buffer.alloc(4)
  checksum.writeUInt32BE(crc32(Buffer.concat([type, data])))
  return Buffer.concat([length, type, data, checksum])
}
function png(size) {
  const data = Buffer.alloc(size * (size * 4 + 1))
  const points = [[85, 267], [173, 267], [226, 113], [291, 405], [342, 241], [423, 241]]
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const px = (x + .5) * 512 / size
    const py = (y + .5) * 512 / size
    const dx = Math.max(Math.abs(px - 256) - 132, 0)
    const dy = Math.max(Math.abs(py - 256) - 132, 0)
    const inside = Math.hypot(dx, dy) < 112
    let line = false
    for (let i = 1; i < points.length; i++) {
      const [ax, ay] = points[i - 1]
      const [bx, by] = points[i]
      const t = Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)))
      if (Math.hypot(px - ax - t * (bx - ax), py - ay - t * (by - ay)) < 14) line = true
    }
    const offset = y * (size * 4 + 1) + 1 + x * 4
    data[offset] = line ? 255 : 37
    data[offset + 1] = line ? 255 : 121
    data[offset + 2] = line ? 255 : 83
    data[offset + 3] = inside ? 255 : 0
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8; ihdr[9] = 6
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(data)), chunk('IEND', Buffer.alloc(0))])
}
const directory = path.resolve(__dirname, '../build')
fs.mkdirSync(directory, { recursive: true })
fs.writeFileSync(path.join(directory, 'icon.png'), png(512))
const small = png(256)
const header = Buffer.alloc(22)
header.writeUInt16LE(1, 2); header.writeUInt16LE(1, 4)
header.writeUInt16LE(1, 10); header.writeUInt16LE(32, 12)
header.writeUInt32LE(small.length, 14); header.writeUInt32LE(22, 18)
fs.writeFileSync(path.join(directory, 'icon.ico'), Buffer.concat([header, small]))
