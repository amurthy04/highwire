/** Offline transport, lookup, and gameplay coverage tests. Run with npx tsx tools/geo/check.ts. */
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { gunzipSync } from 'node:zlib'
import {
  DETAIL_SIZE, MAP_EXTENT, MAP_MIN, loadGazetteer, loadMapTile,
  loadTile, project, unproject, type GeoTile,
} from '../../src/geo'
import { decodeTile } from '../../src/geo/codec'

const requests = new Map<string, number>()
let failNext = true
globalThis.fetch = async input => {
  const path = String(input)
  assert(path.startsWith('/geo/'))
  requests.set(path, (requests.get(path) ?? 0) + 1)
  if (failNext) {
    failNext = false
    return new Response('Simulated service interruption', { status: 503 })
  }
  const data = await readFile('public'+path)
  // Exercise an HTTP server that has decompressed a file automatically.
  const bytes = path.endsWith('/s/0_0.bin') ? gunzipSync(data) : data
  return new Response(new Uint8Array(bytes))
}
globalThis.createImageBitmap = (async (source: Blob) => {
  assert.equal(source.type,'image/webp')
  const header = Buffer.from(await source.slice(0,12).arrayBuffer())
  assert.equal(header.toString('ascii',0,4),'RIFF')
  assert.equal(header.toString('ascii',8,12),'WEBP')
  return { close() {} } as ImageBitmap
}) as typeof createImageBitmap

function local(lon: number, lat: number) {
  const {x,z} = project(lon,lat)
  assert(Math.abs(unproject(x,z).lon-lon)<1e-7)
  assert(Math.abs(unproject(x,z).lat-lat)<1e-7)
  return {x,z, tx:Math.floor(x/DETAIL_SIZE), tz:Math.floor(z/DETAIL_SIZE)}
}
async function mapAt(x: number,z: number,level: number) {
  const size = MAP_EXTENT >> level
  const map = await loadMapTile(Math.floor((x-MAP_MIN)/size),Math.floor((z-MAP_MIN)/size),level)
  assert(map,'Expected map tile at '+[x,z,level])
  map.close()
}
await assert.rejects(loadTile(0,0),/503/)
const controller = new AbortController()
const aborted = loadTile(1,1,'detail',controller.signal)
controller.abort()
await assert.rejects(aborted,{name:'AbortError'})
const [tile,other,clone] = await Promise.all([loadTile(0,0),loadTile(3,2),loadTile(0,0)])
assert(tile.buildings.length && other.roads.length)
assert.equal(requests.get('/geo/index.bin'),2)
assert.equal(requests.get('/geo/d/0_0.bin'),1)
assert.notEqual(tile.buildings[0].points,clone.buildings[0].points)
const original = tile.buildings[0].height
tile.buildings[0].height = 10000
assert.equal((await loadTile(0,0)).buildings[0].height,original)
failNext = true
await assert.rejects(loadTile(0,0,'distant'),/503/)
assert((await loadTile(0,0,'distant')).buildings.length)
assert.equal(requests.get('/geo/s/0_0.bin'),2)
await assert.rejects(loadTile(NaN,0), RangeError)
assert.equal((await loadTile(10**8,10**8)).buildings.length,0)
const bad = new Uint8Array(300)
assert.throws(()=>decodeTile(bad.buffer,0,0,'detail'),/Unrecognized/)
bad.set([72,87,68,49,12,0,0,0,24])
assert.throws(()=>decodeTile(bad.buffer,0,0,'detail'),/offset table/)
const sites: [string,number,number,number][] = [
  ['Midtown',-73.9857,40.7484,10], ['Lower Manhattan',-74.0133,40.713,10],
  ['NYU',-73.9972,40.7295,10], ['Columbia',-73.9626,40.8075,10],
  ['Princeton',-74.6593,40.3487,10], ['Cornell',-76.485,42.447,10],
  ['Jersey City',-74.0394,40.7193,10], ['Newark',-74.1724,40.7356,10],
  ['Trenton',-74.7569,40.2205,9], ['Atlantic City',-74.431,39.359,9],
  ['New Brunswick',-74.446,40.495,9],['Buffalo',-78.8784,42.8864,9],
  ['Rochester',-77.61,43.157,9], ['Albany',-73.7562,42.6505,9],
  ['Syracuse',-76.1474,43.048,9], ['Plattsburgh',-73.452,44.699,7],
  ['Montauk',-71.9446,41.0359,7], ['Cape May',-74.92,38.934,7],
]
for (const [name,lon,lat,level] of sites) {
  const {tx,tz,x,z} = local(lon,lat)
  const cells:GeoTile[] = []
  for (const i of [-1,0,1]) for (const j of [-1,0,1]) cells.push(await loadTile(tx+i,tz+j))
  const buildings = cells.flatMap(t=>t.buildings)
  assert(buildings.length>8 && cells.some(t=>t.roads.length),name+' lacks streets or buildings')
  if (name === 'Princeton') {
    const hall = buildings.filter(b=>b.id===1921646593)
    assert.equal(Math.max(...hall.map(b=>b.height)),25)
    assert(hall.length>=4 && hall.every(b=>b.roofY))
    assert(buildings.some(b=>b.base===6.8 && b.roofY),'Blair Arch has no opening')
  } else if (name==='Midtown') {
    assert(buildings.some(b=>b.parentId===69267708 && b.height>400))
    assert(buildings.some(b=>b.doittId))
    assert(cells.some(t=>t.trees.length))
  }
  await mapAt(x,z,level)
  console.log(name,buildings.length,'building pieces')
}
await mapAt(0,0,0)
assert.equal(await loadMapTile(-1,0,2),null)
assert.equal(await loadMapTile(1,1,10),null)
const names = await loadGazetteer()
const streets = await loadGazetteer('streets')
assert(names.length>45000 && streets.length>300000)
for (const name of ['Princeton','Nassau Hall','Cornell University','New York University','Buffalo','Rochester']) {
  assert(names.some(p=>p.name===name),name)
}
assert(streets.some(p=>p.name==='Nassau Street' && p.locality.includes('Princeton')))
assert(streets.some(p=>p.name==='Broadway'&&p.locality.includes('New York')))
console.log('Validated',names.length,'places and',streets.length,'streets')
