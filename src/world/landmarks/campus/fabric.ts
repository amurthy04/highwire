import * as T from 'three'
import {Details, Site} from '../batch'
import {terrain} from '../../../terrain'
import {lightCycle} from '../../../environment'
import type {LandmarkModel} from '../manhattan'

export type P = [number,number,number]
export type UV = [number,number]
export interface Survey {
  x:number
  z:number
  angle:number
  ids:number[]
  roofs:{p:number[]; holes?:number[]; base?:number}[]
  walls:number[][]
}
export const tau = 2*Math.PI
export const trim = 0xd1c2a7, ashlar = 0xab9d88, edge = 0x8b8273
export const dark = 0x26231e, slate = 0x52565a, bronze = 0x746342, verdigris = 0x608e83
export const lead = 0x565354, gold = 0xd9ac56, ivory = 0xeee1c6

export type TextureKind = 'fieldstone'|'brick'|'slate'|'copper'|'windows'|'ashlar'
const materials = new Map<TextureKind,T.MeshStandardMaterial>()
const textures = new Set<T.Texture>()
let users = 0
function load(name:string, srgb=false, tiled=true) {
  const path = (import.meta.env?.BASE_URL ?? '/')+'campus/'+name+'.webp'
  const image = typeof document==='undefined' ? new T.Texture() : new T.TextureLoader().load(path)
  if(srgb) image.colorSpace = T.SRGBColorSpace
  if(tiled) image.wrapS = image.wrapT = T.RepeatWrapping
  image.anisotropy = 5
  textures.add(image)
  return image
}

export function material(kind:TextureKind) {
  let mat=materials.get(kind)
  if(mat)return mat
  const glass=kind==='windows'
  mat = new T.MeshStandardMaterial({
    map:load(kind,true,!glass),
    vertexColors:true,side:T.DoubleSide,
    roughness:glass?.33:1,
    metalness:glass?.18:kind==='copper'?.64:0,
    envMapIntensity:glass?.85:.47,
  })
  if(glass) {
    mat.emissiveMap = load('windows-light',true,false)
    mat.emissive.set(0xfff0ce)
    mat.emissiveIntensity = 0
  } else {
    mat.normalMap = load(kind+'-normal')
    mat.roughnessMap = load(kind+'-rough')
    mat.normalScale.setScalar(kind==='fieldstone'?.96:kind==='ashlar'?.68:.74)
  }
  mat.name = 'Campus '+kind
  materials.set(kind,mat)
  return mat
}

function release() {
  if(--users>0)return
  for(const m of materials.values())m.dispose()
  for(const t of textures)t.dispose()
  materials.clear()
  textures.clear()
}

/** Locally batched, UV-mapped masonry and roof sheets. */
export class Sheet extends Details {
  readonly uv:number[]=[]
  triangle(a:P,b:P,c:P,ta:UV,tb:UV,tc:UV,color=0xffffff){
    this.face(a,b,c,color)
    this.uv.push(...ta,...tb,...tc)
  }
  quad(a:P,b:P,c:P,d:P,t1:UV,t2:UV,t3:UV,t4:UV,color=0xffffff){
    this.face(a,b,c,color,d)
    this.uv.push(...t1,...t2,...t3,...t4)
  }
  attach(group:T.Group, kind:TextureKind) {
    if(!this.size)return
    const mesh=this.mesh()
    mesh.material.dispose()
    mesh.material=material(kind)
    mesh.geometry.setAttribute('uv',new T.Float32BufferAttribute(this.uv,2))
    mesh.userData.shared=true
    mesh.name='College '+kind
    mesh.castShadow=kind!=='windows'
    group.add(mesh)
  }
}

export class Work {
  wall=new Sheet()
  roof=new Sheet()
  copper=new Sheet()
  panes=new Sheet()
  stone=new Details()
  steel=new Details()
  glow=new Details()

  attach(group:T.Group,brick=false){
    this.wall.attach(group,brick?'brick':'fieldstone')
    this.roof.attach(group,'slate')
    this.panes.attach(group,'windows')
    this.copper.attach(group,'copper')
    if(this.stone.size){
      const mesh=this.stone.mesh(.018,.82)
      const uv=new Float32Array(this.stone.size*2)
      const {n,p}=this.stone
      for(let i=0;i<this.stone.size;i++) {
        const k=i*3
        const x=Math.abs(n[k]),y=Math.abs(n[k+1]),z=Math.abs(n[k+2])
        uv[i*2]=(x>z&&x>y?p[k+2]:p[k])/2.89
        uv[i*2+1]=(y>x&&y>z?p[k+2]:p[k+1])/2.89
      }
      mesh.geometry.setAttribute('uv',new T.BufferAttribute(uv,2))
      mesh.material.dispose()
      mesh.material=material('ashlar')
      mesh.userData.shared=true
      mesh.name='Limestone trim'
      group.add(mesh)
    }
    if(this.steel.size){
      const mesh=this.steel.mesh(.49,.43)
      mesh.name='Copper, bronze and lead'
      group.add(mesh)
    }
    if(this.glow.size){
      const mesh=this.glow.mesh(0,1,true)
      mesh.name='Clock illumination'
      mesh.visible=false
      group.add(mesh)
      return mesh
    }
  }
}

