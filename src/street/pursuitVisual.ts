import * as T from 'three'
import type { Hero } from '../hero/types'
import type { Pursuit } from './pursuit'
import { clamp, smooth } from './math'

/** The van uses the same instanced body, glazing, wheels and lamps as the
 * traffic. Only its warning bar, rescue lines and skid marks are additional. */
export class PursuitVisual {
  private bar=new T.InstancedMesh(new T.BoxGeometry(1,1,1),new T.MeshBasicMaterial(),5)
  private web=new T.InstancedMesh(new T.CylinderGeometry(1,1,1,5,1,true),new T.MeshBasicMaterial({color:0xedefef}),64)
  private skid=new T.InstancedMesh(new T.BoxGeometry(1,.008,1),new T.MeshBasicMaterial({
    color:0x0d1114,transparent:true,opacity:.49,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1
  }),96)
  private base=new T.Matrix4()
  private rot=new T.Euler()
  private m=new T.Matrix4()
  private size=new T.Vector3()
  private center=new T.Vector3()
  private delta=new T.Vector3()
  private turn=new T.Quaternion()
  private color=new T.Color()
  private up=new T.Vector3(0,1,0)
  private a=new T.Vector3()
  private b=new T.Vector3()
  private wrist=new T.Vector3()
  private last=[new T.Vector3(),new T.Vector3()]
  private hasMark=false
  private nextMark=0
  constructor(scene:T.Scene) {
    this.web.name='Rescue web tethers'
    this.bar.name='Amber emergency beacon'
    this.skid.name='Emergency braking'
    for(const mesh of [this.bar,this.web,this.skid]){
      mesh.frustumCulled=false;mesh.visible=false;mesh.count=0
      scene.add(mesh)
    }
    this.bar.setColorAt(0,this.color)
    this.bar.renderOrder=2
    this.web.renderOrder=3
    this.skid.renderOrder=-4
  }
  reset(){
    this.bar.visible=this.web.visible=this.skid.visible=false
    this.skid.count=this.nextMark=0;this.hasMark=false
  }
  private local(p:T.Vector3,x:number,y:number,z:number){
    return p.set(x,y,z).applyMatrix4(this.base)
  }
  private segment(a:T.Vector3,b:T.Vector3,r:number,grow=1){
    const d=this.delta.subVectors(b,a)
    const span=d.length()
    if(span<.01||grow<=0||r<=0)return
    this.center.copy(a).addScaledVector(d,.5*grow)
    this.turn.setFromUnitVectors(this.up,d.normalize())
    this.m.compose(this.center,this.turn,this.size.set(r,span*grow,r))
    this.web.setMatrixAt(this.web.count++,this.m)
  }
  update(run:Pursuit,hero:Hero){
    const c=run.van,v=run.view,age=run.hitAge
    this.base.makeRotationFromEuler(this.rot.set(c.pitch,c.yaw,c.roll,'YXZ')).setPosition(c.x,c.y,c.z)
    const block=(i:number,x:number,y:number,z:number,w:number,h:number,d:number,color:number,power=1)=>{
      this.m.makeScale(w,h,d).setPosition(x,y,z).premultiply(this.base)
      this.bar.setMatrixAt(i,this.m)
      this.bar.setColorAt(i,this.color.setHex(color).multiplyScalar(power))
    }
    this.bar.visible=true
    block(0,0,2.279,-.93,1.31,.082,.307,0x22282b)
    for(let i=0;i<2;i++){
      const s=i*2-1
      const on=(run.age*2.1+i*.5)%1<.37
      block(i+1,s*.412,2.373,-.93,.426,.129,.252,0xff920d,on?4.7:.48)
      block(i+3,s*.761,1.95,2.757,.24,.069,.067,0xff6207,on?4.1:.48)
    }
    this.bar.count=5;this.bar.instanceMatrix.needsUpdate=true;this.bar.instanceColor!.needsUpdate=true
    this.web.count=0
    for(let i=0;i<v.catches;i++){
      const grow=i===v.catches-1?smooth(.058,.275,age):1
      const s=i===1?-1:1
      const y=.77+i*.34
      // A separate fan of fibres remains on the rear doors after each hit.
      for(let j=-2;j<=2;j++){
        this.segment(this.local(this.a,s*.78,y,2.84),
          this.local(this.b,-s*.83,clamp(y+.34*j,.47,2.074),2.844),.015,grow)
      }
      this.segment(this.local(this.a,s*.78,y,2.84),this.local(this.b,s*1.067,y+.21,2.354),.026,grow)
      this.segment(this.local(this.a,s*1.067,y+.21,2.354),this.local(this.b,s*1.084,.403,1.71),.022,grow)
      this.segment(this.local(this.a,s*.78,y,2.84),this.local(this.b,-s*.78,2.248,2.759),.022,grow)
      this.segment(this.local(this.a,-s*.78,2.248,2.759),this.local(this.b,s*.81,2.289,-.585),.018,grow)
    }
    if(v.catches&&age<.77&&v.range<58) {
      const s=v.catches===2?-1:1
      const pull=1-smooth(.51,.77,age)
      const grow=smooth(0,.085,age)
      hero.wrist(-1,this.wrist)
      for(let i=-1;i<=1;i++) {
        const radius=(i===0?.021:.009)*pull
        const target=this.local(this.b,s*.78+i*.14,.77+.34*(v.catches-1)+i*.26,2.84)
        this.segment(this.wrist,target,radius,grow)
      }
      if(v.phase==='braking'||v.lastPerfect){
        hero.wrist(1,this.wrist)
        this.segment(this.wrist,this.local(this.b,-s*.78,1.89,2.85),.032*pull,grow)
      }
    }
    this.web.visible=this.web.count>0
    this.web.instanceMatrix.needsUpdate=true
    const braking=c.brake>.4&&c.speed>1
    if(braking){
      for(let i=0;i<2;i++){
        const p=this.local(this.a,i===0?-.79:.79,.094,1.71)
        p.y=c.y+.017
        const last=this.last[i]
        if(this.hasMark) {
          const d=this.delta.subVectors(p,last),length=d.length()
          if(length<.43)continue
          this.m.makeRotationY(Math.atan2(d.x,d.z)).scale(this.size.set(.19,1,length+.08)).setPosition(this.center.lerpVectors(last,p,.5))
          this.skid.setMatrixAt(this.nextMark++%96,this.m)
          this.skid.count=Math.min(this.nextMark,96)
          this.skid.instanceMatrix.needsUpdate=this.skid.visible=true
        }
        last.copy(p)
      }
    }
    this.hasMark=braking
  }
  dispose(){
    for(const mesh of [this.web,this.bar,this.skid]){
      mesh.removeFromParent();mesh.geometry.dispose();mesh.material.dispose();mesh.dispose()
    }
  }
}
