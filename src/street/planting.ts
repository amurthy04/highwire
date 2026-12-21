import { footprint, gardenStyle, houseEntries } from '../city/style'
import type { GeoArea } from '../geo/types'
import { terrain } from '../terrain'
import { along, scratchPoint, type RoadCell } from './network'
import { inPolygon, key2, random, rng, smooth, TAU } from './math'
import { bryantLawn } from './park'

export interface Tree {
  x:number
  y:number
  z:number
  size:number
  profile:number
  turn:number
  hue:number
  value:number
  distance:number
}

/** Only inferred woodland stems can become evergreens. These soft regional
 * envelopes represent mixed northern and upland woods, the NJ Pinelands and
 * the central Long Island pine barrens. They aren't mapped species records. */
function evergreenShare(x:number,z:number,elevation:number) {
  const nj=((x+53300+.49*(z-119300))/30200)**2+((z-119300)/55100)**2
  const li=((x-99900)/21800)**2+((z+16100+.47*(x-99900))/9400)**2
  const pine=1-smooth(.33,1.24,Math.min(nj,li))
  const northern=smooth(205000,365000,-z)
  const upland=smooth(285,860,elevation)
  return .042+.66*pine+.13*northern+(.32+.18*northern)*upland
}

/** Fill polygon rows including their interior rings, without rejection sampling
 * huge woodland boundaries for every individual trunk. */
function scatter(area:GeoArea,gap:number,rand:()=>number,emit:(x:number,z:number)=>void) {
  const p=area.points
  let z0=Infinity, z1=-Infinity
  for(let i=1;i<p.length;i+=2){z0=Math.min(z0,p[i]);z1=Math.max(z1,p[i])}
  const spans:number[]=[]
  for(let z=z0+gap*.32;z<z1;z+=gap) {
    spans.length=0
    let start=0,hole=0
    while(start<p.length) {
      const end=area.holes && hole<area.holes.length?area.holes[hole++]*2:p.length
      for(let i=start,j=end-2;i<end;j=i,i+=2) {
        if ((p[i+1]>z)!==(p[j+1]>z)) spans.push(p[j]+(p[i]-p[j])*(z-p[j+1])/(p[i+1]-p[j+1]))
      }
      start=end
    }
    spans.sort((a,b)=>a-b)
    for(let i=0;i<spans.length-1;i+=2) {
      for(let x=spans[i]+rand()*gap;x<spans[i+1];x+=gap){
        emit(x+(rand()-.5)*gap*.76,z+(rand()-.5)*gap*.78)
      }
    }
  }
}

