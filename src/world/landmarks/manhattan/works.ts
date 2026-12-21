import * as T from 'three'
import {Details,Site} from '../batch'
import type {LandmarkModel} from '../manhattan'
import {Face,type P,tau} from '../campus/fabric'
import {towerFinish} from './material'
import type {Plan,Tier} from './profiles'

export {Face,tau,type P}
export const iron=0x4a5055,steel=0x87929b,silver=0xcad1d5,glaze=0x243d50
export const shadow=0x343738,bronze=0x997652,pale=0xd3cbbd,stone=0xbcb3a3

/** Faces with different optical properties share the same paint program,
 * index and draw. The two small integers drive material and lighting. */
export class Works {
  stone=new Details()
  metal=new Details()
  silver=new Details()
  glass=new Details()
  curtain=new Details()
  lamps=new Details()
  red=new Details()
  deck=new Details()

  mesh(tower:number,material:T.Material,name:string){
    const parts=[this.stone,this.metal,this.silver,this.glass,this.curtain,this.lamps,this.red,this.deck]
    const vertices=parts.reduce((n,p)=>n+p.size,0)
    const faces=parts.reduce((n,p)=>n+p.ix.length,0)
    const xyz=new Float32Array(vertices*3),normal=new Int16Array(vertices*3)
    const colour=new Uint8Array(vertices*3),type=new Uint8Array(vertices*2)
    const index=vertices<65535?new Uint16Array(faces):new Uint32Array(faces)
    let v=0,i=0
    for(const [id,b] of parts.entries()){
      xyz.set(b.p,v*3)
      for(let j=0;j<b.p.length;j++){
        normal[v*3+j]=Math.round(b.n[j]*32767)
        colour[v*3+j]=Math.round(255*b.c[j])
      }
      for(let j=0;j<b.size;j++){type[2*(v+j)]=id;type[2*(v+j)+1]=tower}
      for(let j=0;j<b.ix.length;j++)index[i++]=b.ix[j]+v
      v+=b.size
      b.p=[];b.n=[];b.c=[];b.ix=[]
    }
    const geo=new T.BufferGeometry()
    geo.setAttribute('position',new T.BufferAttribute(xyz,3))
    geo.setAttribute('normal',new T.BufferAttribute(normal,3,true))
    geo.setAttribute('color',new T.BufferAttribute(colour,3,true))
    geo.setAttribute('elevation',new T.BufferAttribute(type,2))
    geo.setIndex(new T.BufferAttribute(index,1))
    const mesh=new T.Mesh(geo,material)
    mesh.name=name
    mesh.userData.shared=true
    mesh.castShadow=mesh.receiveShadow=true
    return mesh
  }
}

type Fabricate=(g:Works)=>void
type DetailLayer={name:string,build:Fabricate,below?:number,above?:number}
/** Model the reachable surfaces before the spatial index sees the site.
 * Refinements are additive. They never change contact surfaces on approach. */
export function assemble(site:Site,tower:number,core:Works,relief:Fabricate,close:Fabricate,
  zones:DetailLayer[]=[]):LandmarkModel {
  const finish=towerFinish()
  const distant=core.mesh(tower,finish.material,site.root.name+' | silhouette')
  site.root.add(distant)
  const sections:DetailLayer[]=[{name:'Relief',build:relief},{name:'Metalwork',build:close},...zones]
  const meshes:T.Mesh[]=[]
  function focus(distance:number,altitude?:number){
    distant.castShadow=distance<605
    for(let i=0;i<sections.length;i++){
      const layer=sections[i]
      let mesh=meshes[i]
      // A few millimetres of glazing hardware subtend far less than a
      // pixel from the opposite end of the tower. Keep it out of both
      // the main pass and the shadow pass. Prepare can preload both ends.
      const margin=mesh?.visible?14:0
      const within=altitude===undefined||
        (altitude<(layer.below??Infinity)+margin&&altitude>(layer.above??-Infinity)-margin)
      const active=within&&distance<(i===0?1410:237)*(mesh?.visible?1.16:1)
      if(!mesh&&active){
        const g=new Works()
        layer.build(g)
        mesh=meshes[i]=g.mesh(tower,finish.material,site.root.name+' | '+layer.name)
        site.root.add(mesh)
      }
      if(mesh){
        mesh.visible=active
        mesh.castShadow=distance<605
      }
    }
  }
  return {site,dispose:finish.dispose,prepare:distance=>{focus(distance);return finish.ready},
    update:(_,p)=>focus(p?Math.hypot(p.x-site.x,p.z-site.z):0,p?p.y-site.y:undefined)}
}

