import { Earcut } from 'three/src/extras/Earcut.js'
import { plan, hash, gardenStyle } from '../city/style'
import { edges, groundPanel } from '../city/geometry'
import { clipTerrainTriangle, terrain } from '../terrain'
import type { GeoTile } from '../geo/types'
import { clamp, distanceSq, inPolygon, segmentSq } from './math'
import { makeRoutes, urbanFactor, type RoadCell, type Route } from './network'
import { bridgeColumns } from './bridge'
import { BENCH, BICYCLE, PLANTER, RACK, siteRadius, type Site } from './sites'
import type { Tree } from './planting'

type Ring=number[]
interface Bounds {x0:number;z0:number;x1:number;z1:number}
interface Face extends Bounds {
  x:number;z:number;dx:number;dz:number;length:number;max:number
  entrance:number;seed:number;shop:boolean
}
interface Cut extends Bounds {points:Ring}
interface Rail extends Cut {
  x:number;z:number;dx:number;dz:number;s:number;width:number
  length:number;first:number;last:number
}
interface Street extends Cut {x:number;z:number;u:number;v:number;radius:number;curb:number;lo:number;hi:number}
interface RoadData {roads:Cut[];streets:Street[];rails:Rail[];gaps:WeakMap<Face,number>;extent:Bounds}
interface FrontageData extends RoadData {facades:Face[];greens:Cut[]}
const intersects=(a:Bounds,b:Bounds)=>a.x0<b.x1&&a.z0<b.z1&&a.x1>b.x0&&a.z1>b.z0
const weak=new WeakMap<GeoTile,FrontageData>()
const corridors=new WeakMap<GeoTile,RoadData>()
const live=new WeakMap<GeoTile,RoadCell>()

/** Keep the exact road miters available to neighbors on the frame thread.
 * Weak keys let the stream forget both geometry and graph when a tile leaves. */
export function roadFrontage(cell:RoadCell) {live.set(cell.tile,cell)}

function mask(points:Ring):Cut {
  let x0=Infinity,z0=Infinity,x1=-Infinity,z1=-Infinity
  for(let i=0;i<points.length;i+=2){
    x0=Math.min(x0,points[i]);z0=Math.min(z0,points[i+1])
    x1=Math.max(x1,points[i]);z1=Math.max(z1,points[i+1])
  }
  return {points,x0,z0,x1,z1}
}

function roadFootprint(data:RoadData,r:Route) {
  if(r.road.bridge||r.road.tunnel)return
  // Slightly tuck under the sidewalk edge. The 12 cm sidewalk and the
  // existing flared ramp still own the entire approach to the carriageway.
  const width=r.curb+r.walk-(r.walk>.3?.055:0)
  for(let i=1;i<r.nodes.length;i++) {
    const a=r.nodes[i-1],b=r.nodes[i]
    const span=(width:number)=>mask([
      a.x-a.ox*width,a.z-a.oz*width,b.x-b.ox*width,b.z-b.oz*width,
      b.x+b.ox*width,b.z+b.oz*width,a.x+a.ox*width,a.z+a.oz*width,
    ])
    const cut=span(width)
    if(r.road.kind==='rail'&&r.urban>.47&&r.curb>1){
      data.rails.push({...cut,x:a.x,z:a.z,dx:a.dx,dz:a.dz,s:a.s,width:r.curb,
        length:b.s-a.s,first:a.dx*a.ox+a.dz*a.oz,last:a.dx*b.ox+a.dz*b.oz})
      continue
    }
    data.roads.push(cut)
    if(r.drive&&r.walk>0&&!r.highway)data.streets.push({
      ...span(r.curb+r.walk),x:a.x,z:a.z,u:b.x,v:b.z,radius:width,curb:r.curb,lo:.08-a.from,hi:b.s-a.s+b.to-.08,
    })
  }
}

function corridorsOf(tile:GeoTile,cell=live.get(tile)) {
  const cached=corridors.get(tile)
  if(cached)return cached
  const x=tile.tx*tile.size,z=tile.tz*tile.size
  const extent={x0:x-48,z0:z-48,x1:x+tile.size+48,z1:z+tile.size+48}
  const data:RoadData={roads:[],streets:[],rails:[],extent,gaps:new WeakMap()}
  for(const route of cell?.routes??makeRoutes(tile))roadFootprint(data,route)
  corridors.set(tile,data)
  return data
}

