import type {Quaternion, Vector3} from 'three'
import {facades, type Facade} from '../motion/facades'
import type {HeroState} from './approach'
import {compose, inverse, rotated, smooth, turn, v, type Side} from './pose'

/** Pull the near leg into the slipstream before a glancing pass. A foot
 * swept ahead of the hips can reach a window long before the chest does.
 * Read the actual wall in the facing frame, independent of the web hand.
 * Keep the response per leg so an outside corner doesn't swap them. */
export class Skim {
  private readonly walls:Facade[]=[]
  private readonly weight=[0,0]
  private readonly velocity=[0,0]
  /** Positive when the body is passing to the right, in its facing frame. */
  post=0
  private turnRate=0
  advance(s:HeroState,heading:number,dt:number){
    const speed=Math.hypot(s.vel.x,s.vel.z)
    const {world}=s
    // A bank around a pole leads the boot by roughly a shoulder width.
    // Transfer load into the waist before it reaches the knee. The camera
    // and the actor don't necessarily face along the direction of travel.
    const align=speed>.001?(s.vel.x*Math.sin(heading)-s.vel.z*Math.cos(heading))/speed:0
    const aim=s.mode==='swing'&&s.anchors.length===1?(s.streetBank??0)*align:0
    if(dt===0||s.mode!=='swing'){
      this.post=aim
      this.turnRate=0
    }else if(aim||this.post||this.turnRate){
      const x=this.post-aim,w=Math.abs(aim)>Math.abs(this.post)?29:18
      const slope=this.turnRate+w*x,f=Math.exp(-w*dt)
      this.post=aim+(x+slope*dt)*f
      this.turnRate=(this.turnRate-w*slope*dt)*f
      if(!aim&&Math.abs(this.post)<.0001&&Math.abs(this.turnRate)<.002)this.post=this.turnRate=0
    }
    // A narrow pole passes in a few frames. Bring the knee inward
    // partway without interrupting its fore-and-aft travel under load.
    const fold=.48*this.post+.13*aim
    let left=Math.max(0,fold),right=Math.max(0,-fold)
    if(world&&s.mode==='swing'&&s.anchors.length===1&&speed>6){
      const cs=Math.cos(heading),sn=Math.sin(heading)
      const look=.158
      const count=facades(world,s.pos,this.walls,1.21+Math.min(4.35,speed*look))
      for(let i=0;i<count;i++){
        const {normal:n,gap,bottom,top}=this.walls[i]
        const closing=Math.max(0,-s.vel.dot(n))
        const travel=Math.min(4.35,look*closing)
        const side=n.x*cs+n.z*sn
        const time=closing>.1?Math.min(look,Math.max(0,gap-.46)/closing):0
        const y=s.vel.y*time
        const chance=smooth(1.21,.49,gap-travel)*smooth(.44,.86,Math.abs(side))*
          smooth(.08,.69,top-y)*smooth(1.42,.81,bottom-y)*smooth(6,15,speed)
        if(side>0)left=Math.max(left,chance)
        else right=Math.max(right,chance)
      }
    }
    for(let i=0;i<2;i++){
      const goal=i===0?left:right
      if(dt===0||s.mode!=='swing'){
        this.weight[i]=goal
        this.velocity[i]=0
        continue
      }
      if(!goal&&this.weight[i]<.0001&&Math.abs(this.velocity[i])<.001)continue
      // Closed form critical damping. Release more slowly than the tuck,
      // otherwise the heel kicks back out as soon as it passes a mullion.
      const x=this.weight[i]-goal, w=x<0?29:16
      const slope=this.velocity[i]+w*x,falloff=Math.exp(-w*dt)
      this.weight[i]=goal+(x+slope*dt)*falloff
      this.velocity[i]=(this.velocity[i]-w*slope*dt)*falloff
    }
  }
  gather(side:Side,body:Quaternion,ankle:Vector3,pole:Vector3,foot:Quaternion,allow:number){
    const amount=Math.min(1,Math.max(0,this.weight[side===1?1:0]))*allow
    if(amount<.001)return
    const local=inverse(body)
    // Fold the shin back and point the toes down. The protected knee
    // stays in front of its hip, with room for the other leg to pass.
    const incoming=rotated(ankle,body)
    const lift=smooth(-.69,-.045,incoming.y)
    const tucked=v(side*(.127+.018*lift),-.649+.246*lift,.193+.165*incoming.z-.136*lift)
    ankle.lerp(rotated(tucked,local),amount)
    pole.lerp(rotated(v(.037*side,.111,-1),local),amount)
    foot.slerp(compose(local,turn(1.055+.118*lift,-.066*side,.06*side)),amount)
  }
}
