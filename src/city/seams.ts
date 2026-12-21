import type {GeoPolygon} from '../geo/types'
import {plan,type Parcel} from './style'
import {contains} from '../world/spatial'

/** Normalize winding on authored footprints, even when holes are supplied. */
export function edges(p: GeoPolygon, callback:(from:number,to:number,inner:boolean)=>void) {
  const a=p.points, n=a.length/2
  let start = 0
  for (let k=0; k<=(p.holes?.length??0); ++k) {
    const stop=p.holes?.[k]??n
    let area=0
    for (let i=start,j=stop-1; i<stop; j=i++)
      area+=a[j*2]*a[i*2+1]-a[i*2]*a[j*2+1]
    const ccw = (area>0) === (k===0)
    for (let i=start,j=stop-1; i<stop; j=i++) callback(ccw?i:j,ccw?j:i,k>0)
    start=stop
  }
}

// Most cuts span an entire edge. Only a partial overlap needs to store
// the breakpoints (fractions along the original edge, starting at zero).
type Section={at:number;lower?:number}
export type ParcelSeams=Map<number,number|Section[]>
export type Seams=Map<Parcel,ParcelSeams>

function cover(seams:Seams,b:Parcel,from:number,y:number,left=0,right=1) {
  let map=seams.get(b)
  if(!map)seams.set(b,map=new Map())
  const old=map.get(from)
  if(!Array.isArray(old)) {
    if(old!=null&&y<=old)return
    if(left===0&&right===1){map.set(from,y);return}
  }
  const sections=Array.isArray(old)?old:[{at:0,lower:old}]
  const out:Section[]=[]
  function append(at:number,lower?:number) {
    if(!out.length||out[out.length-1].lower!==lower)out.push({at,lower})
  }
  for(let i=0;i<sections.length;i++){
    const {at,lower}=sections[i],end=sections[i+1]?.at??1
    if(end<=left||at>=right||lower!=null&&lower>=y){append(at,lower);continue}
    if(at<left)append(at,lower)
    append(Math.max(at,left),y)
    if(end>right)append(right,lower)
  }
  map.set(from,out.length===1?out[0].lower!:out)
}

/** Feed identical wall extents to the opaque mesh, window frames, signs,
 * cornices and doors. Roof outlines and collision polygons remain intact. */
export function facades(p:GeoPolygon,seams:ParcelSeams|undefined,
    visit:(from:number,to:number,inner:boolean,x:number,z:number,ex:number,ez:number,lower?:number)=>void) {
  const a=p.points
  edges(p,(from,to,inner)=>{
    const x=a[2*from],z=a[2*from+1],ex=a[2*to],ez=a[2*to+1]
    const cut=seams?.get(from)
    if(!Array.isArray(cut))return visit(from,to,inner,x,z,ex,ez,cut)
    let ax=x,az=z
    for(let i=0;i<cut.length;i++){
      const end=cut[i+1]?.at??1
      const bx=x+(ex-x)*end,bz=z+(ez-z)*end
      visit(from,to,inner,ax,az,bx,bz,cut[i].lower)
      ax=bx;az=bz
    }
  })
}

type Facet={b:Parcel;from:number;end:number;forward:boolean;top:number;next?:Facet}

/** Surveys sometimes include the foot of an overrun on the rooftop that
 * carries it. Its grounded wall would be buried inside the main volume. */
function buried(family:Parcel[],x:number,z:number,ex:number,ez:number,y:number) {
  const dx=ex-x,dz=ez-z,k=.01/Math.max(.01,Math.sqrt(dx*dx+dz*dz))
  x-=dz*k;z+=dx*k
  return family.some(p=>p.height>=y&&
    contains(p,x+dx*.5,z+dz*.5)&&contains(p,x+dx*.01,z+dz*.01)&&contains(p,x+dx*.99,z+dz*.99))
}

/** A shared ridge has opposite winding. Multiple layers facing the same
 * way are elevations on one exterior and must keep a ground floor. */
