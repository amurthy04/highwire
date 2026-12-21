import type {Building} from '../geo/types'
import {Batch} from './geometry'
import {hash,type BuildingPlan} from './style'
import {beam,STEEL,SILVER,STONE,BRONZE} from './metal'
import type {CachedParcel} from './detail'
import {DECK} from './rooftops/coating'
import {exhaust,Frame,maintenance,ring} from './rooftops/metalwork'

const TAU=2*Math.PI
export type Clearance={x:number;z:number;radius:number}

/** A roof support must fit entirely on its polygon, clear of courtyards. */
function roomOnRoof(b:Building, x:number,z:number, radius:number) {
  const p=b.points
  let inside=false,start=0
  for (let loop=0; loop<=(b.holes?.length??0);loop++) {
    const stop=b.holes?.[loop]??p.length/2
    for(let i=start,j=stop-1;i<stop;j=i++) {
      const x0=p[i*2],z0=p[i*2+1],dx=p[j*2]-x0,dz=p[j*2+1]-z0
      if ((z0>z)!==(z0+dz>z) && x<x0+(z-z0)*dx/dz) inside=!inside
      const s=Math.max(0,Math.min(1,((x-x0)*dx+(z-z0)*dz)/(dx*dx+dz*dz||1)))
      if ((x-x0-s*dx)**2+(z-z0-s*dz)**2<radius*radius) return false
    }
    start=stop
  }
  return inside
}

function tank(t:Batch,x:number,z:number,h:number,r:number,close:boolean,low:boolean) {
  const n=close&&!low?18:12
  const y=h+2.2, top=y+r*2.35
  const outline:number[]=[]
  for(let i=0;i<12;i++)outline.push(x+r*Math.cos(TAU*i/12),z+r*Math.sin(TAU*i/12))
  t.prism(outline,h+2.03,top+.29*r)
  const a=r*.66
  for(const i of [-1,1]) {
    if(low) {
      for(const j of [-1,1])beam(t,x+i*a,h,z+j*a,x+i*a,y,z+j*a,.114)
      continue
    }
    for(const j of [-1,1]) t.box(x+i*a,z+j*a,h,1,0,.165,.165,2.4,STEEL)
    t.box(x+i*a,z,y-.23,1,0,.23,r*1.82,.27,STEEL)
    t.box(x,z+i*a,y-.19,1,0,r*1.82,.19,.27,STEEL)
    beam(t,x+i*a,h+.12,z-a,x+i*a,y-.21,z+a,.067)
    beam(t,x+i*a,h+.12,z+a,x+i*a,y-.21,z-a,.067)
    beam(t,x-a,h+.12,z+i*a,x+a,y-.21,z+i*a,.067)
    beam(t,x+a,h+.12,z+i*a,x-a,y-.21,z+i*a,.067)
  }
  for(let i=0;i<n;i++) {
    const first=TAU*i/n,second=TAU*(i+1)/n,mid=(first+second)/2
    const ax=Math.cos(first),az=Math.sin(first),bx=Math.cos(second),bz=Math.sin(second)
    const nx=Math.cos(mid),nz=Math.sin(mid)
    const initial=t.size
    for (const [px,pz,py,u,v] of [[bx,bz,y,i+1,0],[ax,az,y,i,0],
        [ax,az,top,i,1],[bx,bz,top,i+1,1]]) {
      t.vertex(x+px*r,py,z+pz*r,nx,0,nz,u/n*3,v,50)
    }
    t.quad(initial)
    const edge=low?r:r+.18,lip=low?top:top+.05
    if(!low)t.wall(x+bx*edge,z+bz*edge,x+ax*edge,z+az*edge,top-.13,lip,lip,1,1,STEEL)
    const start=t.size
    t.vertex(x+bx*edge,lip,z+bz*edge,.5*nx,.866,.5*nz,0,0,47)
    t.vertex(x+ax*edge,lip,z+az*edge,.5*nx,.866,.5*nz,1,0,47)
    t.vertex(x,top+.05+r*.55,z,.5*nx,.866,.5*nz,.5,1,47)
    t.triangle(start,start+1,start+2)
  }
  if (close && !low) {
    for(const lift of [.04,.24,.48,.69,.86,.96])
      ring(t,x,z,y+(top-y)*lift,r+.023,.063,STEEL,n)
    for(const dx of [-.24,.24])
      t.box(x+dx,z+r+.17,h+.39,1,0,.052,.063,top-h-.18,SILVER)
    for(let k=h+.51;k<top;k+=.42) t.box(x,z+r+.17,k,1,0,.52,.049,.048,STEEL)
  }
}

