import * as THREE from 'three'
import {Earcut} from 'three/src/extras/Earcut.js'
import type {Building,GeoPolygon} from '../geo/types'
import type {MotionBuilding} from '../motion/types'
import {hash, houseEntries, plan, type ArchitecturePart, type BuildingPlan, type Parcel} from './style'
import type {PanelRuns} from './profiles'
import {facades,type ParcelSeams} from './seams'
import {DECK} from './rooftops/coating'
import {hipRun,pitchSurface,ridgeOffset,type PitchSurface} from './pitched'

export {edges,resolveSeams,type Seams} from './seams'
export type DisplaySurface=Building & {style:number; displaySeed:number}

/**
 * Packed, indexed tile builder. One draw call covers all architecture within
 * a batch regardless of height, material, doors, roof type, or hardware.
 */
export class Batch {
  private readonly positions: number[] = []
  private readonly normals: number[] = []
  private readonly uv: number[] = []
  private readonly colours: number[] = []
  private readonly panels: number[] = []
  private readonly extents: number[] = []
  private readonly indices: number[] = []

  readonly forms:MotionBuilding[]=[]
  readonly relief:number[]=[]
  readonly displays:DisplaySurface[]=[]
  runs?:PanelRuns
  collidable=true

  /** Stable, negative IDs leave the survey and authored landmarks untouched. */
  prism(points:number[],base:number,height:number) {
    if(!this.collidable || height<=base)return
    const seed=Math.imul(Math.round(points[0]*64),1579631)^
      Math.imul(Math.round(points[1]*64),494197)^Math.imul(Math.round(base*32),2731)
    const id=-1_000_000-(seed>>>0)*65536-Math.round(height*32)
    const form={id,points,base,height}
    this.forms.push(form)
    return form
  }

  collider(x:number,z:number,base:number,height:number,u:number,v:number,width:number,depth:number) {
    if(!this.collidable)return
    const a=u*width*.5,b=v*width*.5,c=-v*depth*.5,d=u*depth*.5
    return this.prism([x-a-c,z-b-d,x+a-c,z+b-d,x+a+c,z+b+d,x-a+c,z-b+d],base,height)
  }

  ground = 0
  seed = 0
  tint = 0xffffff

  get size() { return this.positions.length/3 }
  get triangles() { return this.indices.length/3 }

  vertex(x:number, y:number, z:number, nx:number, ny:number, nz:number,
    u:number, v:number, style:number, ao=1, columns=0, floors=0) {
    this.positions.push(x,y,z)
    this.normals.push(Math.round(nx*127), Math.round(ny*127), Math.round(nz*127))
    this.uv.push(u,v)
    this.extents.push(Math.min(255,Math.round(columns)),Math.min(255,Math.round(floors)))
    this.colours.push((this.tint>>16)&255, (this.tint>>8)&255, this.tint&255)
    this.panels.push(style, this.seed, Math.min(255, Math.max(0, y-this.ground)), Math.round(255*ao))
  }

  triangle(i:number, j:number, k:number) { this.indices.push(i,j,k) }

  quad(i:number) {
    this.indices.push(i,i+1,i+2,i,i+2,i+3)
  }

  /** Endpoints run from the viewer's left to right along the facade. */
  wall(x0:number, z0:number, x1:number, z1:number, base:number, left:number,
    right:number, columns:number, floors:number, style:number, lower=base,
    ao=1, upperFloors=floors) {
    if (left<=base && right<=base) return
    const dx=x1-x0, dz=z1-z0, len=Math.sqrt(dx*dx+dz*dz)
    if (len<.02) return
    const nx=-dz/len, nz=dx/len, i=this.size
    this.runs?.add(x0,z0,dx,dz,len,base,left,right,columns,floors,style,this.seed,this.tint,this.ground)
    const bottom = lower===base ? 0 : (lower-base)*floors/Math.max(1,left-base)
    this.vertex(x0,lower,z0,nx,0,nz,0,bottom,style,ao,columns,floors)
    this.vertex(x1,lower,z1,nx,0,nz,columns,bottom,style,ao,columns,upperFloors)
    this.vertex(x1,right,z1,nx,0,nz,columns,upperFloors,style,ao,columns,upperFloors)
    this.vertex(x0,left,z0,nx,0,nz,0,floors,style,ao,columns,floors)
    this.quad(i)
  }