export function hash(x:number,z:number) {
  const t = Math.sin(x*127.1+z*311.7)*43758.5453
  return t - Math.floor(t)
}

/** Plan axes of one facade. The positive depth points outdoors. */
export class Face {
  angle:number
  constructor(readonly x:number,readonly z:number,readonly dx=1,readonly dz=0){
    this.angle = -Math.atan2(dz,dx)
  }
  pt(u:number,y:number,d=0):P{
    return [this.x+u*this.dx+d*this.dz, y, this.z+u*this.dz-d*this.dx]
  }
  offset(u:number,d=0,turn=0){
    const [x,,z]=this.pt(u,0,d)
    const c=Math.cos(turn), s=Math.sin(turn)
    return new Face(x,z,this.dx*c-this.dz*s,this.dx*s+this.dz*c)
  }
  box(g:Details,u:number,y:number,d:number,w:number,h:number,depth:number,tone:number){
    g.box(...this.pt(u,y,d),w,h,depth,tone,this.angle)
  }
  beam(g:Details,x:number,y:number,x1:number,y1:number,d:number,w:number,tone:number,sides=0) {
    g.beam(this.pt(x,y,d),this.pt(x1,y1,d),w,tone,sides)
  }
  panel(g:Details,u:number,lo:number,w:number,h:number,d:number,color:number){
    g.face(this.pt(u-w*.5,lo,d),this.pt(u-w*.5,lo+h,d),this.pt(u+w*.5,lo+h,d),color,this.pt(u+w*.5,lo,d))
  }
  /** Rectangular windows, round heads and two-centre pointed arches. */
  pane(g:Sheet,kind:number,u:number,y:number,w:number,h:number,rise=0,point=true,d=.038){
    const seed=hash(this.x+u+19,this.z+y)
    const on = kind!==4 && kind!==5 && seed>.64
    const cell = kind+(on?8:0)
    const flip=(seed*7%1)>.5
    const tint=kind===4||kind===5?0xffffff:[0xe5ecee,0xf6ece3,0xc1cdd2,0xffffff][Math.floor(seed*11)%4]
    const uv=(v:number,l:number):UV=>[((cell%4)+.008+(flip?1-v:v)*.984)*.25,1-(Math.floor(cell/4)+.992-l*.984)*.25]
    const x=u-w*.5, z=u+w*.5, spring=y+h-rise, r=1-rise/h
    if(r>.005)g.quad(this.pt(x,y,d),this.pt(x,spring,d),this.pt(z,spring,d),this.pt(z,y,d),
      uv(0,0),uv(0,r),uv(1,r),uv(1,0),tint)
    if(!rise)return
    const n=w>1.4?12:8
    let prev=this.pt(x,spring,d),prevUV=uv(0,r)
    for(let i=1;i<=n;i++){
      const [a,b]=arch(i/n,point)
      const next=this.pt(u+w*a*.5,spring+rise*b,d),nextUV=uv((1+a)*.5,r+rise*b/h)
      g.triangle(this.pt(u,spring,d),prev,next,uv(.5,r),prevUV,nextUV,tint)
      prev=next
      prevUV=nextUV
    }
  }
  arch(g:Details,u:number,spring:number,w:number,rise:number,d:number,thickness:number,color:number,point=true,steps=12) {
    let prev=this.pt(u-w*.5,spring,d)
    for(let i=1;i<=steps;i++) {
      const [a,b]=arch(i/steps,point)
      const next=this.pt(u+a*w*.5,spring+b*rise,d)
      g.beam(prev,next,thickness,color)
      prev=next
    }
  }
  circle(g:Details,u:number,y:number,d:number,r:number,tone:number,sides=24){
    const center=this.pt(u,y,d)
    let prev=this.pt(u+r,y,d)
    for(let i=1;i<=sides;i++){
      const a=tau*i/sides, p=this.pt(u+r*Math.cos(a),y+r*Math.sin(a),d)
      g.face(center,p,prev,tone)
      prev=p
    }
  }
  ring(g:Details,u:number,y:number,d:number,r:number,t:number,tone:number,n=24){
    let prev=this.pt(u+r,y,d)
    for(let i=1;i<=n;i++){
      const a=tau*i/n, p=this.pt(u+r*Math.cos(a),y+r*Math.sin(a),d)
      g.beam(prev,p,t,tone)
      prev=p
    }
  }
}

export function arch(t:number,pointed=true):UV{
  if(!pointed)return [-Math.cos(t*Math.PI),Math.sin(t*Math.PI)]
  const a=Math.PI/3 * (t<=.5?2*t:2-2*t)
  return [(t<=.5?-1:1)*(2*Math.cos(a)-1),Math.sin(a)*2/Math.sqrt(3)]
}

export function sides(x:number,z:number,w:number,d=w) {
  return [new Face(x,z-d*.5),new Face(x+w*.5,z,0,1),new Face(x,z+d*.5,-1,0),new Face(x-w*.5,z,0,-1)]
}

