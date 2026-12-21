import {
  DETAIL_SIZE, DISTANT_SIZE,
  type AreaKind, type BuildingKind, type GeoLOD, type GeoPolygon, type GeoTile,
  type RoadKind, type RoofShape, type WallMaterial,
} from './types'

const kinds: BuildingKind[] = [
  'other', 'residential', 'apartments', 'office', 'commercial',
  'industrial', 'institutional', 'garage', 'church',
]
const materials: (WallMaterial | undefined)[] = [undefined, 'brick', 'stone', 'glass', 'concrete', 'metal', 'wood']
const roofs: (RoofShape | undefined)[] = [undefined, 'flat', 'gabled', 'hipped', 'pyramidal', 'dome']
const roadKinds: RoadKind[] = [
  'motorway', 'trunk', 'primary', 'secondary', 'tertiary',
  'residential', 'service', 'trail', 'rail',
]
const areas: AreaKind[] = ['water', 'park', 'woods', 'field', 'sand', 'industrial', 'parking']

export const REGION_SIZE = 4096

export function emptyTile(tx: number, tz: number, lod: GeoLOD, ocean = false): GeoTile {
  const size = lod === 'detail' ? DETAIL_SIZE : DISTANT_SIZE
  const tile: GeoTile = { tx, tz, size, lod, buildings: [], roads: [], areas: [], trees: [] }
  if (ocean) {
    const x = tx * size, z = tz * size, u = x + size, v = z + size
    tile.areas.push({ kind: 'water', points: [x, z, u, z, u, v, x, v] })
  }
  return tile
}

/**
 * Each region starts with a magic number and a tile-offset table. All integers
 * are little-endian, so we can skip to one requested tile in constant time.
 * The region cache never holds deserialized objects. Callers may adapt the
 * results to terrain, e.g. by changing the elevation of every roof in-place.
 */
export function decodeTile(region: ArrayBuffer, tx: number, tz: number, lod: GeoLOD): GeoTile {
  const tile = emptyTile(tx, tz, lod)
  const detail = lod === 'detail'
  const view = new DataView(region)
  if (view.getUint32(0) !== (detail ? 0x48574431 : 0x48575331)) {
    throw new Error('Unrecognized geodata region')
  }
  const side = REGION_SIZE / tile.size
  const slot = (tx & (side - 1)) + (tz & (side - 1)) * side
  let pos = view.getUint32(4 + slot * 4, true)
  const end = view.getUint32(8 + slot * 4, true)
  if (pos < 8 + side * side * 4 || end > region.byteLength || end < pos) {
    throw new Error('Invalid geodata offset table')
  }
  if (pos === end) return tile
  const x0 = tx * tile.size, z0 = tz * tile.size
  const units = detail ? 1 / 16 : 1 / 4
  function u8() { return view.getUint8(pos++) }
  function u16() { pos += 2; return view.getUint16(pos - 2, true) }
  function i16() { pos += 2; return view.getInt16(pos - 2, true) }
  function u32() { pos += 4; return view.getUint32(pos - 4, true) }
  function points(count: number): number[] {
    const out = new Array<number>(count * 2)
    for (let i = 0; i < out.length; i += 2) {
      out[i] = x0 + i16() * units
      out[i+1] = z0 + i16() * units
    }
    return out
  }
  function polygon(): GeoPolygon {
    const flags = u16()
    if ((flags & 0x8000) === 0) return { points: points(flags) }
    const n = u16(), holes = new Array<number>(n)
    for (let i = 0; i < n; i++) holes[i] = u16()
    return { points: points(flags & 0x7fff), holes }
  }
  const nb = u16(), nr = u16(), na = u16(), nt = u16()
  for (let i = 0; i < nb; i++) {
    const id = u32(), height = u16() / 10, base = i16() / 10, year = u16(), spec = u16()
    const part = !!(spec & 0x4000)
    const parentId = part ? u32() : undefined
    const doittId = (spec & 0x8000) ? u32() : undefined
    const shape = polygon()
    const roofType = spec >> 7 & 7
    // A surveyed roof plane stores one local height per footprint vertex.
    // Its sibling patches share the original lot ID and tile ownership.
    let roofY: number[] | undefined
    if (roofType === 7) {
      roofY = new Array<number>(shape.points.length / 2)
      for (let j = 0; j < roofY.length; j++) roofY[j] = u16() / 10
    }
    tile.buildings.push({
      part, parentId, doittId, roofY,
      id, height, base, year: year || undefined,
      kind: kinds[spec & 15], material: materials[spec >> 4 & 7], roof: roofType === 7 ? 'flat' : roofs[roofType],
      ownerX: detail ? tx : tx * 4 + (spec >> 10 & 3),
      ownerZ: detail ? tz : tz * 4 + (spec >> 12 & 3),
      ...shape,
    })
  }
  for (let i = 0; i < nr; i++) {
    const id = u32(), flags = u8(), lanes = u8(), width = u16() / 10
    tile.roads.push({
      id, kind: roadKinds[flags & 15], lanes, width, oneWay: !!(flags & 16),
      bridge: !!(flags & 32), tunnel: !!(flags & 64), points: points(u16()),
    })
  }
  for (let i = 0; i < na; i++) tile.areas.push({ kind: areas[u8()], ...polygon() })
  tile.trees = points(nt)
  if (pos !== end) throw new Error('Corrupt geodata tile')
  return tile
}