  /** A horizontal, oriented, optionally rotated hardware panel. */
  top(cx:number, cz:number, y:number, ux:number, uz:number, width:number,
    depth:number, style:number, u=1, v=1, ao=1) {
    const i=this.size, x=ux*width*.5, z=uz*width*.5, sx=-uz*depth*.5, sz=ux*depth*.5
    this.vertex(cx-x+sx,y,cz-z+sz,0,1,0,0,0,style,ao)
    this.vertex(cx+x+sx,y,cz+z+sz,0,1,0,u,0,style,ao)
    this.vertex(cx+x-sx,y,cz+z-sz,0,1,0,u,v,style,ao)
    this.vertex(cx-x-sx,y,cz-z-sz,0,1,0,0,v,style,ao)
    this.quad(i)
  }

  box(cx:number, cz:number, bottom:number, ux:number, uz:number,
    width:number, depth:number, height:number, style:number, topStyle=style,
    u=1, v=1, bottomFace=false) {
    const x=ux*width*.5, z=uz*width*.5, sx=-uz*depth*.5, sz=ux*depth*.5
    const y=bottom+height, side=Math.max(1,Math.round(depth*u/width))
    this.wall(cx-x+sx,cz-z+sz,cx+x+sx,cz+z+sz,bottom,y,y,u,v,style)
    this.wall(cx+x+sx,cz+z+sz,cx+x-sx,cz+z-sz,bottom,y,y,side,v,style)
    this.wall(cx+x-sx,cz+z-sz,cx-x-sx,cz-z-sz,bottom,y,y,u,v,style)
    this.wall(cx-x-sx,cz-z-sz,cx-x+sx,cz-z+sz,bottom,y,y,side,v,style)
    this.top(cx,cz,y,ux,uz,width,depth,topStyle,u,side)
    if (bottomFace) {
      const i=this.size
      this.vertex(cx-x-sx,bottom,cz-z-sz,0,-1,0,0,0,style,.7)
      this.vertex(cx+x-sx,bottom,cz+z-sz,0,-1,0,u,0,style,.7)
      this.vertex(cx+x+sx,bottom,cz+z+sz,0,-1,0,u,side,style,.7)
      this.vertex(cx-x+sx,bottom,cz-z+sz,0,-1,0,0,side,style,.7)
      this.quad(i)
    }
  }

  build() {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions,3))
    g.setAttribute('normal', new THREE.Int8BufferAttribute(this.normals,3,true))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv,2))
    g.setAttribute('tint', new THREE.Uint8BufferAttribute(this.colours,3,true))
    g.setAttribute('panel', new THREE.Uint8BufferAttribute(this.panels,4))
    g.setAttribute('span', new THREE.Uint8BufferAttribute(this.extents,2))
    g.setIndex(this.indices)
    g.computeBoundingSphere()
    return g
  }
}

function shortWall(style:number) {
  if (style<8) return 56
  if (style===24) return 62
  if (style===26) return 55
  if (style<16 || style===25 || style===28) return 61
  if (style<24) return 57
  return 58
}

/** A curved frontage is often surveyed one short chord at a time. Look
 * along the outer ring so a metre of a long facade keeps its windows,
 * while an isolated return around a corner still gets a solid finish. */
function followsFrontage(p:GeoPolygon,from:number,to:number,width:number) {
  const a=p.points,n=p.holes?.[0]??a.length/2
  if(n<4||width<.32)return false
  const dx=a[to*2]-a[from*2],dz=a[to*2+1]-a[from*2+1]
  const length=Math.hypot(dx,dz)
  if(length>width+.01)return false
  function adjacent(i:number,j:number){
    const u=a[j*2]-a[i*2],v=a[j*2+1]-a[i*2+1]
    const len=Math.hypot(u,v)
    // Decimetre survey rounding accounts for a larger angle on the
    // sub-metre chords of tighter curves.
    return dx*u+dz*v>(length<.7?.88:.93)*length*len?len:0
  }
  const left=adjacent((2*from-to+n)%n,from)
  const right=adjacent(to,(2*to-from+n)%n)
  return left+right+width>=2.45 || left>0&&right>0&&width>=.38
}

