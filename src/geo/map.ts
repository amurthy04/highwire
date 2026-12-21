import { fetchBinary } from './network'

export const MAP_EXTENT = 1048576
export const MAP_PIXELS = 512
export const MAP_MAX_LEVEL = 10
export const MAP_MIN = -MAP_EXTENT / 2

let coverage: Promise<Set<number>> | undefined

async function readMapIndex(): Promise<Set<number>> {
  const data = await fetchBinary('map/index.bin')
  const view = new DataView(data)
  if (data.byteLength < 4 || (data.byteLength - 4) % 4 || view.getUint32(0) !== 0x48574d31) {
    throw new Error('Unrecognized basemap index')
  }
  const result = new Set<number>()
  for (let i = 4; i < data.byteLength; i += 4) result.add(view.getUint32(i, true))
  return result
}

/**
 * Map origin (-524288,-524288), tx=floor((x+524288)/(1048576>>level)).
 * Level 0 contains the entire world. Levels 8–10 are regional high-resolution
 * insets. Null signals that the parent tile should be used. The caller owns
 * each bitmap and should close it when evicting it from their texture cache.
 */
export async function loadMapTile(tx: number, tz: number, level: number, signal?: AbortSignal): Promise<ImageBitmap | null> {
  signal?.throwIfAborted()
  if (!Number.isInteger(level) || level < 0 || level > MAP_MAX_LEVEL) return null
  if (!Number.isInteger(tx) || !Number.isInteger(tz) || tx < 0 || tz < 0 ||
      tx >= (1 << level) || tz >= (1 << level)) return null
  const available = await (coverage ??= readMapIndex().catch(error => {
    coverage = undefined
    throw error
  }))
  signal?.throwIfAborted()
  if (!available.has((level << 20) | (tz << 10) | tx)) return null
  const bytes = await fetchBinary(`map/${level}/${tx}_${tz}.webp`, signal)
  signal?.throwIfAborted()
  const image = await createImageBitmap(new Blob([bytes], { type: 'image/webp' }))
  if (signal?.aborted) {
    image.close()
    signal.throwIfAborted()
  }
  return image
}

export interface Place {
  name: string
  kind: string
  x: number
  z: number
  locality: string
}

/** Read the OSM names on demand, in descending order of regional prominence. */
export async function loadGazetteer(list: 'places' | 'streets' = 'places', signal?: AbortSignal): Promise<Place[]> {
  const bytes = await fetchBinary(`${list}.bin`, signal)
  signal?.throwIfAborted()
  const rows: [string, string, number, number, string][] = JSON.parse(new TextDecoder().decode(bytes))
  return rows.map(([name, kind, x, z, locality]) => ({ name, kind, x, z, locality }))
}
