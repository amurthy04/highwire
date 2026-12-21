import {MathUtils,Vector3,type PerspectiveCamera} from 'three'
import type {MotionWorld} from '../motion'
import {facades,type Facade} from '../motion/facades'
import {sweep} from '../motion/geometry'

const {smoothstep}=MathUtils
const wanted=new Vector3(),front=new Vector3(),aim=new Vector3(),trial=new Vector3()

/** The boom clears the collision prism, but a projecting pier can still
 * fill the shot when looking along the glass. Slide the lens away from
 * the visible stone without moving the player, the web aim or steering. */
export class CameraRelief {
  private readonly walls:Facade[]=[]
  private readonly depth:number[]=[]
  private readonly offset=new Vector3()

  reset(){this.offset.set(0,0,0)}

  adjust(world:MotionWorld,cam:PerspectiveCamera,chest:Vector3,velocity:Vector3,radius:number,dt:number,instant:boolean){
    if(!world.relief){this.reset();return}
    const eye=cam.position,distance=eye.distanceTo(chest)
    const base=trial.copy(eye)
    base.y-=.82
    const count=facades(world,base,this.walls,1.35)
    if(!count&&!this.offset.lengthSq())return
    front.set(0,0,-1).applyQuaternion(cam.quaternion)
    const speed=velocity.dot(front)
    wanted.set(0,0,0)
    for(let i=0;i<count;i++){
      const {normal,gap}=this.walls[i]
      // A patch reaches 1.5 m along the wall. Overlap two samples down
      // a grazing sight line so an isolated pillar enters the calculation
      // before it can pass between the camera and a trailing boot.
      const sample=(reach:number)=>{
        base.lerpVectors(eye,chest,reach/distance)
        base.y-=.82
        const d=gap+normal.dot(base)-normal.dot(eye)
        return world.relief?.(base,normal,d)?.maximum??0
      }
      let depth=sample(Math.min(1,distance*.5))
      if(depth<.24&&distance>2.5&&Math.abs(normal.dot(front))<.7){
        depth=Math.max(depth,sample(Math.min(3.85,distance)))
        // At full speed the suit can cross a whole patch in two frames.
        if(depth<.24&&speed>38)depth=Math.max(depth,sample(distance+Math.min(2.3,.035*speed)))
      }
      this.depth[i]=depth
    }
    for(let i=0;i<count;i++){
      if(!this.depth[i])continue
      const {normal,gap}=this.walls[i]
      const clear=gap-this.depth[i]
      const grazing=1-smoothstep(Math.abs(normal.dot(front)),.25,.7)
      // Ease into the clearance band before the near plane reaches it.
      const need=radius+.45*grazing*smoothstep(this.depth[i],.05,.24)-clear
      let push=need>.34?need:Math.max(0,need+.34)**2/1.36
      // Two opposing walls can request more space than the alley has.
      // Stop at the middle of the usable gap in that case.
      for(let j=0;j<count;j++)if(normal.dot(this.walls[j].normal)<-.92)
        push=Math.min(push,.5*(this.walls[j].gap-this.depth[j]-clear))
      if(push>0)wanted.addScaledVector(normal,push)
    }
    const shift=this.offset,limit=Math.min(.82,distance*.2)
    wanted.clampLength(0,limit)
    if(instant)shift.copy(wanted)
    else {
      const entering=wanted.lengthSq()>shift.lengthSq()
      const rate=Math.min(entering?6.8:3.6,1.65*distance)
      wanted.sub(shift).multiplyScalar(1-Math.exp(-(entering?42:18)*dt))
      shift.add(wanted.clampLength(0,rate*dt)).clampLength(0,limit)
    }
    if(shift.lengthSq()<1e-8){this.reset();return}

    // A change of shoulder or an alley exit can aim the residual shift
    // straight at another wall. Preserve the original clear ray as fallback.
    for(let i=0;i<count;i++){
      const {normal,gap}=this.walls[i],into=-normal.dot(shift)
      if(into>0)shift.multiplyScalar(MathUtils.clamp((gap-this.depth[i]-radius)/into,0,1))
    }
    const near=world.query(chest.x,chest.z,distance+shift.length()+radius)
    const hit=sweep(near,eye,trial.copy(eye).add(shift),radius)
    if(hit)shift.multiplyScalar(hit.t)
    const free=(scale:number)=>{
      trial.copy(eye).addScaledVector(shift,scale)
      return trial.y>=world.floor(trial.x,trial.z)+.225&&!sweep(near,chest,trial,radius)
    }
    if(!free(1)){
      let scale=0
      for(let step=.5;step>.02;step*=.5)if(free(scale+step))scale+=step
      shift.multiplyScalar(scale)
    }
    // Keep the old sight line at the subject's depth and preserve the
    // player's bank setting. Fade out recentering near a vertical view,
    // where a small shoulder shift could otherwise spin the horizon.
    aim.copy(front).multiplyScalar(distance).sub(shift)
    const turn=Math.atan2(front.x*aim.z-front.z*aim.x,front.x*aim.x+front.z*aim.z)
    const pitch=Math.atan2(aim.y,Math.hypot(aim.x,aim.z))
    const weight=smoothstep(Math.hypot(front.x,front.z),.22,.54)
    const view=cam.rotation
    view.set(MathUtils.lerp(view.x,pitch,weight),view.y-turn*weight,view.z)
    eye.add(shift)
  }
}
