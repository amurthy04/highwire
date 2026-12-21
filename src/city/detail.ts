import type { Quality } from '../environment'
import type { Building } from '../geo/types'
import { Batch, cutFloors, edges } from './geometry'
import {facades,type ParcelSeams} from './seams'
import { pack, type PackedBatch } from './kernel'
import { hash, houseEntries, type BuildingPlan } from './style'
import { beam, STEEL, PALE, STONE, SILVER, BRONZE } from './metal'
import { frontage,type Facade } from './signage'
import { roofGear, type Clearance } from './plant'
import {hipRun,ridgeOffset} from './pitched'

export type CachedParcel = { b:Building; s:BuildingPlan; seams?:ParcelSeams; coping?:boolean }
export type DressJob = {kind:'dress'; x:number; z:number; quality:Quality; clear?:Clearance}
export type Dressing = {kind:'dress'; batches:PackedBatch[]}

/** Three visible faces of a pilaster or fenestration fin. */
function fin(t:Batch,f:Facade,offset:number,width:number,depth:number,style:number,base:number,h:number) {
  const {x,z,u,v}=f
  const ax=x+u*(offset-width*.5),az=z+v*(offset-width*.5)
  const bx=ax+u*width,bz=az+v*width
  const dx=-v*depth,dz=u*depth
  t.relief.push(x+u*offset,z+v*offset,u,v,width*.5,base,h,depth)
  const tiles=Math.max(1,Math.round((h-base)/3.3))
  t.wall(ax,az,ax+dx,az+dz,base,h,h,1,tiles,style)
  t.wall(ax+dx,az+dz,bx+dx,bz+dz,base,h,h,1,tiles,style)
  t.wall(bx+dx,bz+dz,bx,bz,base,h,h,1,tiles,style)
  t.top((ax+bx+dx)*.5,(az+bz+dz)*.5,h,u,v,width,depth,style)
}

function band(t:Batch,f:Facade,y:number,h:number,projection:number,mat:number,full=false) {
  const {x,z,u,v,w}=f
  const dx=-v*projection,dz=u*projection,extend=projection*.55
  const ax=x+dx-u*extend, az=z+dz-v*extend
  const bx=x+dx+u*(w+extend),bz=z+dz+v*(w+extend)
  t.relief.push(x+u*w*.5,z+v*w*.5,u,v,w*.5+extend,y,y+h,projection)
  const n=Math.max(1,Math.round(w/4))
  t.wall(ax,az,bx,bz,y,y+h,y+h,n,1,mat)
  const inner=full?.23:.03
  t.top((ax+bx)*.5+v*(projection+inner)*.5,(az+bz)*.5-u*(projection+inner)*.5,
    y+h,u,v,w+extend*2,projection+inner,mat,n)
  if (full) t.wall(bx+v*(projection+inner),bz-u*(projection+inner),
    ax+v*(projection+inner),az-u*(projection+inner),y,y+h,y+h,n,1,mat,y,.86)
}

/** Air intake screen on the exposed faces of the mechanical penthouse.
 * Posts and returns sit inside its measured roof, clear of the lower deck. */
function intake(t:Batch,f:Facade,mat:number,close:boolean) {
  const {x,z,u,v,w,top}=f
  const y=top-2.46
  const count=Math.max(1,Math.round(w/2.06))
  t.wall(x-v*.056,z+u*.056,x+u*w-v*.056,z+v*w+u*.056,
    y,top-.38,top-.38,count,1,54,y,.79)
  band(t,f,y-.07,.135,.157,mat)
  if (!close)return
  for(let i=1;i<count;i++)fin(t,f,i*w/count,.084,.108,mat,y,top-.33)
  // Short guards on the service side of the roof access. Keep the rail
  // away from corners where a tapered survey plane may be very narrow.
  if (w<9)return
  const span=Math.min(w-1.4,11.8),posts=Math.ceil(span/1.89)
  const a=(w-span)*.5,ax=x+u*a+v*.19,az=z+v*a-u*.19
  for(const h of [.59,1.074])beam(t,ax,top+h,az,ax+u*span,top+h,az+v*span,.043,STEEL)
  for (let j=0;j<=posts;j++) {
    const s=span*j/posts
    beam(t,ax+s*u,top,az+s*v,ax+s*u,top+1.09,az+s*v,.061,STEEL)
  }
}