export function groundPanel(s:BuildingPlan, side:number, inner:boolean) {
  if (inner) return shortWall(s.style)
  if (s.retail && side<.76) return 34+Math.floor(side*5.26)
  if (s.style===24) return 39
  if (s.style===25 || s.style>=8 && s.style<=15 && s.h<24) return 38
  if (s.style>=27 && s.style<=30) return 29
  return (s.style>=16 && s.style<24 || side<.17) ? 33 : 32
}

/** Use one active entrance or storefront per facade and regular bays beside it. */
function lobby(t:Batch, s:BuildingPlan, x:number, z:number, ex:number, ez:number, y:number,
  height:number, w:number, side:number, inner:boolean, wallStyle:number) {
  const door=groundPanel(s,side,inner)
  const home=door===38 || door===39
  const doorWidth=home?5.3:door>=34 ? 5.7 : 4.8
  const width=Math.min(doorWidth, w)
  const a=(w-width)*.5/w
  // Lobby cells 32/33 contain double doors, complete with paired pulls
  // and hinges. Reserve that cell for the entrance under the canopy. Side
  // lights use uninterrupted display glass or the residential bay above.
  const residential=home||(!s.retail&&s.style>=8&&s.style<16&&s.h<28)
  const regular=residential?wallStyle:door===33||s.style>=16&&s.style<24?17:22
  const c=Math.max(1,Math.round((w-width)/(residential?s.bay*2:7.8)))
  const lx=x+a*(ex-x), lz=z+a*(ez-z)
  const rx=ex-a*(ex-x), rz=ez-a*(ez-z)
  if (w<doorWidth+(home?3.35:4) || inner || door<32 || door>39) {
    const style=w<2.1 ? shortWall(s.style) : door
    t.wall(x,z,ex,ez,y,height,height,1,1,style,s.foundation)
  } else {
    t.wall(x,z,lx,lz,y,height,height,c,1,regular,s.foundation)
    t.wall(lx,lz,rx,rz,y,height,height,1,1,door,s.foundation)
    t.wall(rx,rz,ex,ez,y,height,height,c,1,regular,s.foundation)
  }
}

type Point3 = [number, number, number]

function slopedTriangle(t:Batch, s:BuildingPlan, a:Point3, b:Point3, c:Point3) {
  const ax=b[0]-a[0], ay=b[1]-a[1], az=b[2]-a[2]
  const bx=c[0]-a[0], by=c[1]-a[1], bz=c[2]-a[2]
  const nx=ay*bz-az*by, ny=az*bx-ax*bz, nz=ax*by-ay*bx
  const d=Math.sqrt(nx*nx+ny*ny+nz*nz)
  if (d<.00005) return
  const k=(ny<0?-1:1)/d
  const i = t.size
  const scale = s.roof===45 ? .19 : .135
  for (const p of [a,b,c]) {
    const x=p[0]-s.cx,z=p[2]-s.cz
    t.vertex(p[0],p[1],p[2],nx*k,ny*k,nz*k,(x*s.nx+z*s.nz)*scale,
      (x*s.nz-z*s.nx)*scale,s.roof)
  }
  if (ny<0) t.triangle(i,i+2,i+1)
  else t.triangle(i,i+1,i+2)
}