function survey(seams:Seams,family:Parcel[]) {
  const pending=new Map<number,Facet>()
  for(const b of family){
    const a=b.points,h=b.roofY!
    edges(b,(from,to)=>{
      const x=a[2*from],z=a[2*from+1],ex=a[2*to],ez=a[2*to+1]
      // One survey is local to a 512 m tile. Pack each 10 cm grid point
      // as an exact integer, then compare both endpoints in the bucket.
      const u=Math.round(x*10)*65536+Math.round(z*10)
      const v=Math.round(ex*10)*65536+Math.round(ez*10)
      const forward=u<v,key=Math.min(u,v),end=Math.max(u,v)
      const top=Math.min(h[from],h[to]),next=pending.get(key)
      for(let old=next;old;old=old.next){
        if(old.end!==end)continue
        if(forward!==old.forward||buried(family,x,z,ex,ez,Math.min(top,old.top))){
          cover(seams,b,from,old.top)
          cover(seams,old.b,old.from,top)
        } else if(top>=old.top)cover(seams,b,from,old.top)
        else cover(seams,old.b,old.from,top)
      }
      pending.set(key,{b,from,end,top,forward,next})
    })
  }
}

type Wall={
  b:Parcel;from:number;x:number;z:number;u:number;v:number;width:number;level:number
  seen?:Wall
}

/** Lower foundations own the base, then wider faces to avoid cutting up a
 * long street front. On identical outlines retain each successive storey. */
function order(a:Wall,b:Wall) {
  if(a.level!==b.level)return a.level-b.level
  return b.width-a.width||a.b.height-b.b.height||a.b.id-b.b.id||a.from-b.from
}

function pitch(b:Parcel,cache:Map<Parcel,number>){
  if(b.roof==='flat')return 0
  let p=cache.get(b)
  if(p==null){p=plan(b).pitch;cache.set(b,p)}
  return p
}

function match(seams:Seams,a:Wall,b:Wall,tolerance:number,pitches:Map<Parcel,number>) {
  if(a.b===b.b||a.b.height<=b.b.base||b.b.height<=a.b.base)return
  const dot=a.u*b.u+a.v*b.v
  if(dot<.999){
    // A party wall is hidden below the lower roof. Require an exact
    // reversed edge and continuous foundations on both sides of it.
    if(dot<-.9999999&&a.level===-Infinity&&b.level===-Infinity&&
       Math.abs(a.width-b.width)<.00001&&
       Math.abs(a.x+a.u*a.width-b.x)<.00001&&Math.abs(a.z+a.v*a.width-b.z)<.00001&&
       !pitch(a.b,pitches)&&!pitch(b.b,pitches)){
      cover(seams,a.b,a.from,b.b.height)
      cover(seams,b.b,b.from,a.b.height)
    }
    return
  }
  // Project the occluder onto the wall being cut. The map rounds coordinates
  // to 1/16 m (1/4 m in skyline tiles), so a split edge can deviate slightly
  // from its longer counterpart even when they share a corner.
  if(order(a,b)<0){const swap=a;a=b;b=swap}
  const dx=b.x-a.x,dz=b.z-a.z
  const start=dx*a.u+dz*a.v
  let left=Math.max(0,start),right=Math.min(a.width,start+b.width*dot)
  if(right-left<Math.min(.5,a.width*.5))return
  const depth=dz*a.u-dx*a.v,slope=(b.v*a.u-b.u*a.v)/dot
  if(Math.abs(depth+slope*(left-start))>tolerance||
     Math.abs(depth+slope*(right-start))>tolerance)return
  // Keep real gaps between parallel recesses. Approximate alignment is
  // only meaningful for the multi-part map extrusions.
  if(!a.b.part&&!b.b.part&&Math.abs(depth)+Math.abs(slope)>.00001)return
  if(left<.02)left=0
  if(right>a.width-.02)right=a.width
  const top=b.b.height-pitch(b.b,pitches),gable=pitch(a.b,pitches)
  // A horizontal cut can retain the shape of a triangular gable. Avoid
  // splitting a pitched wall lengthwise, which would move its ridge.
  if(gable&&(left>0||right<a.width))return
  if(top<=a.b.base)return
  cover(seams,a.b,a.from,top,left/a.width,right/a.width)
}

