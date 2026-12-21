import type {Batch} from '../geometry'
import {hash} from '../style'
import {beam,STEEL,SILVER,STONE,BRONZE} from '../metal'
import {ROTOR} from './coating'

const TAU=Math.PI*2

/** Local work-plane of a roof. All dimensions and offsets are in metres.
 * The default axes follow the Midtown street grid. */
export class Frame{
  constructor(readonly t:Batch,readonly x:number,readonly h:number,readonly z:number,
    readonly u=Math.cos(.505),readonly v=Math.sin(.505)){}
  at(a:number,b:number){return [this.x+a*this.u-b*this.v,this.z+a*this.v+b*this.u] as const}
  offset(a:number,b:number,rise=0,turn=0) {
    const [x,z]=this.at(a,b)
    const s=Math.sin(turn),c=Math.cos(turn)
    return new Frame(this.t,x,this.h+rise,z,c*this.u-s*this.v,s*this.u+c*this.v)
  }
  block(a:number,b:number,y:number,w:number,d:number,h:number,side:number,cap=side,
    tiles=1,underside=false) {
    const [x,z]=this.at(a,b)
    this.t.box(x,z,this.h+y,this.u,this.v,w,d,h,side,cap,tiles,1,underside)
  }
  hit(a:number,b:number,y:number,w:number,d:number,h:number) {
    const [x,z]=this.at(a,b)
    this.t.collider(x,z,this.h+y,this.h+y+h,this.u,this.v,w,d)
  }
  rod(a:number,b:number,y:number,c:number,d:number,k:number,r:number,material=STEEL) {
    const [x,z]=this.at(a,b),[s,t]=this.at(c,d)
    beam(this.t,x,this.h+y,z,s,this.h+k,t,r,material)
  }
}

/** Short cylindrical surface, including the inner face of a fan shroud
 * when inward is true. Continuous per-vertex normals keep the sheet metal
 * smooth while the edge itself catches the light. */
export function ring(t:Batch,x:number,z:number,y:number,r:number,h:number,
    style:number,n:number,inward=false,repeats=1) {
  const sign=inward?-1:1
  const start=t.size
  for(let i=0;i<=n;i++){
    const a=sign*TAU*i/n,dx=Math.cos(a),dz=Math.sin(a)
    for(const level of [0,1])
      t.vertex(x+dx*r,y+h*level,z+dz*r,sign*dx,0,sign*dz,repeats*i/n,level,style,level?.99:.72)
    if(i===0)continue
    const k=start+2*i
    t.triangle(k-2,k-1,k);t.triangle(k,k-1,k+1)
  }
}

export function lid(t:Batch,x:number,z:number,y:number,r:number,inner:number,h:number,
    style:number,n:number,ao=1){
  const start=t.size
  const length=Math.hypot(r-inner,h)
  const up=(r-inner)/length,slope=h/length
  for(let i=0;i<=n;i++){
    const a=TAU*i/n,dx=Math.cos(a),dz=Math.sin(a)
    for(const j of [0,1]){
      const f=j?inner:r
      t.vertex(x+dx*f,y+h*j,z+dz*f,dx*slope,up,dz*slope,.5+dx*f/(2*r),.5+dz*f/(2*r),style,ao)
    }
    if(i===0)continue
    const k=start+2*i
    t.triangle(k-2,k-1,k)
    if(inner>0)t.triangle(k,k-1,k+1)
  }
}

/** A rolled lip, dark recessed plenum, and twisted blades fitted inside
 * a stationary cross brace. Per-blade UVs are relative XZ positions.
 * The city vertex shader spins geometry, including its surface normals.
 * This needs no second draw call, no CPU pose update or extra buffer. */
export function exhaust(t:Batch,x:number,z:number,h:number,r:number,large=false){
  const n=large?20:12
  const rim=large?.235:.118,inner=r*(large?.932:.908)
  const prev=t.tint
  t.tint=0xd5e1e2
  ring(t,x,z,h-.014,r,rim+.014,SILVER,n)
  lid(t,x,z,h+rim,r,inner,.006,STONE,n)
  ring(t,x,z,h,inner,rim+.006,STEEL,n,true)
  t.tint=0x414952
  lid(t,x,z,h+.004,inner,0,0,STEEL,n,.51)
  const saved=t.seed
  t.seed=Math.floor(250*hash(Math.imul(Math.round(x*32),88887)^Math.round(z*32)))
  t.tint=large?0xc8d1d4:0xa9b2bc
  const blades=large?7:5
  for(let k=0;k<blades;k++){
    const index=t.size
    for(const f of [0,.58,1]){
      const angle=k*TAU/blades+f*f*.284
      const radius=inner*(.129+f*.812)
      for(const side of [-1,1]){
        const a=angle+side*(.309-.161*f)
        const dx=radius*Math.cos(a),dz=radius*Math.sin(a)
        const height=h+rim*(.423+side*(.255-.068*f))
        const lean=.47-.25*f
        const scale=1/Math.hypot(1,lean)
        t.vertex(x+dx,height,z+dz,scale*lean*Math.sin(a),scale,-scale*lean*Math.cos(a),
          dx,dz,ROTOR,.83+.14*f)
      }
    }
    t.triangle(index,index+1,index+2);t.triangle(index+1,index+3,index+2)
    t.triangle(index+2,index+3,index+4);t.triangle(index+3,index+5,index+4)
  }
  t.seed=saved
  t.tint=0xe4e8e8
  ring(t,x,z,h,r*.17,rim*.886,STEEL,8)
  lid(t,x,z,h+rim*.886,r*.17,0,rim*.17,SILVER,8)
  for(let k=0;k<(large?3:2);k++){
    const a=TAU*k/(large?6:4)+.4
    const dx=r*Math.cos(a),dz=r*Math.sin(a)
    beam(t,x-dx,h+rim+.022,z-dz,x+dx,h+rim+.022,z+dz,large?.038:.023)
  }
  t.tint=prev
}

