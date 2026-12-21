import type {Quaternion} from 'three'
import {type Pose,type Side,blend,q,smooth,v} from './pose'

type Joint=Pose['pelvis']

// Sample a point in the uncorrected blend, relative to the pelvis or
// a nearer common ancestor. The root's heading and tilt cancel out.
function trace(joint:Joint,t:number,stop?:Joint){
  const point=v().copy(joint.node.position)
  for(let j=joint.parent;j?.parent&&j!==stop;j=j.parent)
    point.applyQuaternion(blend(j.from,j.local,t)).add(j.node.position)
  return point
}

/** Dropping off a wall or reaching back for it, a glove can pass right
 * through a tucked knee even when both endpoint poses are clear. Open
 * the shoulder early enough for the whole forearm to sweep outside. */
export function recoveryArc(p:Pose,side:Side,t:number,target:Quaternion){
  const arm=p.arms.get(side)!,knee=p.legs.get(side)!.lower
  // A second change of support can leave the wrist already descending.
  // Test the early reach too, and credit any existing lateral clearance.
  const bend=(at:number)=>{
    const gap=trace(arm.end,at).sub(trace(knee,at))
    return smooth(.26,.157,gap.length())*Math.max(0,Math.min(.75,.53-3.6*side*gap.x))
  }
  const lift=Math.max(bend(.3),bend(.5))
  if(!lift)return

  // Rotate in the moving socket towards the outside of the hips. Bias
  // the axis towards mid-sweep so it stays stable at the ends of reach.
  const phase=.2+.6*t
  const socket=q()
  for(let j=arm.upper.parent;j?.parent;j=j.parent)
    socket.premultiply(blend(j.from,j.local,phase))
  const radius=trace(arm.end,phase,arm.upper.parent).sub(arm.upper.node.position)
  const axis=radius.cross(v(side,0,0).applyQuaternion(socket.invert()))
  const arc=4*t*(1-t)*(1.325-.65*t)
  if(axis.lengthSq()>.0001)target.premultiply(q().setFromAxisAngle(axis.normalize(),lift*arc))
}
