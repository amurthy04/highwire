/**
 * Offline validation of every region using the actual game decoder.
 * npx tsx tools/geo/validate.ts [public/geo] [output.json]
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { decodeTile, emptyTile } from '../../src/geo/codec'
import type { GeoLOD, GeoPolygon, GeoTile } from '../../src/geo/types'

const directory = process.argv[2] || 'public/geo'
function inflate(file: string): ArrayBuffer {
  const result = gunzipSync(readFileSync(join(directory, file)))
  return result.buffer.slice(result.byteOffset, result.byteOffset + result.byteLength) as ArrayBuffer
}
const index = new DataView(inflate('index.bin'))
if (index.getUint32(0) !== 0x48574931 || (index.byteLength-4) % 5) throw Error('Unrecognized region index')

function counters() {
  return { regions: 0, tiles: 0, empty: 0, buildings: 0, outlines: 0, parts: 0, doitt: 0, surveyedPatches: 0,
           roads: 0, trees: 0, areas: 0, water: 0, maxHeight: 0, maxBuildings: 0, maxRoads: 0 }
}
const totals = { detail: counters(), distant: counters() }
let tile: GeoTile
const errors: Record<string, number> = {}
const examples: Record<string, string[]> = {}
const fail = (problem: string, id: number | string) => {
  errors[problem] = 1 + (errors[problem] ?? 0)
  if (errors[problem] <= 12) (examples[problem] ??= []).push([tile.lod,tile.tx,tile.tz,id].join('/'))
}
function polygon(p: GeoPolygon, type: string, id: string | number) {
  const { points, holes } = p
  const n = points.length / 2
  let start = 0
  for (let ring = 0; ring <= (holes?.length ?? 0); ring++) {
    const end = holes?.[ring] ?? n
    if (end > n || end - start < 3) fail(type+' ring size', id)
    let area = 0
    for (let i = start, j = end-1; i < end; j = i++) {
      area += points[2*j]*points[2*i+1] - points[2*i]*points[2*j+1]
      if (points[2*i] === points[2*j] && points[2*i+1] === points[2*j+1]) fail(type+' repeated point', id)
    }
    if (area === 0) fail(type+' zero area', id)
    else if (ring ? area >= 0 : area < 0) fail(type+' winding', id)
    start = end
  }
}
function bounds(pts: number[], type: string, id: number | string) {
  const x = tile.tx*tile.size, z = tile.tz*tile.size
  for (let i=0;i<pts.length;i+=2) {
    if (pts[i]<x || pts[i]>x+tile.size || pts[i+1]<z || pts[i+1]>z+tile.size) {
      fail(type+' bounds', id)
      break
    }
  }
}

const regions = new Set<number>()
let sea = 0
for (let offset=4;offset<index.byteLength;offset+=5) {
  const gx = index.getInt16(offset,true)
  const gz = index.getInt16(offset+2,true)
  const flags = index.getUint8(offset+4)
  const key = gz*65536 + gx
  if (regions.has(key) || ![1,2,3,4].includes(flags)) throw Error('Invalid index entry')
  regions.add(key)
  if (flags === 4) sea++
  const owners = new Map<number, number>()
  for (const lod of ['detail','distant'] as GeoLOD[]) {
    const detail = lod === 'detail'
    if (!(flags & (detail ? 1 : 2)) && !(flags & 4)) continue
    const side = detail ? 8 : 2
    const src = flags & 4 ? null : inflate((detail ? 'd/' : 's/') + gx+'_'+gz+'.bin')
    const stats = totals[lod]
    stats.regions++
    const seen = new Set<number>()
    for (let j=0;j<side;j++) for (let i=0;i<side;i++) {
      const tx = gx*side+i, tz = gz*side+j
      tile = src ? decodeTile(src,tx,tz,lod) : emptyTile(tx,tz,lod,true)
      stats.tiles++
      stats.buildings += tile.buildings.length
      stats.trees += tile.trees.length / 2
      stats.roads += tile.roads.length
      stats.areas += tile.areas.length
      stats.maxBuildings = Math.max(stats.maxBuildings,tile.buildings.length)
      stats.maxRoads = Math.max(stats.maxRoads,tile.roads.length)
      if (!tile.buildings.length && !tile.roads.length && !tile.trees.length && !tile.areas.length) stats.empty++
      bounds(tile.trees,'trees',0)
      for (const b of tile.buildings) {
        const { id } = b
        if (!b.kind || !id || b.height <= b.base || b.height > 750) fail('building attributes',id)
        if ((id>>>24) !== gx+128 || ((id>>>16)&255) !== gz+128) fail('region ID',id)
        if (b.part) stats.parts++
        if (!!b.part !== !!b.parentId) fail('building part parent', id)
        if (b.doittId) stats.doitt++
        if (b.roofY) {
          stats.surveyedPatches++
          if (b.roofY.length !== b.points.length/2 || Math.max(...b.roofY) !== b.height ||
              b.roofY.some(y => y <= b.base)) fail('roof heights',id)
        }
        stats.maxHeight = Math.max(stats.maxHeight,b.height)
        if (seen.has(id) && !b.roofY) fail('non-roof duplicate ID',id)
        seen.add(id)
        const owner = b.ownerZ!*8192 + b.ownerX!
        if (detail) owners.set(id,owner)
        else if (owners.get(id) !== owner) fail('skyline owner',id)
        polygon(b,'building',id)
      }
      for (const r of tile.roads) {
        if (!r.kind || r.width <= 0 || r.points.length < 4) fail('road attributes',r.id)
        bounds(r.points,'road',r.id)
      }
      for (const a of tile.areas) {
        if (!a.kind) fail('area kind',0)
        if (a.kind === 'water') stats.water++
        polygon(a,'area',a.kind)
        bounds(a.points,'area',a.kind)
      }
    }
    stats.outlines += seen.size
  }
  if (regions.size % 1500 === 0) console.log('Read',regions.size,'regions')
}
const report = { regions: regions.size, sea, ...totals, errors, examples }
console.log(JSON.stringify(report,null,2))
if (process.argv[3]) writeFileSync(process.argv[3],JSON.stringify(report))
if (Object.keys(errors).length) process.exitCode = 1