export const polar=(r:number,y:number,a:number):P=>[r*Math.cos(a),y,r*Math.sin(a)]
export function ringPoints(r:number,n:number){
  const p:number[]=[]
  for(let i=0;i<n;i++)p.push(r*Math.cos(tau*i/n),r*Math.sin(tau*i/n))
  return p
}
/** A turned sheet with the centre left open if both radii are positive. */
export function lathe(g:Details,profile:[number,number][],color:number,n=24){
  for(let i=0;i<n;i++) {
    const a=tau*i/n,b=tau*(i+1)/n
    for(let j=1;j<profile.length;j++){
      const [r,y]=profile[j-1],[s,h]=profile[j]
      if(r===0)g.face([0,y,0],polar(s,h,a),polar(s,h,b),color)
      else if(s===0)g.face(polar(r,y,a),[0,h,0],polar(r,y,b),color)
      else g.face(polar(r,y,a),polar(s,h,a),polar(s,h,b),color,polar(r,y,b))
    }
  }
}
export function flange(g:Details,r:number,y:number,h:number,color:number,n=24,opening=0){
  lathe(g,[[opening,y-h],[r,y-h],[r,y],[opening,y]],color,n)
  if(opening)lathe(g,[[opening,y],[opening,y-h]],color,n)
}
export function disc(site:Site,r:number,bottom:number,top:number,n=16){
  site.poly(ringPoints(r,n),bottom,top)
}
export function beacon(g:Works,r:number,y:number){
  flange(g.metal,r*1.04,y-.25*r,.57*r,iron,10)
  lathe(g.red,[[r,y-.25*r],[r,y+.41*r],[r*.68,y+.84*r],[0,y+.94*r]],0xff3314,12)
}
export function strut(g:Details,f:Face,u:number,lo:number,hi:number,depth:number,w:number,h:number,color:number){
  f.box(g,u,(lo+hi)*.5,depth,w,hi-lo,h,color)
}
export function mast(g:Works,bottom:number,top:number,r:number,metal:number,n=16){
  lathe(g.metal,[[r,bottom],[r,top],[0,top]],metal,n)
}

type Edge={f:Face,w:number,a:number,b:number}
export function edges(plan:Plan):Edge[]{
  const axes=plan.map(([x,z],i)=>{
    const [u,v]=plan[(i+1)%plan.length]
    const w=Math.hypot(u-x,v-z)
    return {w,f:new Face((x+u)*.5,(z+v)*.5,(u-x)/w,(v-z)/w)}
  })
  return axes.map(({w,f},i)=>{
    function miter(j:number) {
      const o=axes[(i+j+axes.length)%axes.length].f
      return (f.dx*o.dz-f.dz*o.dx)/Math.max(.001,1+f.dx*o.dx+f.dz*o.dz)
    }
    return {f,w,a:miter(-1),b:miter(1)}
  })
}

/** A moulding is a section in depth/height space swept along an edge.
 * The cut follows both adjoining walls so even diagonal coping corners meet. */
type Section=[depth:number,height:number,tint:number]
export function course(edge:Edge,y:number,g:Details,shape:Section[]){
  const {w,a,b,f}=edge
  const pt=(k:number,right:boolean)=>f.pt((right?.5:-.5)*w+(right?b:a)*shape[k][0],y+shape[k][1],shape[k][0])
  for(let i=1;i<shape.length;i++)g.face(pt(i-1,false),pt(i,false),pt(i,true),shape[i][2],pt(i-1,true))
}
/** Sweep the contact profile with the same corner cuts as the visible
 * course. A rectangular box leaves a wedge of empty space at each turn. */