/** Infer hardscape only between two surveyed features, a ground-floor
 * frontage and a public street facing it. A commercial block can have a
 * generous forecourt. A home or a low-rise garden cannot inherit one. */
function survey(tile:GeoTile) {
  const cached=weak.get(tile)
  if(cached)return cached
  const data:FrontageData={...corridorsOf(tile),facades:[],greens:[]}
  const cell=live.get(tile),urban=cell?.urban??urbanFactor(tile)
  for(const area of tile.areas) {
    const p=area.points
    if(p.length<6)continue
    const ids=Earcut.triangulate(p,area.holes??[])
    for(let i=0;i<ids.length;i+=3){
      const a=2*ids[i],b=2*ids[i+1],c=2*ids[i+2]
      data.greens.push(mask([p[a],p[a+1],p[b],p[b+1],p[c],p[c+1]]))
    }
  }
  if(urban>.32)for(const b of tile.buildings){
    if(b.base-(b.ground??0)>.15||b.height-b.base<3.6||b.kind==='industrial'||
        b.kind==='church'||b.kind==='institutional'||b.kind==='garage'||gardenStyle(b))continue
    const s=plan(b)
    if(s.suburban||!s.floor0||s.area<33)continue
    const shop=s.retail||b.kind==='commercial'||b.kind==='office'
    if(!shop&&(urban<.65||s.h<8))continue
    const max=shop?(urban>.78&&s.h>16&&s.area>1200?27:urban>.55?12:6):5.8
    const p=b.points
    edges(b,(i,j,inside)=>{
      if(inside)return
      const x=p[2*i],z=p[2*i+1],u=p[2*j],v=p[2*j+1]
      const length=Math.hypot(u-x,v-z)
      if(length<2.05)return
      const seed=hash(b.id^Math.imul(i+1,98429))
      const panel=groundPanel(s,seed,false)
      // A short wall uses the entire facade as a single atlas cell. Longer
      // facades use the centered 5.7 m shop or 5.3 m residential door bay.
      const shopBay=length<9.7?length:5.7,homeBay=length<8.65?length:5.3
      const entrance=panel===32||panel===33?length*.5:panel>=34&&panel<38?length*.5+shopBay*.284:
        panel===38||panel===39?length*.5+homeBay*(panel===38?.257:.200):-100
      const pad=max+10
      data.facades.push({x,z,dx:(u-x)/length,dz:(v-z)/length,length,max,entrance,seed,shop,
        x0:Math.min(x,u)-pad,z0:Math.min(z,v)-pad,x1:Math.max(x,u)+pad,z1:Math.max(z,v)+pad})
    })
  }
  weak.set(tile,data)
  return data
}

function reachOn(f:Face,data:RoadData) {
  if(!intersects(f,data.extent))return Infinity
  const known=data.gaps.get(f)
  if(known!==undefined)return known
  let gap=Infinity
  for(const road of data.streets){
    if(!intersects(f,road))continue
    const ax=road.x-f.x,az=road.z-f.z,bx=road.u-f.x,bz=road.v-f.z
    const m=ax*f.dx+az*f.dz,n=bx*f.dx+bz*f.dz
    const a=az*f.dx-ax*f.dz,b=bz*f.dx-bx*f.dz
    if(Math.abs(m-n)<Math.abs(a-b)||Math.max(m,n)<-.2||Math.min(m,n)>f.length+.2)continue
    const midpoint=clamp((clamp(m,0,f.length)+clamp(n,0,f.length))*.5,0,f.length)
    const t=Math.abs(n-m)>.001?clamp((midpoint-m)/(n-m)):0
    const d=a+(b-a)*t-road.radius
    if(d<-.4||d>f.max+1.5)continue
    gap=Math.min(gap,d+Math.abs(a-b)*.53)
  }
  data.gaps.set(f,gap)
  return gap
}

function reach(f:Face,networks:RoadData[]){
  let gap=Infinity
  for(const data of networks)gap=Math.min(gap,reachOn(f,data))
  return gap===Infinity?0:Math.min(f.max,Math.max(.8,gap+.82))
}