/** Mitred limestone or metal coping on the narrow steps of a surveyed crown. */
function coping(t:Batch,f:Facade,cache:CachedParcel,from:number,to:number,mat:number,modern:boolean) {
  const {x,z,u,v,w,top}=f
  const {b,seams}=cache,p=b.points,n=b.holes?.[0]??p.length/2
  const right=b.roofY?.[to]??top
  const depth=modern?.115:.18
  // Project both ends to the intersection of the offset wall planes. Long
  // mitres on stray survey slivers are limited to the shorter edge.
  function joint(i:number,j:number,sign:number) {
    const k=(2*i-j+n)%n
    const a=sign*(p[i*2]-p[k*2]),c=sign*(p[i*2+1]-p[k*2+1])
    const len=Math.hypot(a,c)
    const limit=Math.min(1.65,.42*Math.min(len,w)/depth)
    const offset=(v*a-u*c)/Math.max(.001,len+u*a+v*c)
    const other=seams?.get(sign>0?k:i)
    const stop=len<.25 || typeof other==='number' && other>top-4.5 ||
      Math.abs(top-(b.roofY?.[k]??top))>.16
    const kx=stop?0:Math.max(-limit,Math.min(limit,offset))
    return {nx:u*kx-v,nz:v*kx+u,stop}
  }
  const a=joint(from,to,1),c=joint(to,from,-1)
  const ex=x+u*w,ez=z+v*w
  t.relief.push(x+u*w*.5,z+v*w*.5,u,v,w*.5,top-.43,top+.02,depth)
  // Follow the soffit, recessed course, bevelled coping and top in order.
  // The underside stays closed for a player swinging up the wall.
  function course(d0:number,h0:number,d1:number,h1:number,ao:number) {
    const dy=h1-h0,dd=d1-d0,m=1/Math.hypot(dy,dd)
    const nx=-v*dy*m,ny=-dd*m,nz=u*dy*m,i=t.size
    t.vertex(x+a.nx*d0,top+h0,z+a.nz*d0,nx,ny,nz,0,0,mat,ao)
    t.vertex(ex+c.nx*d0,right+h0,ez+c.nz*d0,nx,ny,nz,w*.5,0,mat,ao)
    t.vertex(ex+c.nx*d1,right+h1,ez+c.nz*d1,nx,ny,nz,w*.5,.25,mat,ao)
    t.vertex(x+a.nx*d1,top+h1,z+a.nz*d1,nx,ny,nz,0,.25,mat,ao)
    t.quad(i)
  }
  course(0,-.43,depth*.54,-.36,.58)
  course(depth*.54,-.36,depth*.54,-.24,.73)
  course(depth*.54,-.24,depth,-.20,.58)
  course(depth,-.20,depth,-.025,.98)
  course(depth,-.025,depth*.78,.02,1)
  course(depth*.78,.02,0,0,1)
  if(a.stop)t.wall(x,z,x-v*depth,z+u*depth,top-.2,top-.025,top-.025,1,1,mat)
  if(c.stop)t.wall(ex-v*depth,ez+u*depth,ex,ez,right-.2,right-.025,right-.025,1,1,mat)
}

/** Modelled cast-iron stairs and guard rails. */
function escape(t:Batch,f:Facade,s:BuildingPlan,close:boolean) {
  const {x,z,u,v,w,y,top}=f
  const width=Math.min(4.15,w*.61)
  const x0=x+u*w*.49,z0=z+v*w*.49
  const spacing=(top-y)/Math.max(1,s.floors)
  const point=(a:number,b:number,c:number):[number,number,number]=>[x0+a*u-v*c,b,z0+a*v+u*c]
  const half=width*.5
  let sign=1
  for(let i=0;i<Math.min(8,s.floors);i++) {
    const floor=y+i*spacing+.35
    t.box(x0-v*.61,z0+u*.61,floor,u,v,width,1.20,.123,STEEL,STEEL,1,1,true)
    for(const d of [-1,1]) {
      beam(t,...point(d*half,floor,0),...point(d*half,floor+1.02,0),.051)
      beam(t,...point(d*half,floor+1.02,0),...point(d*half,floor+1.02,1.2),.05)
      beam(t,...point(d*half,floor-.73,0),...point(d*half,floor,1.15),.079)
    }
    for(const h of [.54,1.03]) beam(t,...point(-half,floor+h,1.2),...point(half,floor+h,1.2),.044)
    const bars=close?14:5
    for(let j=0;j<=bars;j++) {
      const a=width*j/bars-half
      beam(t,...point(a,floor,1.2),...point(a,floor+1.03,1.2),.043)
    }
    if(i>0) {
      for(const f of [.28,.94])
        beam(t,...point(-half*sign*.78,floor-spacing,f),...point(half*sign*.78,floor,f),.118)
      const count=close?12:7
      for(let k=1;k<count;k++) {
        const h=k/count,dx=(h*2-1)*half*.78*sign
        beam(t,...point(dx,floor-spacing*(1-h),.24),...point(dx,floor-spacing*(1-h),.98),.096)
      }
    }
    sign=-sign
  }
}