/**
 * Match the UV parameterisation of the surveyed roof under a mechanical
 * unit. A narrow strip of contact occlusion ties its feet to the deck even
 * when its shadow caster has left the local shadow map.
 */
function contact(t:Batch,s:BuildingPlan,x:number,z:number,h:number,w:number,d:number,mapped:boolean) {
  const u=s.nx,v=s.nz, start=t.size
  for (const [a,b] of [[-1,1],[1,1],[1,-1],[-1,-1]]) {
    for (const r of [0,.42]) {
      const ax=a*(w*.5+r), az=b*(d*.5+r)
      const px=x+u*ax-v*az, pz=z+v*ax+u*az
      const du=(px-s.cx)*u+(pz-s.cz)*v,dv=(px-s.cx)*v-(pz-s.cz)*u
      t.vertex(px,h+.029,pz,0,1,0,.135*du,.135*dv,s.roof,r===0?.46:1.,mapped?DECK:0)
    }
  }
  for(let i=0;i<4;i++) {
    const a=start+2*i,b=start+2*((i+1)%4)
    t.triangle(a,a+1,b+1); t.triangle(a,b+1,b)
  }
}

interface Placement {x:number; z:number; a:number; b:number; w:number; d:number}

/**
 * A roof has one packing frame, aligned with its longest measured edge.
 * Check corners and edge centres against the complete ring set, including
 * nested OSM storeys. Leave the middle open as a landing area.
 */
class Deck {
  private used: Placement[]=[]
  private limits=[Infinity,Infinity,-Infinity,-Infinity]
  private over:CachedParcel[]
  private salt:number
  constructor(private b:Building,private s:BuildingPlan,related?:CachedParcel[],
      private clear?:Clearance) {
    const {cx:x,cz:z,nx:u,nz:v}=s
    const p=b.points
    for(let j=0;j<p.length;j+=2) {
      const a=(p[j]-x)*u+(p[j+1]-z)*v,c=(p[j+1]-z)*u-(p[j]-x)*v
      this.limits[0]=Math.min(this.limits[0],a);this.limits[1]=Math.min(this.limits[1],c)
      this.limits[2]=Math.max(this.limits[2],a);this.limits[3]=Math.max(this.limits[3],c)
    }
    this.over=(related??[]).filter(p=>p.b!==b && p.b.height>b.height+.1 && p.b.base<b.height+2.5)
    this.salt=b.id^Math.imul(Math.round(x*5+z*7),67967)
  }
  site(width:number,depth:number,tries=13):Placement|undefined {
    const {b,s,clear,used}=this
    const {cx,cz,nx:u,nz:v}=s
    const hw=width*.5,hd=depth*.5
    const minA=this.limits[0]+hw+.65,maxA=this.limits[2]-hw-.65
    const minB=this.limits[1]+hd+.65,maxB=this.limits[3]-hd-.65
    if(maxA<minA || maxB<minB) return
    const margin=s.area<160?0:Math.min(3.12,Math.sqrt(s.area)*.119)
    const perimeter=[[-hw,-hd],[hw,-hd],[hw,hd],[-hw,hd],[0,-hd],[hw,0],[0,hd],[-hw,0],[0,0]]
    attempt: for(let k=0;k<tries;k++) {
      const seed=++this.salt
      const a=minA+(maxA-minA)*hash(seed^831831)
      const c=minB+(maxB-minB)*hash(seed^90851)
      if(Math.abs(a)<hw+margin && Math.abs(c)<hd+margin && s.area>145)continue
      for(const p of used) if(Math.abs(p.a-a)<hw+p.w*.5+.43 && Math.abs(p.b-c)<hd+p.d*.5+.43)
        continue attempt
      const x=cx+u*a-v*c,z=cz+v*a+u*c
      if(clear && (x-clear.x)**2+(z-clear.z)**2<(clear.radius+.52+Math.hypot(hw,hd))**2)continue
      for(const [du,dv] of perimeter) {
        const px=x+u*du-v*dv,pz=z+v*du+u*dv
        if(!roomOnRoof(b,px,pz,.47)) continue attempt
        for(const other of this.over)
          if(roomOnRoof(other.b,px,pz,0)) continue attempt
      }
      const spot={x,z,a,b:c,w:width,d:depth}
      used.push(spot)
      return spot
    }
  }
}

