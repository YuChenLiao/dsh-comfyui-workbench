/**
 * 零依赖 ZIP 打包与解包（供工作流整包分享、相册导出与个人素材库复用）。
 *
 * - `buildZip`：Store（method=0）；
 * - `readZip`：同时支持 Store（method=0）与 Deflate（method=8，经 `node:zlib.inflateRawSync`）；
 * - 内置安全边界：条目数上限、单文件上限、解压总体积上限（防 zip-bomb），拒绝绝对路径、盘符前缀与 `..` 穿越。
 */
import zlib from 'node:zlib'

const CRC_TABLE = (() => {
  const table = new Int32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c
  }
  return table
})()

/** 一个待写入或解包得到的 ZIP 条目。 */
export interface ZipEntry {
  name: string
  data: Buffer
}

/** 解包体积与条目上限。 */
export interface ReadZipLimits {
  maxEntries?: number
  maxEntryBytes?: number
  maxTotalBytes?: number
}

const DEFAULT_MAX_ENTRIES = 2_000
const DEFAULT_MAX_ENTRY_BYTES = 16 * 1024 * 1024
const DEFAULT_MAX_TOTAL_BYTES = 128 * 1024 * 1024

function crc32(buffer: Buffer): number {
  let crc = -1
  for (let i = 0; i < buffer.length; i += 1) {
    crc = (crc >>> 8) ^ (CRC_TABLE[(crc ^ (buffer[i] ?? 0)) & 0xff] ?? 0)
  }
  return (crc ^ -1) >>> 0
}

/** 校验 ZIP 内相对路径，挡住目录穿越、绝对路径与驱动器前缀。 */
function sanitizeZipPath(raw: string): string {
  if (raw.includes('\0')) throw new Error(`ZIP 包含非法路径：${raw}`)
  if (raw.startsWith('/') || raw.startsWith('\\')) {
    throw new Error(`ZIP 不允许绝对路径：${raw}`)
  }
  const normalized = raw.replace(/\\/g, '/')
  if (normalized === '' || normalized.endsWith('/')) return ''
  if (/^[A-Za-z]:/.test(normalized)) {
    throw new Error(`ZIP 包含非法驱动器路径：${raw}`)
  }
  const parts = normalized.split('/')
  for (const part of parts) {
    if (part === '' || part === '.' || part === '..') {
      throw new Error(`ZIP 包含危险路径穿越：${raw}`)
    }
  }
  return parts.join('/')
}

/** 打一个「仅存储、不压缩」的 ZIP。 */
export function buildZip(entries: readonly ZipEntry[]): Buffer {
  const locals: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0

  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8')
    const crc = crc32(entry.data)

    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6) // 文件名按 UTF-8 解释
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(entry.data.length, 18)
    local.writeUInt32LE(entry.data.length, 22)
    local.writeUInt16LE(name.length, 26)
    locals.push(local, name, entry.data)

    const header = Buffer.alloc(46)
    header.writeUInt32LE(0x02014b50, 0)
    header.writeUInt16LE(20, 4)
    header.writeUInt16LE(20, 6)
    header.writeUInt16LE(0x0800, 8)
    header.writeUInt32LE(crc, 16)
    header.writeUInt32LE(entry.data.length, 20)
    header.writeUInt32LE(entry.data.length, 24)
    header.writeUInt16LE(name.length, 28)
    header.writeUInt32LE(offset, 42)
    central.push(header, name)

    offset += local.length + name.length + entry.data.length
  }

  const centralBuffer = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(centralBuffer.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, centralBuffer, end])
}

/** 读取 ZIP 文件（支持 Store 与 Deflate），并强制路径与体积安全边界。 */
export function readZip(buffer: Buffer, limits: ReadZipLimits = {}): ZipEntry[] {
  const maxEntries = limits.maxEntries ?? DEFAULT_MAX_ENTRIES
  const maxEntryBytes = limits.maxEntryBytes ?? DEFAULT_MAX_ENTRY_BYTES
  const maxTotalBytes = limits.maxTotalBytes ?? DEFAULT_MAX_TOTAL_BYTES

  if (buffer.length < 22) throw new Error('ZIP 文件不完整')

  const minOffset = Math.max(0, buffer.length - 22 - 65535)
  let eocd = -1
  for (let i = buffer.length - 22; i >= minOffset; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('不是有效的 ZIP 文件（找不到目录尾）')

  const totalEntries = buffer.readUInt16LE(eocd + 10)
  if (totalEntries > maxEntries) throw new Error(`ZIP 文件过多（${totalEntries} > ${maxEntries}）`)
  const cdSize = buffer.readUInt32LE(eocd + 12)
  const cdOffset = buffer.readUInt32LE(eocd + 16)
  if (cdOffset + cdSize > buffer.length) throw new Error('ZIP 中央目录越界')

  const out: ZipEntry[] = []
  let pos = cdOffset
  let totalUncompressed = 0

  for (let i = 0; i < totalEntries; i += 1) {
    if (pos + 46 > buffer.length || buffer.readUInt32LE(pos) !== 0x02014b50) {
      throw new Error('ZIP 中央目录损坏')
    }
    const method = buffer.readUInt16LE(pos + 10)
    const expectedCrc = buffer.readUInt32LE(pos + 16)
    const compSize = buffer.readUInt32LE(pos + 20)
    const uncompSize = buffer.readUInt32LE(pos + 24)
    const nameLen = buffer.readUInt16LE(pos + 28)
    const extraLen = buffer.readUInt16LE(pos + 30)
    const commentLen = buffer.readUInt16LE(pos + 32)
    const localOffset = buffer.readUInt32LE(pos + 42)
    const rawName = buffer.subarray(pos + 46, pos + 46 + nameLen).toString('utf8')
    pos += 46 + nameLen + extraLen + commentLen

    if (rawName.endsWith('/')) continue
    const safeName = sanitizeZipPath(rawName)
    if (safeName === '') continue

    if (uncompSize > maxEntryBytes) throw new Error(`ZIP 单文件过大：${safeName}`)
    if (localOffset + 30 > buffer.length || buffer.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new Error(`ZIP 本地文件头损坏：${safeName}`)
    }
    const localNameLen = buffer.readUInt16LE(localOffset + 26)
    const localExtraLen = buffer.readUInt16LE(localOffset + 28)
    const dataStart = localOffset + 30 + localNameLen + localExtraLen
    if (dataStart + compSize > buffer.length) throw new Error(`ZIP 文件数据截断：${safeName}`)
    const compressed = buffer.subarray(dataStart, dataStart + compSize)

    let data: Buffer
    if (method === 0) {
      data = Buffer.from(compressed)
    } else if (method === 8) {
      data = zlib.inflateRawSync(compressed, { maxOutputLength: maxEntryBytes })
    } else {
      throw new Error(`不支持的 ZIP 压缩方式（method=${method}）：${safeName}`)
    }

    if (data.length > maxEntryBytes) throw new Error(`ZIP 解压后单文件过大：${safeName}`)
    totalUncompressed += data.length
    if (totalUncompressed > maxTotalBytes) throw new Error('ZIP 解压总大小超过安全上限')

    if (expectedCrc !== 0 && crc32(data) !== expectedCrc) {
      throw new Error(`ZIP 文件校验失败（CRC 不一致）：${safeName}`)
    }
    out.push({ name: safeName, data })
  }

  return out
}