// Clip to one closed half-plane and discard zero-area slivers. Coordinates
// remain double-precision until the last interleaved GPU write.
function cut(p:Ring,x:number,z:number,nx:number,nz:number,offset=0) {
  const out:Ring[]=[]
  const inside:Ring=[],outside:Ring=[]
  let a=p[p.length-2],b=p[p.length-1],d=(a-x)*nx+(b-z)*nz+offset
  for(let i=0;i<p.length;i+=2){
    const u=p[i],v=p[i+1],e=(u-x)*nx+(v-z)*nz+offset
    if((e<0)!==(d<0)){
      const t=d/(d-e),cx=a+(u-a)*t,cz=b+(v-b)*t
      inside.push(cx,cz);outside.push(cx,cz)
    }
    ;(e>=0?inside:outside).push(u,v)
    a=u;b=v;d=e
  }
  out.push(inside,outside)
  return out
}

/** Successively peel the outside pieces of each convex exclusion polygon.
 * Concave mapping polygons and their holes were tessellated once in survey. */
function subtract(p:Ring,blocker:Cut,out?:Ring[]) {
  if(!intersects(mask(p),blocker)){out?.push(p);return}
  const b=blocker.points
  let winding=0
  for(let j=0,i=b.length-2;j<b.length;i=j,j+=2)winding+=b[i]*b[j+1]-b[j]*b[i+1]
  if(Math.abs(winding)<1e-6){out?.push(p);return}
  const sign=winding<0?-1:1
  // An early separating axis avoids unnecessary fragments in angled streets.
  for(let j=0,i=b.length-2;j<b.length;i=j,j+=2){
    const nx=(b[i+1]-b[j+1])*sign,nz=(b[j]-b[i])*sign
    // A bisector through an existing corner can repeat that point.
    if(Math.abs(nx)+Math.abs(nz)<1e-7)continue
    let best=-Infinity
    for(let k=0;k<p.length;k+=2)best=Math.max(best,(p[k]-b[i])*nx+(p[k+1]-b[i+1])*nz)
    if(best<=1e-7){out?.push(p);return}
  }
  let rest=p
  for(let j=0,i=b.length-2;j<b.length&&rest.length>=6;i=j,j+=2){
    const [a,c]=cut(rest,b[i],b[i+1],(b[i+1]-b[j+1])*sign,(b[j]-b[i])*sign)
    if(c.length>=6)out?.push(c)
    rest=a
  }
  if(rest.length>=6)return rest
}

const grade=(v:number)=>.115-.00069*v
type Grade=(x:number,z:number)=>number
type Paint=(x:number,z:number)=>void

function patch(p:Ring,area:Bounds) {
  p=cut(p,area.x0,area.z0,1,0)[0]
  if(p.length>=6)p=cut(p,area.x0,area.z0,0,1)[0]
  if(p.length>=6)p=cut(p,area.x1,area.z1,-1,0)[0]
  if(p.length>=6)p=cut(p,area.x1,area.z1,0,-1)[0]
  return p
}

// Material stations and crossfall are evaluated after cutting the geometry
// against the same elevation triangles used for roads and buildings.
function surface(vertices:number[],pieces:Ring[],height:Grade,paint:Paint) {
  const emit=(ax:number,az:number,ay:number,bx:number,bz:number,by:number,cx:number,cz:number,cy:number)=>{
    ay+=height(ax,az);by+=height(bx,bz);cy+=height(cx,cz)
    const dx=bx-ax,dy=by-ay,dz=bz-az,ex=cx-ax,ey=cy-ay,ez=cz-az
    const nx=dy*ez-dz*ey,ny=dz*ex-dx*ez,nz=dx*ey-dy*ex
    if(Math.abs(ny)<.000025)return
    const inv=Math.sign(ny)/Math.hypot(nx,ny,nz)
    const push=(a:number,b:number,c:number)=>{
      vertices.push(a,b,c,nx*inv,ny*inv,nz*inv)
      paint(a,c)
    }
    push(ax,ay,az)
    if(inv>0){push(bx,by,bz);push(cx,cy,cz)}
    else{push(cx,cy,cz);push(bx,by,bz)}
  }
  for(const points of pieces)for(let j=4;j<points.length;j+=2)
    clipTerrainTriangle(points[0],points[1],points[j-2],points[j-1],points[j],points[j+1],emit)
}