export type WallGrid=Map<number,Wall[]>
function indexWalls(b:Parcel,grid:WallGrid,tolerance:number,seams?:Seams,pitches?:Map<Parcel,number>) {
  const p=b.points,h=b.roofY,level=b.base-(b.ground??0)<.12?-Infinity:b.base
  edges(b,(from,to)=>{
    if(h&&(seams?.get(b)?.has(from)||h[from]!==b.height||h[to]!==b.height))return
    const x=p[2*from],z=p[2*from+1],ex=p[2*to],ez=p[2*to+1]
    const dx=ex-x,dz=ez-z,width=Math.sqrt(dx*dx+dz*dz)
    if(width<.02)return
    const wall:Wall={b,from,x,z,u:dx/width,v:dz/width,width,level,seen:undefined}
    const x0=Math.floor((Math.min(x,ex)-tolerance)/32),x1=Math.floor((Math.max(x,ex)+tolerance)/32)
    const z0=Math.floor((Math.min(z,ez)-tolerance)/32),z1=Math.floor((Math.max(z,ez)+tolerance)/32)
    for(let i=x0;i<=x1;i++)for(let j=z0;j<=z1;j++){
      const key=i+j*65536
      let list=grid.get(key)
      if(!list&&h)continue
      if(!list)grid.set(key,list=[])
      if(seams)for(const other of list){
        if(other.seen===wall)continue
        other.seen=wall
        match(seams,wall,other,tolerance,pitches!)
      }
      if(!h)list.push(wall)
    }
  })
}

// Only mapped multi-part buildings span several independently streamed
// tiles. Keep a small lookup of these faces for the life of a detail tile.
const precision=.089
export function wings(parts:Parcel[]) {
  const grid:WallGrid=new Map()
  for(const b of parts)if(b.part&&!b.roofY&&!('style' in b)&&b.height>b.base+.04)
    indexWalls(b,grid,precision)
  return grid
}

export function sharedFacades(a:WallGrid,b:WallGrid):[Seams,Seams] {
  const left:Seams=new Map(),right:Seams=new Map(),pitches=new Map<Parcel,number>()
  for(const [key,list] of a){
    const adjacent=b.get(key)
    if(!adjacent)continue
    for(const p of list)for(const q of adjacent){
      if(p.u*q.u+p.v*q.v<.999)continue
      match(order(p,q)<0?right:left,p,q,precision,pitches)
    }
  }
  return [left,right]
}

/** Join coincident exteriors before tessellation. Mapped wings can belong
 * to unrelated IDs. Use a tile-local grid to compare only nearby walls. */
export function resolveSeams(parts:Parcel[],detail=true,joins?:Seams[]):Seams {
  const seams:Seams=new Map()
  for(const join of joins??[])for(const [b,edges] of join)for(const [from,cut] of edges){
    if(typeof cut==='number')cover(seams,b,from,cut)
    else cut.forEach(({at,lower},i)=>{
      if(lower!=null)cover(seams,b,from,lower,at,cut[i+1]?.at??1)
    })
  }
  if(parts.length<2)return seams
  const surveys=new Map<number,Parcel[]>(),grid:WallGrid=new Map(),pitches=new Map<Parcel,number>()
  for(const b of parts){
    if('style' in b||b.height<=b.base+.04)continue
    if(b.roofY){
      const family=surveys.get(b.id)
      if(family)family.push(b)
      else surveys.set(b.id,[b])
    }else indexWalls(b,grid,detail?precision:.32,seams,pitches)
  }
  for(const family of surveys.values()){
    if(family.length>1)survey(seams,family)
    // A surveyed wing can sit on a mapped plinth. Compare only its
    // uncut, level exterior walls against the existing extrusion grid.
    if(grid.size)for(const b of family)if(b.part)indexWalls(b,grid,detail?precision:.32,seams,pitches)
  }
  return seams
}