function roof(t:Batch, p:GeoPolygon & Partial<PitchSurface>, s:BuildingPlan, underside?:number, mapped=false) {
  const a=p.points,ys=p.roofY
  const triangles=p.roofTriangles??Earcut.triangulate(a,p.holes)
  if (!triangles.length) return
  if (ys && (s.pitch>0 || ys.some(y=>Math.abs(y-ys[0])>.09))) {
    const verts:Point3[]=[]
    for(let j=0;j<a.length;j+=2)verts.push([a[j],ys[j/2],a[j+1]])
    for(let j=0;j<triangles.length;j+=3)
      slopedTriangle(t,s,verts[triangles[j]],verts[triangles[j+1]],verts[triangles[j+2]])
  } else {
    const i=t.size
    for (let j=0; j<a.length; j+=2) {
      const x=a[j]-s.cx,z=a[j+1]-s.cz
      t.vertex(a[j],ys?.[j/2]??s.eave,a[j+1],0,1,0,(x*s.nx+z*s.nz)*.135,(x*s.nz-z*s.nx)*.135,
        s.roof,1,mapped?DECK:0)
    }
    for(let k=0; k<triangles.length; k+=3)
      t.triangle(i+triangles[k], i+triangles[k+2], i+triangles[k+1])
  }
  if (underside!=null) {
    const i=t.size
    for(let j=0; j<a.length; j+=2)
      t.vertex(a[j],underside,a[j+1],0,-1,0,(a[j]-s.cx)*.2,(a[j+1]-s.cz)*.2,58,.72)
    for(let k=0;k<triangles.length;k+=3)
      t.triangle(i+triangles[k], i+triangles[k+1], i+triangles[k+2])
  }
}

function triangularGable(t:Batch, s:BuildingPlan, x:number,z:number,ex:number,ez:number,cut=s.eave) {
  if(cut>=s.eave+s.pitch)return
  const a=ridgeOffset(s,x,z),b=ridgeOffset(s,ex,ez)
  if (a*b>0) return
  if (a===0&&b===0) {
    const peak=s.eave+s.pitch
    t.wall(x,z,ex,ez,Math.max(cut,s.eave),peak,peak,1,1,shortWall(s.style))
    return
  }
  const i=t.size, w=a/(a-b), dx=ex-x,dz=ez-z,len=Math.sqrt(dx*dx+dz*dz)
  const style=shortWall(s.style)
  // Where a neighbouring roof passes through the gable, retain the
  // triangular tip at its original slope and atlas scale.
  const y=Math.max(cut,s.eave),f=(y-s.eave)/s.pitch,l=w*f,r=1-(1-w)*f
  t.vertex(x+l*dx,y,z+l*dz,-dz/len,0,dx/len,l*len/3,(y-s.eave)/3,style)
  t.vertex(x+r*dx,y,z+r*dz,-dz/len,0,dx/len,r*len/3,(y-s.eave)/3,style)
  t.vertex(x+dx*w,s.eave+s.pitch,z+dz*w,-dz/len,0,dx/len,len*w/3,s.pitch/3,style)
  t.triangle(i,i+1,i+2)
}

// Keep the cut storeys, instanced window frames and raised slab edges on
// one grid. A podium can end between the original tower's floor levels.
export function cutFloors(s:BuildingPlan,lobby:number,bottom:number,top:number){
  const nominal=Math.max(2.65,(s.eave-lobby)/Math.max(s.floors,1))
  return Math.max(1,Math.round((top-bottom)/nominal))
}

/** Close the underside of a small overhang caused by survey rounding.
 * The roof already covers the return when viewed from above. */
function soffit(t:Batch,x:number,z:number,ex:number,ez:number,y:number,w:number) {
  const i=t.size,dx=(ez-z)*.1/w,dz=(x-ex)*.1/w
  t.vertex(x+dx,y,z+dz,0,-1,0,0,0,58,.77)
  t.vertex(ex+dx,y,ez+dz,0,-1,0,w*.3,0,58,.77)
  t.vertex(ex,y,ez,0,-1,0,w*.3,.03,58,.77)
  t.vertex(x,y,z,0,-1,0,0,.03,58,.77)
  t.quad(i)
}

