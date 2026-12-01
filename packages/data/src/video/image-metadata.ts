import { crc32 } from 'node:zlib'
import { PLATFORM_IMAGE_LIMITS } from '../../../video-core/src/input-image.ts'

const pngSignature = Buffer.from('89504e470d0a1a0a', 'hex')
const maxSections = 4096
type Dimensions = { width: number, height: number }

function png(data: Buffer): Dimensions | null {
  if (data.length < 45 || data.readUInt32BE(8) !== 13 || data.toString('latin1', 12, 16) !== 'IHDR') return null
  const depths: Record<number, readonly number[]> = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] }
  if (!depths[data[25]!]?.includes(data[24]!) || data[26] !== 0 || data[27] !== 0 || data[28]! > 1) return null
  let hasData = false
  let palette = false
  let dataEnded = false
  for (let at = 8, count = 0; at + 12 <= data.length && count < maxSections; count++) {
    const size = data.readUInt32BE(at)
    const type = data.toString('latin1', at + 4, at + 8)
    const end = at + 8 + size
    if (end + 4 > data.length || crc32(data.subarray(at + 4, end)) !== data.readUInt32BE(end)
      || ['acTL', 'fcTL', 'fdAT'].includes(type) || (type === 'IHDR' && at !== 8)) return null
    if (type === 'PLTE') {
      if (palette || hasData || !size || size % 3 || size > 768 || data[25] === 0 || data[25] === 4
        || (data[25] === 3 && size / 3 > 2 ** data[24]!)) return null
      palette = true
    }
    if (type === 'IDAT') {
      if (dataEnded || (data[25] === 3 && !palette)) return null
      if (size) hasData = true
    }
    else if (hasData) dataEnded = true
    if (type === 'IEND') return hasData && size === 0 && end + 4 === data.length
      ? { width: data.readUInt32BE(16), height: data.readUInt32BE(20) } : null
    at = end + 4
  }
  return null
}

function jpeg(data: Buffer): Dimensions | null {
  let frame: Dimensions | null = null
  let scanned = false
  for (let at = 2, count = 0; at + 2 <= data.length && count < maxSections; count++) {
    if (data[at++] !== 0xff) return null
    while (data[at] === 0xff) at++
    const marker = data[at++]
    if (marker === 0xd9) return scanned && at === data.length ? frame : null
    if (at + 2 > data.length) return null
    const size = data.readUInt16BE(at)
    if (size < 2 || at + size > data.length) return null
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      if (frame || size < 11 || size !== 8 + 3 * data[at + 7]!) return null
      frame = { width: data.readUInt16BE(at + 5), height: data.readUInt16BE(at + 3) }
    }
    if (marker === 0xda) {
      if (!frame || size < 8 || size !== 6 + 2 * data[at + 2]!) return null
      const scan = at + size
      at = scan
      do {
        at = data.indexOf(0xff, at)
        if (at < 0 || at + 1 >= data.length) return null
        const next = data[at + 1]!
        if (next !== 0 && !(next >= 0xd0 && next <= 0xd7)) break
        at += 2
      } while (at < data.length)
      if (at === scan) return null
      scanned = true
    }
    else at += size
  }
  return null
}

function webp(data: Buffer): Dimensions | null {
  if (data.readUInt32LE(4) + 8 !== data.length || data.toString('latin1', 8, 12) !== 'WEBP') return null
  let frame: Dimensions | null = null
  let canvas: Dimensions | null = null
  let at = 12
  for (let count = 0; at + 8 <= data.length && count < maxSections; count++) {
    const name = data.toString('latin1', at, at + 4)
    const size = data.readUInt32LE(at + 4)
    const start = at + 8
    at = start + size + (size & 1)
    if (at > data.length || name === 'ANIM' || name === 'ANMF') return null
    if (name === 'VP8X') {
      if (start !== 20 || size !== 10 || (data[start]! & 0x02)) return null
      canvas = { width: data.readUIntLE(start + 4, 3) + 1, height: data.readUIntLE(start + 7, 3) + 1 }
    }
    if (name === 'VP8L') {
      if (frame || size <= 5 || data[start] !== 0x2f || data[start + 4]! >> 5) return null
      const bits = data.readUInt32LE(start + 1)
      frame = { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 }
    }
    if (name === 'VP8 ') {
      if (frame || size <= 10 || (data[start]! & 1) || data.readUIntBE(start + 3, 3) !== 0x9d012a) return null
      frame = { width: data.readUInt16LE(start + 6) & 0x3fff, height: data.readUInt16LE(start + 8) & 0x3fff }
    }
  }
  if (at !== data.length || (canvas && (canvas.width !== frame?.width || canvas.height !== frame?.height))) return null
  return frame
}

export function imageMetadata(data: Buffer) {
  if (data.length < 12 || data.length > PLATFORM_IMAGE_LIMITS.maxBytes) return null
  let dimensions: Dimensions | null
  let contentType: string
  if (data.subarray(0, 8).equals(pngSignature)) { dimensions = png(data); contentType = 'image/png' }
  else if (data.readUInt16BE(0) === 0xffd8) { dimensions = jpeg(data); contentType = 'image/jpeg' }
  else if (data.toString('latin1', 0, 4) === 'RIFF') { dimensions = webp(data); contentType = 'image/webp' }
  else return null
  return dimensions?.width && dimensions.height ? { ...dimensions, contentType, byteSize: data.length } : null
}

/** Validate compressed PNG scanlines after enforcing dimension limits. Stream even 16-bit Adam7 images. */
export async function validPngPixels(data: Buffer, { width, height }: Dimensions): Promise<boolean> {
  const channels: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }
  const bits = channels[data[25]!]! * data[24]!
  const passes = data[28] === 0 ? [[0, 0, 1, 1] as const] : [
    [0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2],
  ] as const
  const layout = passes.map(([x, y, dx, dy]) => ({
    columns: Math.ceil((width - x) / dx), rows: Math.ceil((height - y) / dy),
  })).filter(pass => pass.columns > 0 && pass.rows > 0)
    .map(pass => ({ rowBytes: 1 + Math.ceil(pass.columns * bits / 8), rows: pass.rows }))
  let chunkAt = 8
  let offset = 0
  let end = 0
  const compressed = new ReadableStream<Uint8Array<ArrayBuffer>>({
    pull(controller) {
      while (offset === end) {
        if (chunkAt >= data.length) { controller.close(); return }
        const size = data.readUInt32BE(chunkAt)
        const start = chunkAt + 8
        const type = data.toString('latin1', chunkAt + 4, start)
        chunkAt = start + size + 4
        if (type === 'IDAT') { offset = start; end = start + size }
      }
      const next = Math.min(end, offset + 8192)
      controller.enqueue(Uint8Array.from(data.subarray(offset, next)))
      offset = next
    },
  })
  const reader = compressed.pipeThrough(new DecompressionStream('deflate')).getReader()
  let pass = 0
  let row = 0
  let column = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) return pass === layout.length
      for (let at = 0; at < value.length;) {
        const current = layout[pass]
        if (!current || (column === 0 && value[at]! > 4)) {
          await reader.cancel()
          return false
        }
        const used = Math.min(value.length - at, current.rowBytes - column)
        at += used
        column += used
        if (column === current.rowBytes) {
          column = 0
          if (++row === current.rows) { pass++; row = 0 }
        }
      }
    }
  }
  catch { return false }
  finally { reader.releaseLock() }
}