/** Where a mapped light rail actually crosses pavement, embed the running
 * rails in slabs. Preserve sleepers and ballast on the open right of way. */
function panels(vertices:number[],rail:Rail,p:Ring,height:Grade,footway=false) {
  const {x,z,dx,dz,s,width,length,first,last}=rail
  // Miter offsets encode the bisector tangent at both survey points.
  // Pass the two factors of a Hermite bend through the existing paint UVs
  // to keep the rails smooth without adding topology at a short corner.
  const enter=clamp(-first*length,-1.68,1.68),exit=clamp(last*length,-1.68,1.68)
  surface(vertices,[p],height,(a,b)=>{
    const u=(b-z)*dx-(a-x)*dz,v=(a-x)*dx+(b-z)*dz
    const t=clamp((v-u*first)/Math.max(.025,length+u*(last-first)))
    vertices.push(9,-1,width,+footway,u,s+v,t,enter+(exit-enter)*t)
  })
}

function levelCrossings(vertices:number[],rail:Rail,streets:Street[],area:Bounds) {
  const strip=patch(rail.points,area)
  if(strip.length<6)return
  for(const road of streets){
    if(!intersects(rail,road))continue
    const overlap=subtract(strip,road)
    if(!overlap)continue
    const {x,z,u,v,curb,lo,hi}=road
    const length=Math.hypot(u-x,v-z),dx=(u-x)/length,dz=(v-z)/length
    // Under a junction the walk may already have ended. Match the flat
    // asphalt first, then profile only the actual curb approaches.
    panels(vertices,rail,overlap,()=>.0435)
    if(hi<=lo||hi<0||lo>length)continue
    let walk=overlap
    if(lo>0)walk=cut(walk,x+dx*lo,z+dz*lo,dx,dz)[0]
    if(walk.length<6)continue
    if(hi<length)walk=cut(walk,x+dx*hi,z+dz*hi,-dx,-dz)[0]
    if(walk.length<6)continue
    const run=Math.min(1.15,curb*.43)
    for(const side of [-1,1]) {
      const nx=-dz*side,nz=dx*side
      const start=cut(walk,x+nx*(curb-run),z+nz*(curb-run),nx,nz)[0]
      if(start.length<6)continue
      const [flat,ramp]=cut(start,x+nx*curb,z+nz*curb,nx,nz)
      if(flat.length>=6)panels(vertices,rail,flat,()=>.124,true)
      if(ramp.length>=6)panels(vertices,rail,ramp,(a,b)=>.124-.0805*(curb-(a-x)*nx-(b-z)*nz)/run)
    }
  }
}

interface Apron { face:Face;depth:number;region:Cut }

// The paving extends past both ends of a facade to close gaps. Measure
// distance out from the wall plus any distance beyond its ends, which is
// max(v,v-u,v+u-length). The neighboring facade owns the overlap wherever
// all three of its linear terms are less than any one of ours.
function divide(pieces:Ring[],f:Face,other:Apron,earlier:boolean) {
  const {face:b,region}=other
  // Break exact ties consistently even when two walls share a survey line.
  const tie=(f.seed-b.seed||(earlier?1:-1))*1e-6
  for(const side of [0,-1,1]){
    const nx=-f.dz+side*f.dx,nz=f.dx+side*f.dz
    const offset=(b.x-f.x)*nx+(b.z-f.z)*nz-(side>0?f.length:0)+tie
    let points=region.points
    for(const end of [0,-1,1]){
      const dx=nx+b.dz-end*b.dx,dz=nz-b.dx-end*b.dz
      const bias=offset+(end>0?b.length:0)
      let lo=Infinity,hi=-Infinity
      for(let i=0;i<points.length;i+=2){
        const d=(points[i]-b.x)*dx+(points[i+1]-b.z)*dz+bias
        lo=Math.min(lo,d);hi=Math.max(hi,d)
      }
      if(hi<=0){points=[];break}
      if(lo<0)points=cut(points,b.x,b.z,dx,dz,bias)[0]
    }
    if(points.length<6)continue
    const blocker=points===region.points?region:mask(points)
    const next:Ring[]=[]
    for(const part of pieces)subtract(part,blocker,next)
    pieces=next
    if(!pieces.length||blocker===region)break
  }
  return pieces
}

