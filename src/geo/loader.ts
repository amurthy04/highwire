import { decodeTile, emptyTile, REGION_SIZE } from './codec'
import { fetchBinary } from './network'
import { DETAIL_SIZE, DISTANT_SIZE, type GeoLOD, type GeoTile } from './types'

// One request covers 8×8 street-level tiles or 2×2 skyline tiles. Keep only
// the compact binary representation. Several consumers can share a request.
const BYTE_LIMIT = 32 * 1024 * 1024
const cache = new Map<string, ArrayBuffer>()
const pending = new Map<string, Promise<ArrayBuffer>>()
let bytes = 0
let index: Promise<Map<number, number>> | undefined

function readIndex(data: ArrayBuffer): Map<number, number> {
  const view = new DataView(data)
  if (data.byteLength < 4 || (data.byteLength - 4) % 5 || view.getUint32(0) !== 0x48574931) {
    throw new Error('Unrecognized geodata index')
  }
  const map = new Map<number, number>()
  for (let p = 4; p < data.byteLength; p += 5) {
    const x = view.getInt16(p, true), z = view.getInt16(p + 2, true)
    map.set(z * 65536 + x, view.getUint8(p + 4))
  }
  return map
}

function getIndex(): Promise<Map<number, number>> {
  return index ??= fetchBinary('index.bin').then(readIndex).catch(error => {
    index = undefined
    throw error
  })
}

function getRegion(path: string): ArrayBuffer | Promise<ArrayBuffer> {
  const entry = cache.get(path)
  if (entry) {
    cache.delete(path)
    cache.set(path, entry)
    return entry
  }
  const job = pending.get(path)
  if (job) return job
  const request = fetchBinary(path).then(data => {
    cache.set(path, data)
    bytes += data.byteLength
    while (bytes > BYTE_LIMIT || cache.size > 192) {
      const oldest = cache.keys().next().value
      if (oldest === undefined) break
      bytes -= cache.get(oldest)!.byteLength
      cache.delete(oldest)
    }
    return data
  }).finally(() => pending.delete(path))
  pending.set(path, request)
  return request
}

/**
 * Coordinates are integer tile indices. Unmapped regions return empty tiles,
 * while a transport failure rejects and is retryable. An aborted consumer
 * never cancels another consumer's in-flight request for the same region.
 */
export async function loadTile(tx: number, tz: number, lod: GeoLOD = 'detail', signal?: AbortSignal): Promise<GeoTile> {
  signal?.throwIfAborted()
  if (!Number.isSafeInteger(tx) || !Number.isSafeInteger(tz)) throw new RangeError('Invalid tile coordinates')
  const side = REGION_SIZE / (lod === 'detail' ? DETAIL_SIZE : DISTANT_SIZE)
  const x = Math.floor(tx / side), z = Math.floor(tz / side)
  if (Math.abs(x) > 32767 || Math.abs(z) > 32767) return emptyTile(tx, tz, lod)
  const flags = (await getIndex()).get(z * 65536 + x) ?? 0
  signal?.throwIfAborted()
  if (!(flags & (lod === 'detail' ? 1 : 2))) return emptyTile(tx, tz, lod, !!(flags & 4))
  const data = await getRegion(`${lod === 'detail' ? 'd' : 's'}/${x}_${z}.bin`)
  signal?.throwIfAborted()
  return decodeTile(data, tx, tz, lod)
}