function aerial(t:Batch,p:Placement,h:number,u:number,v:number,tall:number,close:boolean,low:boolean) {
  const {x,z}=p
  const mast=h+tall
  t.collider(x,z,h,h+.65,u,v,1.29,1.21)
  t.collider(x,z,h+.6,mast,u,v,.19,.19)
  if(low) t.box(x,z,h-.035,u,v,1.29,1.21,.685,STONE,STEEL)
  else {
    t.box(x,z,h-.035,u,v,1.32,1.23,.37,STONE)
    t.box(x,z,h+.31,u,v,.70,.70,.34,STEEL)
  }
  beam(t,x,h+.56,z,x,mast,z,.133,SILVER)
  beam(t,x,mast,z,x,mast+tall*.36,z,.061,STONE)
  if(low) {
    if(close) {
      beam(t,x-u*.62,mast-1.23,z-v*.62,x+u*.62,mast-1.23,z+v*.62,.069,STEEL)
      for(const a of [-.62,.62]) t.box(x+u*a,z+v*a,mast-2.58,u,v,.162,.37,1.91,SILVER)
    }
    return
  }
  for(const a of [-1,1]) {
    const arm=a*.62
    beam(t,x,h+.36,z,x+u*arm,h+1.57,z+v*arm,.071,STEEL)
    beam(t,x+u*arm,h+.32,z+v*arm,x,h+1.57,z,.069,SILVER)
    for(const d of close?[.96,2.29]:[1.23])
      beam(t,x,mast-d,z,x+u*arm,mast-d,z+v*arm,.069,STEEL)
    t.box(x+u*arm,z+v*arm,mast-2.58,u,v,.162,.37,1.91,SILVER)
    if(close) {
      const end=.55*a
      t.box(x-v*end,z+u*end,mast-3.06,u,v,.35,.13,1.47,STONE)
      beam(t,x,mast-2.2,z,x-v*end,mast-2.2,z+u*end,.069,STEEL)
    }
  }
  t.box(x,z,mast+tall*.36-.06,u,v,.205,.205,.24,96)
}

function chimney(t:Batch,p:Placement,h:number,u:number,v:number,r:number,close:boolean,low:boolean) {
  const k=h+1.45+r*1.72
  const {x,z,w,d}=p
  t.collider(x,z,h,k+.08,u,v,w-.13,d-.13)
  if(low && !close) {
    t.box(x,z,h-.047,u,v,w-.13,d-.13,k-h+.127,61,STONE)
    return
  }
  t.box(x,z,h-.047,u,v,w-.18,d-.18,k-h,61,43)
  t.box(x,z,k-.11,u,v,w,d,.185,STONE)
  if(!close || low)return
  for(const a of [-.47,0,.47]) {
    t.box(x+u*a,z+v*a,k+.07,u,v,.334,.34,.29+Math.abs(a)*.42,BRONZE,STEEL)
  }
}

