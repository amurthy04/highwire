import {DataTexture,FloatType,RGBAFormat,Vector3,Vector4} from 'three'
import {clamp,key2,smooth} from './math'
import type {Tree} from './planting'
import type {V3} from './sculpt'

/** The primary and secondary leaf clusters are carried by one fork.
 * Anchor and sample positions are in the same local space as arbor.ts. */
export interface Fork {
  base:V3;elbow:V3;tip:V3;second:V3;radius:number
}

/** Strongest contact during the current frame. Depth is positive in
 * foliage, negative in the air ahead of an approaching shoulder. */
export interface Brush {
  id:number;strength:number;x:number;y:number;z:number;depth:number;elapsed:number
}

// A broadleaf has 21 forks, a conifer has 42 whorled arms and a tip.
export const BRANCH_ROWS=8
const width=43
const fract=(x:number)=>x-Math.floor(x)
class Joint {
  readonly base=new Vector3()
  readonly elbow=new Vector3()
  readonly tip=new Vector3()
  readonly second=new Vector3()
  readonly angle=new Vector3()
  readonly rate=new Vector3()
  radius=0
}
class Crown {
  tree?:Tree
  readonly joints=Array.from({length:width},()=>new Joint())
  count=0
  quiet=0
  c=1
  s=0
  id=0
  load(t:Tree,source:Fork[]){
    this.tree=t
    this.count=source.length
    this.c=Math.cos(t.turn);this.s=Math.sin(t.turn)
    this.id=key2(Math.round(t.x*10),Math.round(t.z*10))
    // Match crownForm in the colour and depth passes. Work relative to
    // the root so sub-metre twigs keep their precision on distant tiles.
    const size=t.size,m=smooth(.67,1.18,size),grown=smooth(.30,.58,size)
    const spread=grown*(-.11+.36*fract(t.x*.371+t.z*.292)+.19*m)
    const rise=grown*(-.10+.23*fract(t.x*.183+t.z*.439)+.18*m)
    const place=(out:Vector3,[x,y,z]:V3)=>{
      const high=smooth(1.8,4.7,y)
      const r=size*(1+high*spread)
      out.set(x*r,size*(y+high*(y-1.8)*rise*1.22),z*r)
    }
    for(let i=0;i<this.count;i++){
      const joint=this.joints[i],f=source[i]
      place(joint.base,f.base);place(joint.elbow,f.elbow)
      place(joint.tip,f.tip);place(joint.second,f.second)
      joint.radius=f.radius*size*(1+spread)
      joint.angle.set(0,0,0);joint.rate.set(0,0,0)
    }
  }
}

/** Short, independent angular impulses at the actual branches. Only
 * recently disturbed trees occupy a palette row. A row follows its tree
 * through instancing sorts and LOD changes, including the depth pass. */
export class BranchMotion {
  readonly profiles:Fork[][]=Array.from({length:5},()=>[])
  readonly brush:Brush={id:0,strength:0,x:0,y:0,z:0,depth:0,elapsed:0}
  private readonly rows=Array.from({length:BRANCH_ROWS},()=>new Crown())
  private readonly angles=new Float32Array(width*BRANCH_ROWS*4)
  private readonly pose=new DataTexture(this.angles,width,BRANCH_ROWS,RGBAFormat,FloatType)
  readonly uniforms={
    branchPose:{value:this.pose},
    branchRoots:{value:Array.from({length:BRANCH_ROWS},()=>new Vector4())},
    branchCount:{value:0},
  }
  private readonly previous=new Vector3()
  private readonly step=new Vector3()
  private readonly chest=new Vector3()
  private readonly flow=new Vector3()
  private readonly nearest=new Vector3()
  private readonly arm=new Vector3()
  private readonly impulse=new Vector3()
  private started=false
  constructor(){this.pose.needsUpdate=true}

  /** Closest contact on a tapered branch, weighted for the longer
   * vertical axis of the body. A radius at the tips includes the leaves. */
  private sample(a:Vector3,b:Vector3,radius:number,best:number){
    const p=this.chest,x=b.x-a.x,y=b.y-a.y,z=b.z-a.z
    const f=clamp(((p.x-a.x)*x+.4*(p.y-a.y)*y+(p.z-a.z)*z)/
      Math.max(.0001,x*x+.4*y*y+z*z))
    const u=a.x+f*x,v=a.y+f*y,w=a.z+f*z
    const d=.49+radius*f-Math.sqrt((u-p.x)**2+.4*(v-p.y)**2+(w-p.z)**2)
    if(d<=best)return best
    this.nearest.set(u,v,w)
    return d
  }