export function courseVolume(site:Site,{f,w,a,b}:Edge,inner:number,outer:number,lo:number,hi:number){
  const point=(side:number,d:number)=>{
    const [x,,z]=f.pt(side*w*.5+(side<0?a:b)*d,0,d)
    return [x,z]
  }
  site.poly([...point(-1,inner),...point(1,inner),...point(1,outer),...point(-1,outer)],lo,hi)
}
export function wallVolume(site:Site,f:Face,u:number,d:number,width:number,depth:number,lo:number,hi:number){
  const corners=[[-1,-1],[1,-1],[1,1],[-1,1]]
  site.poly(corners.flatMap(([a,b])=>{
    const [x,,z]=f.pt(u+a*width/2,0,d+b*depth/2)
    return [x,z]
  }),lo,hi)
}
function covers(p:Plan,x:number,z:number){
  let inside=false
  for(let i=0,j=p.length-1;i<p.length;j=i++){
    const [x1,z1]=p[i],[x2,z2]=p[j]
    if((z1>z)!==(z2>z)&&x<(x2-x1)*(z-z1)/(z2-z1)+x1)inside=!inside
  }
  return inside
}
// Split away the pieces that continue into the next tower. A parapet
// enclosing an entire footprint would run through several storeys here.
function exposed(edge:Edge,plan:Plan):Edge[]{
  const {f,w}=edge,offset=-.08
  const breaks=[-w*.5,w*.5]
  const points=plan.map(([x,z])=>[(x-f.x)*f.dx+(z-f.z)*f.dz,(x-f.x)*f.dz-(z-f.z)*f.dx])
  for(let i=0,j=points.length-1;i<points.length;j=i++){
    const [x,z]=points[i],[a,b]=points[j]
    if((z>offset)===(b>offset))continue
    const cut=x+(a-x)*(offset-z)/(b-z)
    if(Math.abs(cut)<w*.5-.02)breaks.push(cut)
  }
  breaks.sort((a,b)=>a-b)
  const visible:Edge[]=[]
  for(let j=1;j<breaks.length;j++) {
    const left=breaks[j-1],right=breaks[j],width=right-left
    const mid=(left+right)/2,[x,,z]=f.pt(mid,0,offset)
    if(width>.15&&!covers(plan,x,z))visible.push({
      f:f.offset(mid),w:width,a:j===1?edge.a:0,b:j===breaks.length-1?edge.b:0
    })
  }
  return visible
}
const cornice:Section[]=[
  [-.012,-.61,iron],[.149,-.61,0x796e60],[.149,-.487,0xada398],
  [.211,-.477,0x706c65],[.211,-.323,0xc1baae],[.163,-.281,pale],
  [.163,.421,stone],[.224,.421,0x7d7469],[.224,.505,pale],[.192,.527,0xe8dfd0],
  [-.311,.527,pale],[-.311,.0,0x9e978a]
]
const coping:Section[]=[
  [-.388,.441,iron],[-.388,.558,0x8c8f8f],[-.357,.589,silver],
  [.256,.608,0x9da29e],[.286,.589,silver],[.286,.536,0x737575],[.229,.501,iron]
]
export function parapets(site:Site,tiers:Tier[],end=tiers.length,mitered=false){
  const ledges:{e:Edge,h:number}[]=[]
  for(let k=0;k<end;k++){
    const {p,hi}=tiers[k]
    for(const edge of edges(p)){
      const above=tiers[k+1]?.p??[]
      for(const e of exposed(edge,above)){
        if(e.w<.28)continue
        ledges.push({e,h:hi})
        if(mitered)courseVolume(site,e,-.357,.257,hi+cornice[0][1],hi+.608)
        else if(e.w>.64)wallVolume(site,e.f,0,-.05,e.w,.614,hi-.45,hi+.608)
      }
    }
  }
  return {
    mould(g:Works){
      for(const {e,h} of ledges){
        course(e,h,g.stone,cornice)
        course(e,h,g.metal,coping)
      }
    },
    finish(g:Works){
      for(const {e,h} of ledges){
        course(e,h,g.metal,[[.155,-.52,iron],[.182,-.52,iron],[.182,-.466,0x635955]])
        const count=Math.max(1,Math.round(e.w/2.45))
        for(let j=1;j<count;j++){
          const u=e.w*(j/count-.5)
          e.f.box(g.metal,u,h+.607,-.046,.022,.025,.683,steel)
        }
      }
    }
  }
}