/** Low-rise entries follow the actual door, offset right of the window on
 * atlas rows 38 and 39. Solid steps extend down into the sloping foundation. */
function porch(t:Batch,b:Building,s:BuildingPlan,f:Facade,door:number,close:boolean,low:boolean) {
  const {x,z,u,v,w}=f, y=b.base
  const width=Math.min(2.85,w*.59,2*(w-door)-.18)
  const high=Math.min(3.22,s.floor0*.894)
  if(width<1.62 || high<2.04)return
  const px=x+door*u,pz=z+door*v
  const depth=1.21+.46*hash(b.id^3909)
  const solid=(a:number,d:number,base:number,width:number,len:number,h:number,mat:number)=>
    t.box(px+u*a-v*d,pz+v*a+u*d,base,u,v,width,len,h,mat)
  const apron=Math.min(y-.38,s.foundation)
  const steps=Math.min(11,Math.max(2,Math.ceil((y-(b.minGround??y)+.14)/.165)))
  const trim=s.style===24?62:s.seed%3===2?STONE:PALE
  t.collider(px-v*depth*.5,pz+u*depth*.5,y+high,y+high+.24,u,v,width,depth)
  if(low) {
    t.box(px-v*depth*.5,pz+u*depth*.5,y+high,u,v,width,depth,.24,trim,s.roof,1,1,true)
    if(close)for(const dir of [-1,1])solid((width*.5-.18)*dir,depth-.13,apron,.158,.158,y+high-apron,trim)
    return
  }
  solid(0,depth*.5,y+high,width,depth+.09,.16,trim)
  t.box(px-v*depth*.5,pz+u*depth*.5,y+high+.16,u,v,width+.12,depth+.19,.08,STEEL,s.roof)
  solid(0,depth*.5,apron,width-.05,depth,y+.09-apron,STONE)
  for(let k=1;k<=steps;k++) {
    const h=y+.09-.165*k-apron
    if(h>.02)solid(0,depth+(k-.5)*.28,apron,width*.75,.284,h,STONE)
  }
  for(const dir of [-1,1]) {
    const a=(width*.5-.18)*dir
    solid(a,depth-.13,y+.09,.158,.158,high-.09,trim)
    if(!close)continue
    // Pair of handrails along high stoops. Rail ends land on the last
    // tread, with no posts extending through the edge of the path.
    if(steps>=4) {
      const off=width*.338*dir,end=depth+steps*.28-.16
      const x=px+off*u,z=pz+off*v
      beam(t,x-v*(depth-.11),y+.93,z+u*(depth-.11),x-v*end,y+.93-.165*steps,z+u*end,.046)
      solid(off,end,y+.09-.165*steps,.06,.06,.86,STEEL)
      solid(off,depth-.11,y+.09,.06,.06,.86,STEEL)
    }
    solid(a,depth-.13,y+.07,.255,.255,.43,STONE)
    solid(a,depth-.13,y+high-.14,.235,.235,.14,trim)
    solid(a,depth*.49,y+.89,.081,depth,.077,trim)
    for(let k=1;k<6;k++)solid(a,(depth-.12)*k/6,y+.08,.049,.049,.83,trim)
  }
  if(close) {
    solid(-width*.43,.08,y+1.56,.16,.18,.31,STEEL)
    solid(-width*.43,.179,y+1.61,.112,.035,.215,97)
  }
}

function pitchedHouse(s:BuildingPlan) {
  return s.suburban && s.pitch>0 && !s.retail && s.floor0>0 &&
    (s.style===24 || s.style===25 || s.style>=8 && s.style<16)
}

