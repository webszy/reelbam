import { OutputPersistenceError } from '../../../packages/data/src/video/output.ts'

const invalid = () => new OutputPersistenceError('invalid_video_output')

function lengthOf(header: Buffer, at: number, available: number) {
  const size = header.readUInt32BE(at)
  if (size === 0) return available
  if (size !== 1) return size
  if (at + 16 > header.length) throw invalid()
  const extended = Number(header.readBigUInt64BE(at + 8))
  if (!Number.isSafeInteger(extended)) throw invalid()
  return extended
}

function videoTrack(boxes: Buffer, depth = 0): boolean {
  const path = ['trak', 'mdia', 'hdlr']
  let found = false
  for (let at = 0; at < boxes.length;) {
    if (at + 8 > boxes.length) throw invalid()
    const headerSize = boxes.readUInt32BE(at) === 1 ? 16 : 8
    const size = lengthOf(boxes, at, boxes.length - at)
    if (size < headerSize || size > boxes.length - at) throw invalid()
    if (boxes.toString('latin1', at + 4, at + 8) === path[depth]) {
      const body = boxes.subarray(at + headerSize, at + size)
      if (depth === 2) {
        if (body.length < 24) throw invalid()
        if (body.toString('latin1', 8, 12) === 'vide') found = true
      }
      else if (videoTrack(body, depth + 1)) found = true
    }
    at += size
  }
  return found
}

/** Check ISO BMFF structure incrementally. No samples or complete media payload are retained. */
export class Mp4Inspector {
  private header = Buffer.alloc(16)
  private headerBytes = 0
  private headerSize = 8
  private remaining = 0
  private type = ''
  private metadata: Buffer | undefined
  private fileType = false
  private hasTrack = false
  private hasMedia = false

  constructor(private readonly maximumFileSize: number) {}

  write(chunk: Uint8Array) {
    let at = 0
    while (at < chunk.length) {
      if (!this.remaining) {
        const n = Math.min(this.headerSize - this.headerBytes, chunk.length - at)
        this.header.set(chunk.subarray(at, at + n), this.headerBytes)
        this.headerBytes += n
        at += n
        if (this.headerBytes < this.headerSize) continue
        if (this.headerSize === 8 && this.header.readUInt32BE(0) === 1) {
          this.headerSize = 16
          continue
        }
        this.type = this.header.toString('latin1', 4, 8)
        // A terminal mdat may extend to EOF. The download byte cap still applies on every chunk.
        const size = lengthOf(this.header, 0, Infinity)
        if (size < this.headerSize || (size === Infinity ? this.type !== 'mdat' : size > this.maximumFileSize)
          || (!this.fileType && this.type !== 'ftyp')) throw invalid()
        this.remaining = size - this.headerSize
        this.headerBytes = 0
        this.headerSize = 8
        if (this.type === 'ftyp') {
          if (this.fileType || this.remaining < 8 || this.remaining > 4096 || this.remaining % 4) throw invalid()
          this.metadata = Buffer.alloc(this.remaining)
        }
        if (this.type === 'moov') {
          if (!this.remaining || this.remaining > 2 * 1024 * 1024) throw invalid()
          this.metadata = Buffer.alloc(this.remaining)
        }
      }
      const n = Math.min(this.remaining, chunk.length - at)
      if (this.metadata) this.metadata.set(chunk.subarray(at, at + n), this.metadata.length - this.remaining)
      if (this.type === 'mdat' && n > 0) this.hasMedia = true
      this.remaining -= n
      at += n
      if (!this.remaining && this.metadata) {
        if (this.type === 'moov') {
          if (videoTrack(this.metadata)) this.hasTrack = true
        }
        else {
          // Major brand, minor version, then zero or more four-byte compatible brands.
          if (!/^[\x20-\x7e]{4}$/.test(this.metadata.toString('latin1', 0, 4))) throw invalid()
          this.fileType = true
        }
        this.metadata = undefined
      }
    }
  }

  finish() {
    if ((this.remaining && this.remaining !== Infinity) || this.headerBytes || !this.fileType || !this.hasMedia || !this.hasTrack) throw invalid()
  }
}
