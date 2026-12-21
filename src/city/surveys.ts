import type {Building,GeoTile} from '../geo/types'
import type {RoofCell} from '../world/roofs'
import records from './survey-links.json'

// [512 m tile X,Z, OSM family, municipal survey ID, geometry signature,
//  optional single shaft ID for a roof above a multi-tile podium].
const byTile=new Map<number,Map<number,number[]>>()
for(const row of records as number[][]){
  const [tx,tz,parent]=row,k=tz*65536+tx
  let map=byTile.get(k)
  if(!map)byTile.set(k,map=new Map())
  map.set(parent,row)
}

/** Keep the height field and collision walls tied to the same revision of
 * the source. In particular, reject missing members in a multi-part tower. */
export function surveyGroup(parts:Building[]){
  let minX=Infinity,minZ=Infinity,maxX=-Infinity,maxZ=-Infinity
  let leader=parts[0],signature=0,minGround=Infinity
  for(const b of parts){
    if(b.height>leader.height)leader=b
    minGround=Math.min(minGround,b.minGround??b.base)
    // Anchor to relative dimensions, so terrain streaming cannot invalidate
    // the match but a replacement tower on the same lot will.
    const ground=b.ground??0
    let stamp=Math.imul(b.id^Math.round((b.height-ground)*20),16777619)
    stamp=Math.imul(stamp^Math.round((b.base-ground)*20),16777619)
    for(const i of b.holes??[])stamp=Math.imul(stamp^i,16777619)
    for(let i=0;i<b.points.length;i+=2){
      const x=b.points[i],z=b.points[i+1]
      minX=Math.min(minX,x);maxX=Math.max(maxX,x)
      minZ=Math.min(minZ,z);maxZ=Math.max(maxZ,z)
      stamp=Math.imul(stamp^Math.round(x*16),16777619)
      stamp=Math.imul(stamp^Math.round(z*16),16777619)
    }
    signature=(signature+stamp)>>>0
  }
  // The envelope is used solely for RoofCell.read's extent check. Every
  // emitted vertex below comes from the municipal roof record itself.
  const envelope={...leader,minGround,base:leader.ground??leader.base,
    points:[minX,minZ,maxX,minZ,maxX,maxZ,minX,maxZ],holes:undefined}
  return {envelope,signature,minX,minZ,maxX,maxZ}
}

/** A tall shaft may stand on a podium whose other wings belong to
 * neighbouring streamed cells. Only the surveyed planes well above those
 * wings are eligible. Preserve the mapped lower extrusion and its ownership. */
export function shaftProfiles(b:Building,patches:Building[]){
  const ground=b.ground??b.base
  const cutoff=ground+(b.height-ground)*.76
  return patches.filter(p=>p.roofY?.every(h=>h>cutoff))
}

export function measuredProfiles(tile:GeoTile,cell?:RoofCell|null):GeoTile {
  if(!cell || tile.lod!=='detail')return tile
  const links=byTile.get(tile.tz*65536+tile.tx)
  if(!links)return tile
  const families=new Map<number,Building[]>()
  for(const b of tile.buildings){
    const id=b.parentId??b.id
    if(!links.has(id))continue
    const parts=families.get(id)
    if(parts)parts.push(b)
    else families.set(id,[b])
  }
  const matched=new Map<number,Building[]>()
  for(const [parent,parts] of families){
    if(parts.some(b=>'style' in b || b.roofY || b.doittId || (b.year??0)>2015))continue
    const [, , ,doittId,expected,shaft]=links.get(parent)!
    const {envelope,signature}=surveyGroup(parts)
    if(signature!==expected)continue
    if(shaft!=null){
      const tower=parts.find(b=>b.id===shaft)
      if(!tower)continue
      const raw=cell.read({...surveyGroup([tower]).envelope,doittId})
      if(!raw)continue
      const upper=shaftProfiles(tower,raw)
      if(upper.length<2)continue
      const base=Math.min(...upper.map(p=>Math.min(...p.roofY!)))
      const crest=upper.filter(p=>p.height>base+.12).map(p=>({...p,base}))
      if(crest.length)matched.set(parent,[...parts.filter(p=>p!==tower),{...tower,height:base},...crest])
    }else{
      const patches=cell.read({...envelope,doittId})
      if(patches)matched.set(parent,patches)
    }
  }
  if(!matched.size)return tile
  const buildings:Building[]=[]
  for(const b of tile.buildings){
    const id=b.parentId??b.id,patches=matched.get(id)
    if(!patches)buildings.push(b)
    else if(patches.length){
      buildings.push(...patches)
      matched.set(id,[])
    }
  }
  return {...tile,buildings}
}