function condenser(t:Batch,p:Placement,h:number,u:number,v:number,variation:number,close:boolean,low:boolean) {
  const {x,z,w,d}=p
  const length=w-.22,depth=d-.20
  const unit=.78+variation*.67,top=h+unit+.21
  const fans=Math.max(1,Math.round(length/1.63))
  const cap=top+.12
  t.collider(x,z,h,cap,u,v,length,depth)
  if(!close) {
    // Merge the base and fan covers at range. Keep the landing plane,
    // fan count, footprint and collision ID as the close model takes over.
    t.box(x,z,h-.046,u,v,length,depth,cap-h+.046,49,48,fans)
    return
  }
  t.box(x,z,h-.046,u,v,w,d,.254,STEEL)
  t.box(x,z,h+.18,u,v,length,depth,low?cap-h-.18:unit,49,48,fans)
  if(low)return
  t.box(x,z,h+.212,u,v,length+.05,depth+.06,.058,STONE)
  for(let i=0;i<fans;i++) {
    const spacing=length/fans
    const a=(i-(fans-1)*.5)*spacing
    const px=x+u*a,pz=z+v*a
    const rotor=i===0&&hash(Math.round(px*29+pz*13)^t.seed)<.17
    t.box(px,pz,top-.061,u,v,spacing*.977,depth*.974,.181,SILVER,rotor?STONE:48)
    if(rotor)exhaust(t,px,pz,top+.12,.438*Math.min(spacing,depth))
  }
  // A pair of steel refrigerant lines bend over the outside of the plinth.
  for(const a of [-.125,.125]) {
    const px=x+u*a,pz=z+v*a
    const dx=-v*d*.5,dz=u*d*.5
    beam(t,px+dx*.84,top-.27,pz+dz*.84,px+dx*1.16,top-.27,pz+dz*1.16,.084,BRONZE)
    beam(t,px+dx*1.16,h+.121,pz+dz*1.16,px+dx*1.16,top-.27,pz+dz*1.16,.084,BRONZE)
  }
}

function fanBank(t:Batch,p:Placement,h:number,u:number,v:number,close:boolean,low:boolean) {
  const {x,z,w,d}=p
  t.collider(x,z,h,h+2.08,u,v,w-.28,d-.24)
  if(low) {
    t.box(x,z,h-.035,u,v,w-.28,d-.24,2.115,54,48,3)
    return
  }
  t.box(x,z,h-.035,u,v,w,d,.18,STONE)
  t.box(x,z,h+.13,u,v,w-.36,d-.36,1.24,54,43,4)
  t.box(x,z,h+1.31,u,v,w-.13,d-.13,.139,SILVER,43,4)
  for(const i of [-1,0,1]) {
    const px=x+u*i*1.96,pz=z+v*i*1.96
    t.box(px,pz,h+1.42,u,v,1.83,2.5,close?.59:.66,49,48)
    if(close) {
      t.box(px,pz,h+1.98,u,v,1.76,1.76,.159,STONE,SILVER)
      exhaust(t,px,pz,h+2.139,.761)
      for(const a of [-1,1])
        t.box(px-v*a*1.234,pz+u*a*1.234,h+1.96,u,v,1.86,.105,.127,STEEL)
    }
  }
  if(!close)return
  for(const a of [-1,1]) {
    const ax=x-v*a*d*.48,az=z+u*a*d*.48
    beam(t,ax-2.95*u,h+.69,az-2.95*v,ax+2.95*u,h+.69,az+2.95*v,.145,SILVER)
    for(let m=-2.88;m<=2.9;m+=1.92)
      beam(t,ax+u*m,h+.18,az+v*m,ax+u*m,h+.72,az+v*m,.117,BRONZE)
  }
}

