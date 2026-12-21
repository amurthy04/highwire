import {type Pose,q,SIDES,smooth,suffix,v} from './pose'

// Keep the central range unchanged and ease into the joint stop without
// introducing a velocity kink as a boot passes through full extension.
function ease(value:number,limit:number){
  const start=.65*limit
  return value<start?value:start+(limit-start)*Math.tanh((value-start)/(limit-start))
}

/** Airborne foot targets are authored in the action frame while the shin
 * follows the knee plane. Limit the residual rotation in the shin frame
 * after solving the leg. A pike can otherwise turn the boot backwards. */
export function flightAnkles(p:Pose){
  for(const i of SIDES){
    const foot=p.legs.get(i)!.end
    const {x,y,z,w}=foot.local
    const length=Math.hypot(x,y,z)
    if(length<1e-7)continue
    // Rotation vectors avoid an Euler singularity as the calf sweeps
    // through horizontal. Near a half turn the two signs become ambiguous,
    // so let the toes trail the calf instead of flipping between them.
    const scale=2*Math.atan2(length,Math.abs(w))*(w<0?-1:1)/length
    const follow=smooth(0,.36,Math.abs(w))
    const flex=x*scale
    const pitch=(flex<0?-ease(-flex,.91):ease(flex,.39))*follow-.68*(1-follow)
    // Side tilt and axial twist share a much smaller range than flexion.
    const spread=Math.hypot(y/.33,z/.26)*Math.abs(scale)
    const lateral=scale*follow*(spread>0?ease(spread,1)/spread:1)
    const axis=v(pitch,y*lateral,z*lateral)
    const angle=axis.length()
    foot.bend(q().setFromAxisAngle(axis.normalize(),angle))
    const toe=p.at('toe'+suffix(i))
    toe.bend(toe.local)
  }
}