export function emitBuilding(t:Batch,b:Parcel|ArchitecturePart,detail:boolean,
    seams?: ParcelSeams, inherit?:BuildingPlan) {
  if (!b.points || b.points.length<6 || b.height<=b.base) return
  const s=plan(b,detail)
  if (s.area<.03 || s.h<.04) return
  if (inherit) {
    s.style=inherit.style; s.tint=inherit.tint; s.bay=inherit.bay
    s.roof=inherit.roof; s.retail=inherit.retail
  }
  const ys='roofY' in b ? b.roofY : undefined
  const authored='style' in b
  const surface=!authored&&s.pitch>0?pitchSurface(b,s):undefined
  const gable=!authored&&s.pitch>0&&hipRun(b,s)===undefined
  t.ground=s.ground
  t.seed=s.seed
  t.tint=s.tint
  const entries=s.floor0 && s.suburban && !s.retail && !ys &&
    (s.style===24 || s.style===25 || s.style>=8 && s.style<16) ? houseEntries(b,s,s.style) : null
  const l=s.floor0+b.base
  facades(b,seams,(from,to,inner,x,z,ex,ez,lower)=>{
    const w=Math.sqrt((ex-x)**2+(ez-z)**2)
    if(w<.02) return
    const side=hash(b.id ^ Math.imul(from+1,98429))
    const cols=Math.max(1,Math.round(w/s.bay))
    const left=ys?.[from]??s.eave, right=ys?.[to]??s.eave
    if (lower!=null && lower>=Math.max(left,right)-(ys?.09:.0001)) {
      if(gable)triangularGable(t,s,x,z,ex,ez,lower)
      return
    }
    const base=lower!=null?Math.max(lower,b.base):b.base
    const level=Math.max(left,right)-base
    if(!authored&&!inner&&!s.pitch&&s.style<24&&w<2.18&&(w>=.84||s.style>=16)&&
       Math.min(left,right)-base>5.5&&followsFrontage(b,from,to,w)){
      // A single pane and its pressure plates fit a 1–2 m chord. Share
      // storey spacing across stepped survey patches of the same tower.
      const grid=inherit??s
      const step=lower!=null?(left-base)/cutFloors(s,l,base,left):
        grid.h/Math.max(1,grid.floors+(grid.floor0>0?1:0))
      const style=s.style>=16?16:s.style
      t.wall(x,z,ex,ez,base,left,right,1,(left-base)/step,style,
        lower!=null?base:s.foundation,1,(right-base)/step)
      return
    }
    let style=s.style
    if (!authored && (w<s.bay*.43 || inner && side<.45)) style=shortWall(s.style)
    if (!authored && !inner && w>18 && side<.24 && s.area < w*w*.54 && s.style>=8 && s.style<16)
      style = s.style===9 || s.style===11 ? 61 : 31
    // Surveyed stair overruns and fan rooms sit above broad flat roofs.
    // Model the exposed portion as a penthouse, without full-height glazing.
    if (lower!=null && level<2.12)style=shortWall(s.style)
    else if (!authored && (base-s.ground)>3.3 && level<5.5 && s.area<180) {
      style=w<3.0?58:(side<.42?51:side<.83?49:54)
    }
    const useLobby=s.floor0>0 && base<l && lower==null
    if (useLobby && entries && !entries.has(from))
      t.wall(x,z,ex,ez,b.base,Math.min(l,left),Math.min(l,right),cols,1,style,s.foundation)
    else if (useLobby) lobby(t,s,x,z,ex,ez,b.base,Math.min(l,left,right),w,side,inner,style)
    const bottom=useLobby ? l : base
    if (Math.max(left,right)>bottom+(lower!=null?.0001:.03)) {
      const storey=Math.max(2.65,(s.eave-l)/Math.max(s.floors,1))
      const fl = lower!=null ? cutFloors(s,l,bottom,left) : Math.max(1,s.floors)
      const scale = ys && Math.abs(left-right)>.14
      const v0 = scale ? Math.max(.03,(left-bottom)/storey) : fl
      const v1 = scale ? Math.max(.03,(right-bottom)/storey) : fl
      t.wall(x,z,ex,ez,bottom,Math.max(bottom,left),Math.max(bottom,right),
        cols,v0,style,useLobby || lower!=null ? bottom : s.foundation,1,v1)
      if(detail&&!ys&&lower!=null&&bottom>b.base)soffit(t,x,z,ex,ez,bottom,w)
    }
    if (gable) triangularGable(t,s,x,z,ex,ez)
  })
  if (!authored) t.tint=0xffffff
  const mapped=detail&&!authored&&(b.year??0)<=2024&&s.roof>=40&&s.roof<44
  roof(t,surface??b,s,!authored && b.base>s.ground+.12 && detail ? b.base : undefined,mapped)
  return s
}