function mechanical(t:Batch,p:Placement,h:number,u:number,v:number,height:number,close:boolean,low:boolean) {
  const {x,z,w,d}=p
  t.collider(x,z,h,h+height+.194,u,v,w-.24,d-.22)
  if(low) t.box(x,z,h-.035,u,v,w-.24,d-.22,height+.229,54,41,4)
  else {
    t.box(x,z,h-.035,u,v,w-.53,d-.49,height,54,43,Math.round(w/2.2))
    t.box(x,z,h+.04,u,v,w,d,.42,STONE)
    t.box(x,z,h+height-.19,u,v,w-.23,d-.24,.29,STEEL)
    t.box(x,z,h+height+.034,u,v,w,d,.16,SILVER,41,4)
  }
  const y=h+height+.19
  t.collider(x+u*(w*.5-1.51),z+v*(w*.5-1.51),y,y+1.32,u,v,2.87,2.18)
  t.box(x+u*(w*.5-1.51),z+v*(w*.5-1.51),y,u,v,2.87,2.18,1.32,49,48,2)
  for(const a of [-1,1]) {
    const px=x-u*w*.247-v*a*.61,pz=z-v*w*.247+u*a*.61
    t.collider(px,pz,y,y+1.34,u,v,.88,.87)
    if(close && !low) {
      t.box(px,pz,y-.03,u,v,1.09,1.03,.81,STONE,STEEL)
      t.box(px,pz,y+.76,u,v,.69,.69,.58,SILVER,STEEL)
      t.box(px,pz,y+1.29,u,v,.84,.84,.083,STEEL)
    } else t.box(px,pz,y-.03,u,v,.88,.87,1.37,STONE,STEEL)
  }
  if(low && !close)return
  const returns=close&&!low
  // Preserve the light-coloured side panels and louvres at range. Only
  // their outer faces are needed until the folds and returns are visible.
  const screen=new Frame(t,x,h,z,u,v)
  if(returns)screen.block(0,.15-d*.5,.15,1.57,.29,2.46,51,STONE)
  else t.wall(...screen.at(.785,.005-d*.5),...screen.at(-.785,.005-d*.5),h+.15,h+2.61,h+2.61,1,1,51)
  const left=screen.at(.39-w*.5,d*.5-.0315),right=screen.at(w*.5-.39,d*.5-.0315)
  for(let y=.56;y<height-.27;y+=.205) {
    if(returns)screen.block(0,d*.5-.15,y,w-.78,.237,.057,SILVER,STEEL,1,true)
    else t.wall(...left,...right,h+y,h+y+.057,h+y+.057,1,1,SILVER)
  }
  if(low)return
  for(const a of [-1,1]) {
    const edge=(w*.5-.25)*a,half=(d*.5-.1)*a
    if(close)screen.block((w*.5-.38)*a,0,.28,.26,d-.2,height-.39,SILVER)
    else t.wall(...screen.at(edge,half),...screen.at(edge,-half),
      h+.28,h+height-.11,h+height-.11,1,1,SILVER)
  }
}

function duct(t:Batch,p:Placement,h:number,u:number,v:number,close:boolean) {
  const {x,z,w,d}=p
  const panel=Math.round(w/1.12)
  t.collider(x,z,h,h+.55,u,v,w-.21,d-.13)
  t.box(x,z,h+.072,u,v,w-.21,d-.13,.47,SILVER)
  if(!close)return
  for(let i=0;i<=panel;i++) {
    const a=(i/panel-.5)*(w-.18)
    t.box(x+u*a,z+v*a,h-.018,u,v,.126,d,.648,STONE)
  }
}