/** Shingle courses use the actual roof rise and remain horizontal in plan. */
function roofUV(coords:P[]) {
  const a=new T.Vector3().fromArray(coords[0])
  let best=new T.Vector3()
  for(let k=2;k<coords.length;k++) {
    const b=new T.Vector3().fromArray(coords[k-1]).sub(a)
    const c=new T.Vector3().fromArray(coords[k]).sub(a)
    const v=b.cross(c)
    if(v.lengthSq()>best.lengthSq())best=v
  }
  best.normalize()
  if(best.y<0)best.negate()
  const ridge=new T.Vector3(best.z,0,-best.x)
  if(ridge.lengthSq()<.001)ridge.set(1,0,0)
  ridge.normalize()
  const pitch=best.cross(ridge).normalize()
  return coords.map(([x,y,z]):UV=>[
    (ridge.x*x+ridge.z*z)/2.65,
    (pitch.x*x+pitch.y*y+pitch.z*z)/2.65,
  ])
}

export interface Course {
  f:Face
  width:number
  lo:number
  hi:number
  top:number
  exterior:boolean
  slope:number
}

export class Model {
  site:Site
  main=new Work()
  walls:Course[]=[]
  near=new T.Group()
  constructor(readonly name:string,readonly info:Survey, readonly index:number,
              readonly tint:number,readonly brick=false,readonly roofTint=0xffffff) {
    const {x,z,angle} = info
    this.site=new Site(x,terrain(x,z),z,angle*Math.PI/180,-7500000-index*2000)
    this.site.root.name=name
    this.near.name=name+' stonework'
    users++
  }
  ground(x:number,z:number) {
    const [u,v]=this.site.point(x,z)
    return terrain(u,v)-this.site.y
  }
  shell(){
    const g=this.main
    for(const patch of this.info.roofs) {
      const {p,holes}=patch
      const xz:number[]=[],y:number[]=[],verts:P[]=[],points:T.Vector2[]=[]
      let min=0
      for(let i=0;i<p.length;i+=3){
        const u=p[i], v=p[i+1], h=p[i+2]
        xz.push(u,v)
        points.push(new T.Vector2(u,v))
        min=Math.min(min,this.ground(u,v))
        verts.push([u,h,v])
        y.push(h)
      }
      const form=this.site.poly(xz,patch.base??min-.25,Math.max(...y),y)
      Object.assign(form,{holes,ground:this.site.y,minGround:this.site.y+min})
      const ring=[0,...(holes??[]),points.length]
      const cuts=ring.slice(0,-1).map((start,i)=>points.slice(start,ring[i+1]))
      const faces=T.ShapeUtils.triangulateShape(cuts[0],cuts.slice(1))
      const uv=roofUV(verts)
      for(const [c,b,a] of faces){
        g.roof.triangle(verts[a],verts[b],verts[c],uv[a],uv[b],uv[c],this.roofTint)
        if(patch.base){
          const low=patch.base
          const bottom=(i:number):P=>[verts[i][0],low,verts[i][2]]
          g.wall.triangle(bottom(c),bottom(b),bottom(a),uv[c],uv[b],uv[a],0x837969)
        }
      }
    }
    const scale=this.brick?2.28:3.95
    for(const [x,z,a,b,y0,y1,h0,h1] of this.info.walls) {
      const w=Math.hypot(a-x,b-z)
      if(w<.01)continue
      const dx=(a-x)/w,dz=(b-z)/w
      const face=new Face((a+x)*.5,(b+z)*.5,dx,dz)
      const exterior=y0< -8
      const v0=exterior?Math.min(-.6,this.ground(x,z)-1.3):y0
      const v1=exterior?Math.min(-.6,this.ground(a,b)-1.3):y1
      const offset=(dx*x+dz*z)/scale
      const u=offset+w/scale
      g.wall.quad([x,v0,z],[x,h0,z],[a,h1,b],[a,v1,b],
        [offset,v0/scale],[offset,h0/scale],[u,h1/scale],[u,v1/scale],this.tint)
      this.walls.push({f:face,width:w,exterior,lo:exterior?0:Math.max(y0,y1),hi:Math.min(h0,h1),
        top:Math.max(h0,h1),slope:h1-h0})
    }
    return this
  }
  complete(buildDetail?:(work:Work)=>void, moving?:(t:number)=>void):LandmarkModel {
    const {site}=this
    const lamps=this.main.attach(site.root,this.brick)
    let detailReady=false
    this.near.visible=false
    site.root.add(this.near)
    return {site, update:(t,p)=>{
      const glass=materials.get('windows')
      if(glass)glass.emissiveIntensity=lightCycle.night.value*2.6
      if(lamps){
        lamps.visible=lightCycle.night.value>.015
        lamps.material.color.setScalar(lightCycle.night.value*2.1)
      }
      if(buildDetail&&p) {
        const d2=(p.x-site.x)**2+(p.y-site.y)**2+(p.z-site.z)**2
        if(d2<270*270&&!detailReady) {
          const close=new Work()
          buildDetail(close)
          close.attach(this.near,this.brick)
          detailReady=true
        }
        this.near.visible=d2<260*260
      }
      moving?.(t)
    },dispose:release}
  }
}