export function planting(cell:RoadCell) {
  const {tile,urban,barriers,routes}=cell
  const rand=rng(key2(tile.tx,tile.tz))
  const result:Tree[]=[]
  const occupied=new Set<number>()
  const grid=(x:number,z:number)=>Math.floor(x/3.7)*524288+Math.floor(z/3.7)
  const water=tile.areas.filter(a=>a.kind==='water')
  const x0=tile.tx*tile.size,z0=tile.tz*tile.size
  // Park boundaries can include a river. Check all sources after any curb
  // offset and scatter, at the precision actually sent back by the worker.
  // Outside this tile its clipped water polygons no longer cover the site.
  function drySite(x:number,z:number) {
    return x>=x0 && x<x0+tile.size && z>=z0 && z<z0+tile.size &&
      !water.some(a=>inPolygon(x,z,a.points,a.holes))
  }
  let synthetic=false
  function add(x:number,z:number,size:number,site:'street'|'woods'|'lot'='street') {
    // Preserve mapped trees. Leave the Washington Square fountain court
    // and the open lawn beside the Liberty Walk cove clear of scatter.
    if(synthetic) {
      if(Math.abs(x+4965.5)<62 && z>6572 && z<6660 && Math.abs((x+4965.5)*.842-(z-6572)*.54)<10)return
      if(Math.abs(x+992)<30 && (x+991.846)**2+(z-1953.042)**2<28.75**2)return
      if(x> -4960 && x< -4650 && z>4700 && z<4995){
        const u=x+4841,v=z-4806
        if(Math.abs(.84*u+.54*v)<96 && Math.abs(.84*v-.54*u)<47)return
      }
    }
    x=Math.fround(x);z=Math.fround(z)
    const id=grid(x,z)
    if(occupied.has(id) || barriers.blocked(x,z) || !drySite(x,z)) return
    occupied.add(id)
    const y=terrain(x,z)+.02,forest=site!=='street'
    let profile=forest&&rand()>.84?2:Math.floor(rand()*4)
    // A separate hash leaves later surveyed positions and scatter unchanged.
    if(site==='woods'&&random(key2(Math.floor(x),Math.floor(z)))<evergreenShare(x,z,y))profile=4
    let hue=rand()
    if(forest) hue=(hue+.23*Math.sin(x*.014+z*.022)+.25)%1
    const turn=rand()*TAU,value=.66+rand()*.45
    // Bryant Park's open lawn, aligned with the inside of the perimeter
    // walk. Keep surveyed stems and consume each inferred tree's random
    // draws before skipping it so the rest of the tile stays unchanged.
    if(synthetic&&bryantLawn(x,z))return
    result.push({x,z,size,y,profile,hue,turn,value,distance:0})
  }

  // Preserve surveyed street trees, deduplicating coincident OSM and census points.
  for(let i=0;i<tile.trees.length;i+=2) {
    const point=barriers.treeSite(tile.trees[i],tile.trees[i+1])
    if(point) add(point.x,point.z,.59+rand()*.49)
  }
  synthetic=true
  if(tile.trees.length<65) {
    const sample=scratchPoint()
    for(const r of routes) {
      if(!r.walk || r.highway || r.road.bridge)continue
      const gap=urban<.53?20:16.8
      for(const s of [-1,1]) {
        let at=gap*random(r.seed+15*s)
        for(;at<r.length;at+=gap*(.81+.37*rand())) {
          if(rand()>.70)continue
          const offset=r.curb+(urban<.53?r.walk+1.+rand()*2.:.93)
          along(r,at,offset*s,sample)
          const {x,z,node}=sample
          const a=r.nodes[node],b=r.nodes[node+1]
          if (Math.min(a.from+at-a.s,b.to+b.s-at)<4.95) continue
          add(x,z,.61+.54*rand())
        }
      }
    }
  }
  for(const area of tile.areas) {
    const woods=area.kind==='woods'
    if (!woods && area.kind!=='park')continue
    scatter(area,woods?7.4:12.4,rand,(x,z)=>{
      const patch=Math.sin(x*.098+z*.053)+Math.cos(.039*x-.064*z)
      if(woods?rand()<.12:rand()>.37+.185*patch) return
      add(x,z,(woods?.84:.78)+rand()*(woods?.84:.47),woods?'woods':'street')
    })
  }

  // Outside the census footprint, give residential lots a sparse canopy of
  // their own. Keep fields, beaches, industry, open water and parking clear.
  if(urban<.69 && tile.trees.length<42 && tile.buildings.length>2) {
    const parcels=tile.areas.filter(a=>a.kind!=='woods' && a.kind!=='park' && a.kind!=='water')
    const count=Math.min(860,Math.round(tile.buildings.length*(1.48+(1.-urban)*1.55)))
    for(let j=0;j<count;j++) {
      const x=cell.x-256+rand()*512, z=cell.z-256+rand()*512
      if (parcels.some(a=>inPolygon(x,z,a.points,a.holes)))continue
      add(x,z,.68+.78*rand(),'lot')
    }
  }
  // Low ornamental crowns sit either side of the steps. Keep the existing
  // street tree census and its RNG sequence independent of these additions.
  const parking=tile.areas.filter(a=>a.kind==='parking')
  for(const b of tile.buildings) {
    const style=gardenStyle(b)
    if(!style)continue
    const p=b.points,n=p.length/2
    for(const [i,door] of houseEntries(b,footprint(b),style)) {
      const j=(i+n-1)%n,dx=p[2*j]-p[2*i],dz=p[2*j+1]-p[2*i+1]
      const w=Math.hypot(dx,dz),u=dx/w,v=dz/w
      const gap=1.14+rand()*.31
      const hue=.11+.54*rand()
      for(const offset of [door-2.37-gap,door-2.37,door+2.37]) {
        if(offset<.86 || offset>w-.86 || rand()<.18)continue
        const x=Math.fround(p[2*i]+u*offset-v*1.29),z=Math.fround(p[2*i+1]+v*offset+u*1.29)
        if(!drySite(x,z) || occupied.has(grid(x,z)) || barriers.blocked(x,z) ||
           barriers.blocked(x-v*1.26,z+u*1.26) || parking.some(a=>inPolygon(x,z,a.points,a.holes)))continue
        const size=.151+.089*rand()
        result.push({x,z,y:terrain(x,z)-3.45*size,size,profile:0,hue,
          turn:rand()*TAU,value:.57+rand()*.38,distance:0})
      }
    }
  }
  return result
}
