import { gardenStyle, type GardenParcel } from '../city/style'
import { terrain } from '../terrain'
import type { Quality } from '../environment'
import type { GeoTile, GeoPolygon, RoadKind, AreaKind } from '../geo/types'
import type { Tree } from './planting'
import type { Site } from './sites'
import type { RoadCell } from './network'

const ROAD_KINDS:RoadKind[]=['motorway','trunk','primary','secondary','tertiary','residential','service','trail','rail']
const COVER:AreaKind[]=['water','park','woods','field','sand','industrial','parking']
export interface BuildJob {
  tx:number
  tz:number
  size:number
  urban:number
  detail:boolean
  elevation:boolean
  quality:Quality
  inputs:Float64Array<ArrayBuffer>
}
export interface Built {
  vertices:Float32Array<ArrayBuffer>
  trees:Float32Array<ArrayBuffer>
  sites:Float32Array<ArrayBuffer>
}

/** Transfer each geographic tile in a single allocation. Building roof samples,
 * height data and unused metadata stay with the main renderer. */
export function pack(tile:GeoTile,cell:RoadCell|undefined,quality:Quality):BuildJob {
  const {tx,tz,size}=tile
  const detail=!!cell
  const buildings=detail?tile.buildings:[]
  const roads=detail?tile.roads:tile.roads.filter(r=>r.bridge&&!r.tunnel)
  const areas=detail?tile.areas:[]
  const trees=detail?tile.trees:[]
  let count=3+trees.length
  for(const b of buildings)count+=4+b.points.length+(b.holes?.length??0)
  for(const a of areas)count+=3+a.points.length+(a.holes?.length??0)
  for(const r of roads)count+=6+r.points.length
  const data=new Float64Array(count)
  let i=0
  const polygon=(p:GeoPolygon)=>{
    data[i++]=p.points.length
    data[i++]=p.holes?.length??0
    data.set(p.points,i); i+=p.points.length
    if(p.holes) {data.set(p.holes,i);i+=p.holes.length}
  }
  data[i++]=buildings.length
  for(const b of buildings) {
    data[i++]=b.base-(b.ground??0)
    data[i++]=gardenStyle(b)
    polygon(b)
  }
  data[i++]=areas.length
  for(const a of areas) {
    data[i++]=COVER.indexOf(a.kind)
    polygon(a)
  }
  data[i++]=roads.length
  for(const r of roads) {
    data[i++]=ROAD_KINDS.indexOf(r.kind)
    data[i++]=r.id
    data[i++]=r.width
    data[i++]=r.lanes
    data[i++]=(r.bridge?1:0)|(r.tunnel?2:0)|(r.oneWay?4:0)
    data[i++]=r.points.length
    data.set(r.points,i);i+=r.points.length
  }
  if(trees.length)data.set(trees,i)
  const x=tx*size,z=tz*size
  const elevation=!!(terrain(x+.5*size,z+.5*size)||terrain(x,z)||terrain(x+size,z)||
    terrain(x,z+size)||terrain(x+size,z+size))
  return {tx,tz,size,detail,urban:cell?.urban??.6,elevation,quality,inputs:data}
}

export function unpack(job:BuildJob) {
  const {tx,tz,size,detail,inputs:data}=job
  const tile:GeoTile={tx,tz,size,lod:detail?'detail':'distant',buildings:[],roads:[],areas:[],trees:[]}
  let i=0
  // All geometry consumers iterate by index. Subarrays avoid duplicating rings.
  const path=(n:number)=>data.subarray(i,(i+=n)) as unknown as number[]
  const polygon=()=>{
    const n=data[i++],k=data[i++]
    const points=path(n)
    return {points,holes:k?path(k):undefined}
  }
  const buildings=data[i++]
  for(let j=0;j<buildings;j++) {
    const base=data[i++]
    const garden=data[i++]
    const b:GardenParcel={id:j,base,height:0,kind:'other',garden,...polygon()}
    tile.buildings.push(b)
  }
  const areas=data[i++]
  for(let j=0;j<areas;j++) {
    const kind=COVER[data[i++]]
    tile.areas.push({kind,...polygon()})
  }
  const roads=data[i++]
  for(let j=0;j<roads;j++) {
    const kind=ROAD_KINDS[data[i++]],id=data[i++],width=data[i++],lanes=data[i++],flags=data[i++]
    tile.roads.push({id,kind,width,lanes,bridge:!!(flags&1),tunnel:!!(flags&2),oneWay:!!(flags&4),
      points:path(data[i++])})
  }
  tile.trees=path(data.length-i)
  return tile
}

export function encodeTrees(trees:Tree[]) {
  const packed=new Float32Array(trees.length*8)
  let i=0
  for(const t of trees) {
    packed[i++]=t.x; packed[i++]=t.y; packed[i++]=t.z
    packed[i++]=t.size; packed[i++]=t.profile; packed[i++]=t.turn
    packed[i++]=t.hue; packed[i++]=t.value
  }
  return packed
}
export function decodeTrees(arr:Float32Array):Tree[] {
  const result:Tree[]=[]
  for(let i=0;i<arr.length;i+=8) result.push({x:arr[i],y:arr[i+1],z:arr[i+2],size:arr[i+3],
    profile:arr[i+4],turn:arr[i+5],hue:arr[i+6],value:arr[i+7],distance:0})
  return result
}

export function encodeSites(sites:Site[]) {
  const packed=new Float32Array(sites.length*7)
  let i=0
  for(const p of sites) {
    packed[i++]=p.kind; packed[i++]=p.x; packed[i++]=p.y; packed[i++]=p.z
    packed[i++]=p.yaw; packed[i++]=p.phase; packed[i++]=p.style
  }
  return packed
}
export function decodeSites(arr:Float32Array):Site[] {
  const result:Site[]=[]
  for(let i=0;i<arr.length;i+=7) result.push({kind:arr[i],x:arr[i+1],y:arr[i+2],z:arr[i+3],
    yaw:arr[i+4],phase:arr[i+5],style:arr[i+6],distance:0})
  return result
}