/** A covered tank on its service plinth. The measured roof plane may
 * already include most of its height, so depth is intentionally variable. */
export function cistern(f:Frame,r:number,height:number,close:boolean,wood=false){
  const {t,x,h,z}=f,n=close?24:12
  const old=t.tint,points:number[]=[]
  for(let j=0;j<12;j++)points.push(x+r*Math.cos(TAU*j/12),z+r*Math.sin(TAU*j/12))
  t.prism(points,h,h+height+r*.14)
  t.tint=0xbdc4c7
  ring(t,x,z,h-.04,r+.074,.24,STEEL,n)
  t.tint=wood?0xd4bc9c:0xb5c3c9
  ring(t,x,z,h+.183,r,height-.19,wood?50:54,n,false,wood?3:8)
  t.tint=0x939897
  for(const lift of close?[.18,.51,.87,1]:[1])
    ring(t,x,z,h+height*lift-.048,r+.023,.079,STEEL,n)
  t.tint=wood?0xe6c69d:0xd7d7d1
  ring(t,x,z,h+height-.075,r+.122,.19,SILVER,n)
  lid(t,x,z,h+height+.11,r+.122,0,r*.225,wood?BRONZE:STONE,n)
  if(close){
    for(let i=0;i<12;i++) {
      const dx=Math.cos(i*TAU/12)*r,dz=Math.sin(i*TAU/12)*r
      beam(t,x,h+height+.135+r*.225,z,x+dx,h+height+.159,z+dz,.031,STEEL)
    }
    f.block(0,0,height+.02+r*.225,.37,.34,.225,STEEL,SILVER)
    for(const a of [-.227,.227])f.rod(a,r+.17,.19,a,r+.17,height+.61,.044,SILVER)
    for(let k=.33;k<=height+.12;k+=.353)f.rod(-.234,r+.17,k,.234,r+.17,k,.036,STEEL)
  }
  t.tint=old
}

/** Steel service crane in the parked position. Its telescoping box truss
 * retracts toward a counterweight. A paired cable supports the cradle. */
export function maintenance(f:Frame,length:number,close:boolean){
  const {t,x,z,h}=f,prev=t.tint
  const k=length/12
  const mast=1.79+.34*k
  t.tint=0xbfc9d0
  f.block(0,0,-.035,2.04,1.95,.31,STONE,STEEL)
  ring(t,x,z,h+.245,.78,.52,SILVER,close?16:10)
  lid(t,x,z,h+.765,.78,.49,.04,STEEL,close?16:10)
  ring(t,x,z,h+.795,.5,mast-.74,SILVER,close?14:10)
  f.hit(0,0,0,1.49,1.55,mast+.29)
  f.block(-.64,0,mast-.25,2.25,1.11,.5,STEEL,SILVER,1,true)
  f.block(-1.52,0,mast-.73,.94,1.32,1.13,54,STEEL,1,true)
  f.hit(-1.52,0,mast-.73,.94,1.32,1.13)
  t.tint=0xefe9dc
  const inner=length*.56
  f.block(inner*.5,0,mast-.26,inner,.62,.54,STONE,SILVER,1,true)
  f.block((length+inner)*.5,0,mast-.177,length-inner+.23,.389,.335,SILVER,SILVER,1,true)
  f.hit(length*.5,0,mast-.19,length,.52,.43)
  f.block(length,0,mast-.21,.34,1.92,.39,STEEL,STONE,1,true)
  f.block(length,0,.22,1.03,2.51,.316,SILVER,STEEL,1,true)
  f.hit(length,0,.15,1.06,2.5,.97)
  for(const sign of [-1,1]){
    const b=sign*.886
    f.rod(length,b,.44,length,b,mast,.044)
    f.rod(length+sign*.46,-1.17,1.19,length+sign*.46,1.17,1.19,.048)
    for(const a of [-.46,.46])
      f.rod(length+a,sign*1.17,.52,length+a,sign*1.17,1.2,.045)
    f.rod(length-.46,sign*1.17,1.19,length+.46,sign*1.17,1.19,.051)
    if(close){
      for(let j=0;j<5;j++){
        const a0=j*.19*inner,a1=a0+.19*inner
        f.rod(a0,.339*sign,mast+.24,a1,.339*sign,mast-.21,.058)
        f.rod(a0,.339*sign,mast-.21,a1,.339*sign,mast+.24,.057)
      }
      f.rod(0,sign*.42,mast-.84,inner*.44,sign*.31,mast-.1,.096,STEEL)
      f.rod(-1.42,sign*.48,mast+.47,inner*.85,sign*.31,mast+.31,.038)
      f.rod(length+sign*.46,-1.17,.82,length+sign*.46,1.17,.82,.043)
      f.block(length,sign*1.042,.51,.92,.228,.36,BRONZE,STONE)
    }
  }
  if(close){
    for(let i=1;i<=3;i++)f.block(inner*i/3,0,mast-.291,.148,.698,.607,STEEL,SILVER,1,true)
    f.block(length-.38,0,mast+.185,.41,.32,.18,BRONZE,96)
    f.block(-1.45,0,mast+.38,.63,.92,.214,STEEL,SILVER)
  }
  t.tint=prev
}