export function roofGear(t:Batch,b:Building,s:BuildingPlan,close:boolean,low:boolean,
  related?:CachedParcel[],clear?:Clearance) {
  const id=b.id,r=hash(id^8839)
  const x=s.cx,z=s.cz,h=b.height
  const u=s.nx,v=s.nz
  if (s.pitch>0) {
    if(clear && (x-clear.x)**2+(z-clear.z)**2<(clear.radius+3.2)**2) return
    if(s.area>55 && r<.57 && roomOnRoof(b,x+u*2.04,z+v*2.04,1.0)) {
      t.collider(x+u*2.04,z+v*2.04,s.eave,h+1.2,u,v,.84,.65)
      t.box(x+u*2.04,z+v*2.04,s.eave-.06,u,v,.84,.65,s.pitch+1.1,61)
      t.box(x+u*2.04,z+v*2.04,h+1.04,u,v,.94,.72,.16,STONE)
    }
    return
  }
  if(s.area<67 || b.kind==='garage' || b.material==='wood' || r<.034 || s.h<4.4)return
  const broad=s.area>370, tall=s.h>72
  const deck=new Deck(b,s,related,clear)
  const top=!related?.some(other=>other.b.height>h+3.2 && other.s.area>s.area*.061)
  const seed=id^Math.imul(h*5|0,8039)
  const spot=(w:number,d:number,tries=15)=>{
    const p=deck.site(w,d,tries)
    if (p && close && !low) contact(t,s,p.x,p.z,h,w,d,(b.year??0)<=2024)
    return p
  }
  // A measured penthouse may be only two storeys high while its roof sits
  // 150 m above the street. Put a single mast on the broadest high plane.
  const shaft=!!b.roofY && b.base-s.ground>60 && s.h<15 && s.area>100 &&
    !related?.some(p=>p.b!==b && (p.b.height>h+.08 ||
      Math.abs(p.b.height-h)<.08 && p.s.area>s.area))
  // Every spot() advances the deck seed and reserves space. Use the same
  // sequence at all distances and qualities. Only the meshes may simplify.
  if(top && (tall || shaft)) {
    const p=spot(1.65,1.35)
    if(p) aerial(t,p,h,u,v,3.25+hash(seed^97)*6.51,close,low)
  }
  if(s.h>17 && s.h<104 && s.style<16 && r<.34 && s.area>158) {
    const size=1.56+.58*hash(seed^91)
    const p=spot(2*size+.51,2*size+.51,24)
    if(p)tank(t,p.x,p.z,h,size,close,low)
  }
  if(top && broad && (tall || !b.roofY && r<.63)) {
    const p=spot(6.48+2.43*hash(seed^851),4.57,19)
    if(p)mechanical(t,p,h,u,v,2.4+1.31*hash(seed^2585),close,low)
  }
  if(top&&s.h>93&&s.area>570&&s.style>=16&&s.style<24&&hash(seed^5891)<.34) {
    const p=spot(10.92,3.04,22)
    if(p)maintenance(new Frame(t,p.x-u*3.32,h,p.z-v*3.32,u,v),8.03,close&&!low)
  }
  if(s.style<16 && s.area>98 && hash(seed^341)>.38) {
    const p=spot(1.68,1.09)
    if(p)chimney(t,p,h,u,v,hash(seed^8722),close,low)
  }
  if(s.area>510) {
    const p=spot(6.44,3.26,21)
    if(p)fanBank(t,p,h,u,v,close,low)
  }
  const count=Math.min(8,Math.ceil(s.area/245))
  for(let i=0;i<count;i++) {
    const varA=hash(seed^Math.imul(i+1,15917)), varB=hash(seed^Math.imul(i+1,24277))
    if(i>0 && varA<.28) {
      const p=spot(3.2+varB*3.7,.79)
      if(p)duct(t,p,h,u,v,close&&!low)
    } else if(varA>.83) {
      const p=spot(3.66,1.86)
      if(!p)continue
      t.collider(p.x,p.z,h,h+.52,u,v,3.66,1.86)
      if(low && !close) {
        t.box(p.x,p.z,h-.06,u,v,3.66,1.86,.58,STONE,52,3)
        continue
      }
      t.box(p.x,p.z,h-.06,u,v,3.66,1.86,.34,STEEL)
      t.box(p.x,p.z,h+.26,u,v,3.58,1.81,.26,STONE,52,3)
    } else {
      const fans=broad && varA<.61?(varA<.18?3:2):1
      const p=spot(1.64*fans+.24,1.81)
      if(p)condenser(t,p,h,u,v,varB,close,low)
    }
  }
}