/** 14-float layout shared with street surfaces. Local u runs along the wall,
 * v points out toward the sidewalk. A slight crossfall drains toward the curb. */
export function apronMesh(tiles:GeoTile[],x:number,z:number,size:number) {
  if(!tiles.some(tile=>(live.get(tile)?.urban??urbanFactor(tile))>.32))return new Float32Array()
  const area={x0:x,z0:z,x1:x+size,z1:z+size}
  const networks:RoadData[]=[],streets:Street[]=[],faces:Face[]=[],blocks:Cut[]=[],rails:Rail[]=[]
  for(const tile of tiles){
    const data=survey(tile)
    networks.push(data)
    for(const s of data.streets)if(intersects(s,area))streets.push(s)
    for(const face of data.facades)if(intersects(area,face))faces.push(face)
    for(const mask of data.roads)if(intersects(area,mask))blocks.push(mask)
    for(const mask of data.greens)if(intersects(area,mask))blocks.push(mask)
    for(const rail of data.rails)if(intersects(area,rail))rails.push(rail)
  }
  const vertices:number[]=[]
  for(const rail of rails)levelCrossings(vertices,rail,streets,area)
  const aprons:Apron[]=[]
  for(const f of faces){
    const depth=reach(f,networks)
    if(!depth)continue
    const extension=Math.min(f.shop?10:2.15,depth*.98)
    const q=(u:number,v:number)=>[f.x+f.dx*u-f.dz*v,f.z+f.dz*u+f.dx*v]
    const quad=[...q(-extension,-.04),...q(f.length+extension,-.04),...q(f.length+extension,depth),...q(-extension,depth)]
    const region=mask(quad)
    if(intersects(area,region))aprons.push({face:f,depth,region})
  }
  for(let i=0;i<aprons.length;i++){
    const {face:f,depth,region}=aprons[i]
    const p=patch(region.points,area)
    if(p.length<6)continue
    const bounds=mask(p)
    let pieces=[p]
    for(const b of blocks){
      if(!intersects(bounds,b))continue
      const next:Ring[]=[]
      for(const part of pieces)subtract(part,b,next)
      pieces=next
      if(!pieces.length)break
    }
    for(let j=0;j<aprons.length&&pieces.length;j++){
      if(i===j||!intersects(bounds,aprons[j].region))continue
      pieces=divide(pieces,f,aprons[j],j<i)
    }
    const v=(a:number,b:number)=>(b-f.z)*f.dx-(a-f.x)*f.dz
    const height=(a:number,b:number)=>grade(v(a,b))
    for(const rail of rails){
      if(!intersects(bounds,rail)||!pieces.length)continue
      const next:Ring[]=[]
      for(const part of pieces){
        const track=subtract(part,rail,next)
        if(track)panels(vertices,rail,track,height,true)
      }
      pieces=next
    }
    surface(vertices,pieces,height,(a,b)=>vertices.push(
      9,f.seed,+f.shop,f.length,v(a,b),(a-f.x)*f.dx+(b-f.z)*f.dz,f.entrance,depth))
  }
  return new Float32Array(vertices)
}

/** Keep the new furniture completely behind the public path and clear of
 * the door swing, rail bed, mapped green space and surveyed trunks. */
function touches(cut:Cut,x:number,z:number,r:number) {
  if(x<cut.x0-r||x>cut.x1+r||z<cut.z0-r||z>cut.z1+r)return false
  const p=cut.points
  if(inPolygon(x,z,p))return true
  for(let j=0,i=p.length-2;j<p.length;i=j,j+=2)
    if(segmentSq(x,z,p[i],p[i+1],p[j],p[j+1])<r*r)return true
  return false
}