/** Shop signs and porch roofs are solid web targets. Emit them separately
 * from the optional wall trim so the trim budget cannot remove a target. */
function entrances(t:Batch,cache:CachedParcel,close:boolean,low:boolean) {
  const {b,s,seams}=cache
  t.ground=s.ground; t.seed=s.seed; t.tint=s.tint
  const y=b.base+s.floor0
  if(s.pitch>0) {
    if(!pitchedHouse(s))return
    const doors=houseEntries(b,s,s.style),p=b.points
    t.tint=0xfff9ec
    edges(b,(from,to,inner)=>{
      const door=doors.get(from)
      if(inner || door==null)return
      const x=p[2*from],z=p[2*from+1],dx=p[2*to]-x,dz=p[2*to+1]-z
      const w=Math.hypot(dx,dz)
      if(w>=1.2)porch(t,b,s,{x,z,u:dx/w,v:dz/w,w,y,top:s.eave},door,close,low)
    })
    return
  }
  if(s.area<55)return
  facades(b,seams,(from,to,inner,x,z,ex,ez,left)=>{
    if(inner || left!=null)return
    const top=b.roofY?.[from]??b.height
    if(top-y<3.5 || Math.abs(top-(b.roofY?.[to]??top))>.16)return
    const dx=ex-x,dz=ez-z,w=Math.sqrt(dx*dx+dz*dz)
    if(w<=5)return
    const f={x,z,u:dx/w,v:dz/w,w,y,top}
    frontage(t,f,b,s,from,close,low)
    if(b.kind==='apartments' && !s.retail && s.h<18 && s.style>=8 && s.style<16 &&
       w>7 && b.base<s.ground+.1 && !b.roofY)
      porch(t,b,s,f,w*.5+.275*(w<8.65?w:5.3),close,low)
  })
}

/** Match rakes to the same ridge clipping used by the roof triangulator.
 * The fascia, sills, dormer vents and returns share the district batch. */
function house(t:Batch,b:Building,s:BuildingPlan,close:boolean,low:boolean) {
  const p=b.points,paint=s.style===24?62:PALE
  const entries=houseEntries(b,s,s.style)
  const hipped=hipRun(b,s)!==undefined
  t.tint=0xfff9ec
  edges(b,(from,to,inner)=>{
    if(inner)return
    const x=p[from*2],z=p[from*2+1],ex=p[to*2],ez=p[to*2+1]
    const w=Math.hypot(ex-x,ez-z)
    if(w<.32)return
    const u=(ex-x)/w,v=(ez-z)/w,top=s.eave
    const f={x,z,u,v,w,y:b.base+s.floor0,top}
    const a=ridgeOffset(s,x,z),bx=ridgeOffset(s,ex,ez)
    const gable=!hipped&&a*bx<=0&&a!==bx
    band(t,f,top-.14,.156,gable?.095:.235,paint)
    if(gable) {
      const q=w*a/(a-bx)
      const mx=x+u*q-v*.086,mz=z+v*q+u*.086
      beam(t,x-v*.09,top,z+u*.09,mx,b.height+.023,mz,.127,paint)
      beam(t,mx,b.height+.023,mz,ex-v*.09,top,ez+u*.09,.127,paint)
      if(q>1.7 && q<w-1.7 && s.pitch>.94 && !low) {
        const y=top+.15,h=Math.min(.59,s.pitch*.39)
        t.box(mx,mz,y,u,v,.88,.077,h+.15,paint)
        t.wall(mx-u*.359-v*.049,mz-v*.359+u*.049,mx+u*.359-v*.049,mz+v*.359+u*.049,
          y+.075,y+h+.075,y+h+.075,1,1,54)
      }
    }
    if(low || w<1.2)return
    if(close || w>5) {
      fin(t,f,.084,.17,.081,paint,b.base,top-.13)
      if(!gable && w>4.1)fin(t,f,w-.21,.104,.128,SILVER,b.base-.05,top-.115)
    }
    const door=entries.get(from)
    if(!close || w<2.2 || (s.style!==24 && s.style!==25))return
    const n=Math.max(1,Math.round(w/s.bay))
    const slab=(top-f.y)/Math.max(1,s.floors)
    for(let row=door!=null?1:0;row<=s.floors;row++) {
      const y=row?f.y+(row-1)*slab:b.base
      for(let i=0;i<n;i++) {
        const offset=w*(i+.5)/n
        t.box(x+offset*u-v*.083,z+offset*v+u*.083,y+(row?slab:s.floor0)*.18,u,v,w/n*.509,.209,.095,paint)
      }
    }
  })
}