  private stepCrown(crown:Crown,dt:number,speed:number){
    const t=crown.tree!
    const active=speed>1.2
    const passes=active?Math.max(1,Math.ceil(dt*Math.max(100,speed/.4)-1e-8)):1
    const h=dt/passes
    const u=(this.previous.x-t.x)*crown.c-(this.previous.z-t.z)*crown.s
    const w=(this.previous.z-t.z)*crown.c+(this.previous.x-t.x)*crown.s
    const y=this.previous.y+1.05-t.y
    const dx=this.step.x*crown.c-this.step.z*crown.s,dz=this.step.z*crown.c+this.step.x*crown.s
    if(active)this.flow.set(dx,this.step.y,dz).normalize()
    // Closed form damped oscillator with the gust impulse centred in
    // each slice. A passing body pushes first, then the crown springs
    // through its rest angle once or twice before settling.
    const frequency=15/Math.sqrt(clamp(t.size,.59,1.37)),loss=5.8
    const decay=Math.exp(-loss*h),s=decay*Math.sin(frequency*h)/frequency,c=decay*Math.cos(frequency*h)
    const drag=(frequency*frequency+loss*loss)*s
    for(let n=0;n<passes;n++){
      const f=(n+.5)/passes
      this.chest.set(u+dx*f,y+this.step.y*f,w+dz*f)
      for(let i=0;i<crown.count;i++){
        const joint=crown.joints[i],angle=joint.angle,rate=joint.rate
        const force=this.impulse.set(0,0,0)
        if(active){
          let depth=this.sample(joint.base,joint.elbow,.064,-1.08)
          depth=this.sample(joint.elbow,joint.tip,joint.radius,depth)
          if(joint.tip.distanceToSquared(joint.second)>.001)
            depth=this.sample(joint.elbow,joint.second,joint.radius*.87,depth)
          if(depth> -1.08){
            const arm=this.arm.subVectors(this.nearest,joint.base)
            const lever=arm.length()
            const pressure=smooth(-1.08,.42,depth)*smooth(1.2,24,speed)*smooth(.04,.56,lever)
            if(pressure>0){
              // Part around the body while sharing its downstream rush.
              force.subVectors(this.nearest,this.chest).clampLength(0,.62)
              force.addScaledVector(this.flow,.74).crossVectors(arm,force)
              force.multiplyScalar(pressure*Math.min(54,speed)*h/Math.max(.36,lever))
              crown.quiet=0
              if(pressure>this.brush.strength){
                const b=this.brush,q=this.nearest
                b.strength=pressure;b.id=crown.id;b.depth=depth;b.elapsed=(1-f)*dt
                b.x=t.x+crown.c*q.x+crown.s*q.z
                b.y=t.y+q.y
                b.z=t.z+crown.c*q.z-crown.s*q.x
              }
            }
          }
        }
        if(!force.lengthSq()&&!angle.lengthSq()&&!rate.lengthSq())continue
        rate.add(force)
        this.arm.copy(angle)
        angle.multiplyScalar(c+loss*s).addScaledVector(rate,s)
        rate.multiplyScalar(c-loss*s).addScaledVector(this.arm,-drag).add(force)
      }
    }
  }

  update(dt:number,feet:Vector3|undefined,trees:readonly Tree[]){
    this.brush.strength=0
    if(feet&&this.started&&dt===0&&this.previous.equals(feet))return
    const distance=feet?this.step.subVectors(feet,this.previous).length():0
    // Ignore discontinuities, including the staging frame of fast travel.
    if(!this.started||!feet||!(dt>0&&dt<=.18)||distance>Math.min(14,.3+116*dt)){
      this.started=!!feet
      if(feet)this.previous.copy(feet)
      for(const row of this.rows)row.tree=undefined
      this.uniforms.branchCount.value=0
      return
    }
    const speed=distance/dt
    for(const row of this.rows)row.quiet+=dt
    if(speed>1.2)for(const t of trees){
      if(t.size<.3||Math.abs(t.y+5.6*t.size-feet.y-1)>6.2*t.size+2+distance||
         (t.x-feet.x)**2+(t.z-feet.z)**2>(6.3*t.size+2+distance)**2)continue
      if(this.rows.some(row=>row.tree===t))continue
      const row=this.rows.find(row=>!row.tree)
      if(!row)break
      row.load(t,this.profiles[t.profile])
      row.quiet=2
      this.stepCrown(row,dt,speed)
      if(row.quiet>1)row.tree=undefined
    }
    let count=0
    for(let j=0;j<this.rows.length;j++){
      const row=this.rows[j],t=row.tree
      if(!t)continue
      if(row.quiet>0)this.stepCrown(row,dt,speed)
      if(row.quiet>1.25){row.tree=undefined;continue}
      this.uniforms.branchRoots.value[count++].set(t.x,t.y,t.z,j)
      for(let i=0;i<row.count;i++){
        const {angle,rate}=row.joints[i]
        const k=4*(width*j+i)
        // Saturate by angle, never by axis. The shoulders can bend a
        // living fork a few degrees without stretching its wood.
        const factor=.19/Math.sqrt(.19**2+angle.lengthSq())
        this.angles[k]=angle.x*factor
        this.angles[k+1]=angle.y*factor
        this.angles[k+2]=angle.z*factor
        this.angles[k+3]=clamp(5*angle.length()+.21*rate.length())
      }
    }
    this.uniforms.branchCount.value=count
    if(count)this.pose.needsUpdate=true
    this.previous.copy(feet)
  }
  dispose(){this.pose.dispose()}
}