export function dressFrontage(cell:RoadCell,neighbors:RoadCell[],trees:Tree[],sites:Site[]) {
  if(cell.urban<.56)return
  const blockedByPier=bridgeColumns(cell)
  const data=survey(cell.tile)
  const half=cell.tile.size*.5-1.8
  const area={x0:cell.x-half,z0:cell.z-half,x1:cell.x+half,z1:cell.z+half}
  const networks:RoadData[]=[],exclusions:Cut[]=[...data.greens]
  for(const c of neighbors){
    const network=corridorsOf(c.tile,c)
    networks.push(network)
    for(const road of network.roads)if(intersects(area,road))exclusions.push(road)
    for(const rail of network.rails)if(intersects(area,rail))exclusions.push(rail)
  }
  const first=sites.length
  for(const f of data.facades){
    if(!f.shop||f.length<14||f.entrance<0)continue
    const d=reach(f,networks)
    if(d<3.25)continue
    function place(u:number,kind=PLANTER,depth=.91) {
      if(sites.length-first>=48||Math.abs(u-f.entrance)<(depth>3?3.82:2.19))return
      const x=f.x+f.dx*u-f.dz*depth,z=f.z+f.dz*u+f.dx*depth
      if(Math.abs(x-cell.x)>half||Math.abs(z-cell.z)>half)return
      const r=kind===BENCH||kind===BICYCLE?1.21:.74
      if(exclusions.some(e=>touches(e,x,z,r+.2)))return
      if(trees.some(t=>distanceSq(x,z,t.x,t.z)<(r+t.size*.66)**2))return
      if(sites.some(s=>distanceSq(x,z,s.x,s.z)<(r+siteRadius(s.kind)+.4)**2))return
      for(const c of neighbors){
        if(c.barriers.blocked(x,z))return
        for(const dir of [-1,1])if(c.barriers.blocked(x+f.dx*r*dir,z+f.dz*r*dir))return
      }
      const y=terrain(x,z)+grade(depth)
      if(blockedByPier?.(x,y,z,r))return
      sites.push({kind,x,y,z,
        yaw:Math.atan2(f.dx,f.dz),phase:0,style:hash(f.seed*1e8+u*79),distance:0})
    }
    place(f.entrance-2.65)
    place(f.entrance+2.65)
    if(f.length>29&&d>4.2) {
      place(3.1)
      place(f.length-3.1)
      if(f.length>37)place(f.length*.28,BENCH,1.08)
    }
    // On genuinely deep setbacks, arrange a planted seating bay parallel to
    // the lobby and leave a second unobstructed route along the display glass.
    if(d>9.8&&f.length>27) {
      const depth=Math.min(7.7,d*.52)
      for(let u=10;u<f.length-6;u+=20.8) {
        if(Math.abs(u-f.entrance)<6.4)continue
        place(u,BENCH,depth)
        place(u-2.1,PLANTER,depth)
        place(u+2.1,PLANTER,depth)
      }
      if(f.length>41){
        place(f.entrance+6.6,RACK,depth)
        place(f.entrance+8.8,BICYCLE,depth)
      }
    }
    if(sites.length-first>=48)break
  }
}

// Fixtures keeps the worker's Site array by reference. Add the plaza sites
// to its tail only while their surrounding streets and doors are resident.
// An occupancy mask makes arrival order immaterial and releases the walkers'
// temporary steering obstacles if a neighboring road streams back out.
interface Furnishing {
  trees:Tree[];sites:Site[];base:number;mask:number;remove:(()=>void)[]
}
const furnishing=new WeakMap<RoadCell,Furnishing>()
export let frontageVersion=0
export function furnishFrontage(cell:RoadCell,trees:Tree[],sites:Site[]) {
  furnishing.set(cell,{trees,sites,base:sites.length,mask:0,remove:[]})
  frontageVersion++
}

export function refreshFrontage(tile:GeoTile,around:(x:number,z:number)=>GeoTile|undefined) {
  const cell=live.get(tile)
  if(!cell)return
  const slot=furnishing.get(cell)
  if(!slot)return
  const nearby:RoadCell[]=[]
  let mask=0
  for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
    const other=around(tile.tx+i,tile.tz+j)
    const owner=other&&live.get(other)
    if(owner){nearby.push(owner);mask|=1<<((i+1)*3+j+1)}
  }
  if(mask===slot.mask)return
  slot.mask=mask
  for(const remove of slot.remove)remove()
  slot.remove.length=0
  slot.sites.length=slot.base
  dressFrontage(cell,nearby,slot.trees,slot.sites)
  for(let i=slot.base;i<slot.sites.length;i++){
    const site=slot.sites[i]
    const remove=cell.barriers.addObject(site.x,site.z,siteRadius(site.kind),true)
    if(remove)slot.remove.push(remove)
  }
}