function decorate(t:Batch,cache:CachedParcel,distance:number,quality:Quality) {
  const {b,s,seams}=cache
  const low=quality==='low',high=quality==='high'
  const close=distance<(high?137:103),middle=distance<(high?247:169)
  const modern=s.style>=16 && s.style<24
  const deco=s.style<=3, classic=s.style<=7
  const glassTrim=[STEEL,SILVER,STEEL,SILVER,STEEL,STONE,BRONZE,SILVER]
  const trim=modern?glassTrim[s.style-16]:classic?PALE:s.style===24?SILVER:STONE
  t.ground=s.ground; t.seed=s.seed; t.tint=s.tint
  let placed=false
  const base=b.base+s.floor0
  const cadence=hash((b.parentId??b.id)^17691)
  if (middle && pitchedHouse(s))house(t,b,s,close,low)
  if (s.pitch===0) facades(b,seams,(from,to,inner,x,z,ex,ez,left)=>{
    if (inner && !close) return
    const dx=ex-x,dz=ez-z
    const w=Math.sqrt(dx*dx+dz*dz)
    const top=b.roofY?.[from]??b.height
    if (w<(cache.coping?.25:2.4) || Math.abs(top-(b.roofY?.[to]??top))>.16) return
    if (left!=null && left>top-.62) return
    const y=left!=null ? Math.max(b.base,left) : base
    if (top-y<.68) return
    const floors=left!=null?cutFloors(s,base,y,top):s.floors
    const slab=(top-y)/Math.max(1,floors)
    const u=dx/w,v=dz/w
    const f={x,z,u,v,w,y,top}
    if (cache.coping) {
      if (!inner && top-y>=4.5) coping(t,f,cache,from,to,trim,modern)
      return
    }
    const corporate=modern||deco
    // On a climb the hands follow the structural face. Keep the broad
    // ledge over the deck with just the drip edge proud of the wall.
    band(t,f,top-.39,.56,modern?.026:.037,trim,true)
    if (low || s.area<55) return
    if (close || classic&&middle) {
      band(t,f,top-.01,.22,modern?.048:.072,modern?SILVER:trim,true)
      band(t,f,top-.74,.14,modern?.034:.057,modern?STEEL:trim)
    }
    if (!middle || top-y<3.5 || inner) return
    if (modern && b.roofY && b.base-s.ground>60 && s.h<15 && w>2.75)
      intake(t,f,trim,close)
    if (w>5 && left==null && s.floor0>0) band(t,f,y-.16,.27,.24,trim)
    if (corporate && w>=4 && top-y>=8) {
      const count=Math.max(1,Math.round(w/s.bay))
      const step=modern ? (cadence<.38?1:cadence<.79?2:3) : 1
      const thickness=deco ? Math.min(.66,w/count*.255) : cadence<.5?.102:.168
      const projection=deco?.27:cadence<.5?.201:.25
      const lateral=close?step:Math.max(step,2)
      for(let j=lateral;j<count;j+=lateral)
        fin(t,f,w*j/count,thickness,projection,trim,y,top-.31)
      for(const j of [.08,w-.08]) fin(t,f,j,.189,projection+.04,trim,y,top-.29)
      const period=modern?(cadence<.48?1:3):cadence<.48?6:10
      // Raised slab edges and occasional louvered mechanical storeys.
      for(let k=period;k<floors;k+=period) {
        const a=y+slab*k
        if (a<y+.31 || a>top-.74)continue
        if (modern && k%13===0 && top-y>64) band(t,f,a-.34,1.03,.23,54)
        else if(close || k%2===0) band(t,f,a-.135,modern?.123:.205,projection+.049,trim)
      }
    } else if(classic && w>8) {
      const count=Math.max(1,Math.round(w/s.bay))
      for(let j=2;j<count;j+=2) fin(t,f,w*j/count,.28,.17,trim,y,top-.48)
      for(let j=4;j<floors;j+=5) if(y+j*slab<top-.75)
        band(t,f,y+j*slab,.19,.234,trim)
    } else if(s.style>=8 && s.style<16 && w>7 && w<28 && top-y>8 && top-y<34 &&
      (close || high && distance<156) && cadence<.34 && !placed && left==null) {
      placed=true
      escape(t,f,s,distance<52)
    }
  })
}

