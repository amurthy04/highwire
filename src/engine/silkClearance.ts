import type { Vector3 } from 'three'
import type { MotionBuilding, MotionWorld } from '../motion'
import { baseOf } from '../motion/roof'

/** Conservative horizontal clearance of a chord centred at (x,z) with
 * half-vector (hx,hz). Each edge separates the midpoint from its nearest
 * point on that edge. Project the whole chord onto that separating axis.
 * A courtyard uses the same even/odd rule as the collision mesh. */
function gapSquared(b:MotionBuilding,x:number,z:number,hx:number,hz:number){
  const p=b.points
  let best=Infinity,inside=false
  for(let start=0,ring=0;start<p.length;ring++){
    const end=b.holes?.[ring]===undefined?p.length:2*b.holes[ring]
    for(let i=start,j=end-2;i<end;j=i,i+=2){
      const dx=x-p[j],dz=z-p[j+1],ex=p[i]-p[j],ez=p[i+1]-p[j+1]
      if((p[j+1]>z)!==(p[i+1]>z)&&dx<dz*ex/ez)inside=!inside
      const len2=ex*ex+ez*ez
      if(len2<1e-12)continue
      const t=Math.max(0,Math.min(1,(dx*ex+dz*ez)/len2))
      const nx=dx-t*ex,nz=dz-t*ez,d2=nx*nx+nz*nz
      const gap=d2-Math.abs(nx*hx+nz*hz)
      if(gap<=0)return 0
      best=Math.min(best,gap*gap/d2)
    }
    start=end
  }
  return inside?0:best
}

/** Bound the moving coils locally. The straight line has already been
 * routed around any obstructions. Interpolating the smaller clearance at
 * each shared endpoint keeps the whole curve inside the available space.
 * Use a few metres of the spatial grid at a time, independent of how many
 * vertices are needed to draw the braid. */
export class SilkClearance {
  private room=new Float32Array(49)
  private scale=0
  measure(world:MotionWorld,hand:Vector3,pivot:Vector3,length:number,radius:number){
    const count=Math.min(48,Math.ceil(length/.75))
    this.scale=count/length
    const hx=.5*(pivot.x-hand.x)/count,hy=.5*(pivot.y-hand.y)/count,hz=.5*(pivot.z-hand.z)/count
    const reach=Math.hypot(hx,hz)
    let limited=false
    this.room[0]=radius
    for(let start=0;start<count;start+=4){
      const end=Math.min(count,start+4),mid=start+end
      const nearby=world.query(hand.x+hx*mid,hand.z+hz*mid,reach*(end-start)+radius)
      for(let i=start;i<end;i++){
        const t=2*i+1,x=hand.x+hx*t,y=hand.y+hy*t,z=hand.z+hz*t
        let room=radius
        for(const b of nearby){
          const vertical=Math.max(0,Math.max(y-b.height,baseOf(b)-y)-Math.abs(hy))
          if(vertical>=room)continue
          const gap=vertical*vertical+gapSquared(b,x,z,hx,hz)
          if(gap>=room*room)continue
          room=Math.sqrt(gap)
          limited=true
          if(!room)break
        }
        this.room[i]=Math.min(this.room[i],room)
        this.room[i+1]=room
      }
    }
    return limited
  }
  confine(offset:Vector3,metres:number){
    const x=metres*this.scale,i=Math.floor(x),t=x-i
    const r=Math.max(0,this.room[i]+(this.room[i+1]-this.room[i])*t-.012)
    const d=offset.lengthSq()
    if(d>r*r)offset.multiplyScalar(r/Math.sqrt(d))
  }
}