export function dress(job:DressJob, tiles:Iterable<CachedParcel[]>):Dressing {
  const {x,z,quality}=job
  const high=quality==='high',low=quality==='low'
  const radius=high?425:low?222:309
  const maxTris=high?207000:low?18000:97000
  // The camera can cross a block between worker refreshes. Keep solid
  // equipment beyond the 156 m pull range plus travel and worker latency,
  // including the near side of a large roof whose centre is further away.
  const solidReach=268
  const reach=high?403:low?solidReach:282
  const families=new Map<number,CachedParcel[]>()
  const sorted:Array<{entry:CachedParcel;distance:number;edge:number}>=[]
  for(const list of tiles) for(const entry of list) {
    const {b,s}=entry
    if (s.h<3.2) continue
    const d2=(s.cx-x)**2+(s.cz-z)**2
    if (entry.coping) {
      if (high && d2<137*137) {
        const distance=Math.sqrt(d2)
        sorted.push({entry,distance,edge:distance})
      }
      continue
    }
    if (s.area<34) continue
    // Taller patches remain exclusions even when their centres fall
    // outside the streaming circle. Otherwise the packing could change.
    const key=b.parentId??b.id
    const family=families.get(key)
    if(family) family.push(entry)
    else families.set(key,[entry])
    const margin=Math.min(56,s.extent*.5)
    if(d2>Math.max(radius,reach+margin)**2) continue
    const distance=Math.sqrt(d2)
    sorted.push({entry,distance,edge:Math.max(0,distance-margin)})
  }
  sorted.sort((a,b)=>a.edge-b.edge||a.distance-b.distance)
  const groups=new Map<number,{x:number;z:number;t:Batch}>()
  function batch(s:BuildingPlan){
    const size=low?320:196
    const x=Math.floor(s.cx/size),z=Math.floor(s.cz/size),key=x+z*65536
    let region=groups.get(key)
    if(!region) {
      region={x,z,t:new Batch()}
      groups.set(key,region)
    }
    return region.t
  }
  let tris=0
  // Keep every solid fixture in the same material batch as its mesh.
  // The triangle budget only cuts distant scenery and decorative trim.
  for(const {entry,distance,edge} of sorted) {
    if(edge>=reach || edge>=solidReach && tris>=maxTris)break
    const {b,s}=entry
    if(entry.coping||b.roofY?.some(y=>Math.abs(y-b.height)>.19))continue
    const t=batch(s),initial=t.triangles
    t.tint=0xffffff
    t.ground=s.ground
    t.seed=s.seed
    t.collidable=edge<solidReach
    const close=low?edge<62:distance<(high?137:103)
    roofGear(t,b,s,close,low,families.get(b.parentId??b.id),job.clear)
    tris+=t.triangles-initial
  }
  const entryReach=218,visible=high?247:entryReach
  for(const {entry,distance,edge} of sorted) {
    if(edge>=visible)break
    if(distance>=visible || entry.coping || !entry.s.floor0)continue
    if(distance>=entryReach && tris>=maxTris)continue
    const t=batch(entry.s),initial=t.triangles
    t.collidable=distance<entryReach
    entrances(t,entry,distance<(high?137:low?72:103),low)
    tris+=t.triangles-initial
  }
  // A very dense block can fill the entire low budget with equipment.
  // Still keep a few nearby parapets, including their hand contact relief.
  const trimLimit=low?Math.max(maxTris,tris+384):maxTris
  for(const {entry,distance,edge} of sorted) {
    if(edge>=radius || tris>=trimLimit)break
    if(distance>radius)continue
    if(low && distance>153 && (entry.s.area<145 || entry.b.height-entry.s.ground<32))continue
    const t=batch(entry.s),initial=t.triangles
    decorate(t,entry,distance,quality)
    tris+=t.triangles-initial
  }
  const batches=[]
  for(const {x,z,t} of groups.values())
    if(t.size) batches.push(pack(t,x,z))
  return {kind:'dress',batches}
}
