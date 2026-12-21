import type {MotionState} from '../motion'
import {type Pose, SIDES, TAU, compose, mix, pulse, saturate, smooth, turn, v} from './pose'

/** Direction from pelvis to mask in the detached armature, including
 * the current joint blend. A flip lets the shoulders bank independently.
 * For a side roll that bank is part of the requested revolution. */
export function trunkAxis(p:Pose,s:MotionState){
  const head=p.head.node.matrixWorld.elements,hips=p.pelvis.node.matrixWorld.elements
  const roll=s.trickAxis==='left'||s.trickAxis==='right'
  return v(roll?head[12]-hips[12]:0,head[13]-hips[13],head[14]-hips[14]).normalize()
}

/** Fraction of the primary spin. The angular speed grows with the
 * tuck and eases as the limbs open for landing. A layout's larger
 * moment of inertia produces a flatter speed curve. */
export function turnFraction(s:MotionState){
  const kind=s.trickForm
  const weight=saturate((s.phase-.016)/.955)
  const rate=kind==='layout'||kind==='star'?.54:kind==='twist'?.64:.81
  return weight-rate*Math.sin(TAU*weight)/TAU
}

/**
 * The centre of mass stays on the ballistic trajectory. The pelvis moves
 * oppositely to the arms and legs as they fold in. The full revolution
 * lives separately from the pose transition, so a change of release pose
 * can never make the shortest-path quaternion blend reverse a spin.
 */
export function tumble(p:Pose,s:MotionState) {
  const t=s.phase
  const kind=s.trickForm??'tuck'
  const axis=s.trickAxis
  const side=s.trickSpin??0
  const roll=axis==='left'?-1:axis==='right'?1:0
  const pitch=axis==='forward'?1:axis==='back'?-1:0
  const loose=kind==='layout'||kind==='star'
  const pike=kind==='pike'
  const twist=kind==='twist'
  const rotation=TAU*turnFraction(s)
  const coiling=twist?TAU*smooth(.105,.891,t):0
  const envelope=pulse(.015,.442,.953,t)
  const load=smooth(.021,.238,t)*smooth(.918,.66,t)
  const extend=pulse(.53,.802,.992,t)
  const prep=pulse(0,.166,.46,t)
  const spot=pulse(.52,.832,.974,t)
  // The landing of move N and the takeoff of N+1 share one asymmetric
  // silhouette. Keep passing the lead from one knee to the next even
  // when the player changes the spin axis in the middle of a combo.
  const transfer=(1-smooth(.006,.236,t))+smooth(.726,.994,t)
  const support=(((s.trickChain??1)%2?1:-1)*(t<.5?1:-1))
  const inside=roll||side||((s.trickChain??1)%2?1:-1)
  const spin=twist?
    compose(turn(pitch*rotation),turn(0,side*coiling)):
    turn(pitch*rotation,0,roll*rotation)
  const contraction=pike?.63:loose?.12:twist?.45:roll?.34:1
  const fold=contraction*load
  const sweep=twist?side*Math.sin(TAU*t)*load:0
  const counter=roll?roll*.18:twist?side*.21:0
  const hips=turn(.091+.231*fold-(loose?.24:0)*load,.093*sweep,.08*roll*load)
  const chest=turn(.18+.642*fold-(loose?.31:0)*load+.083*prep,
    -.14*inside*prep+counter*envelope+.22*sweep,-.127*roll*load)
  const chin=.07+.73*fold+.24*pitch*prep-.31*spot
  const head=turn(chin,.36*side*envelope+.235*roll*prep,-.078*roll*load)
  hips.slerp(turn(.095,.194*support,-.117*support),transfer)
  chest.slerp(turn(.216,-.396*support,.137*support),transfer)
  head.slerp(turn(-.165,.204*support,-.053*support),transfer)
  // Shape for the transition gets applied by Player before the rotation.
  p.body(v(.032*roll*envelope,1.005-.095*fold+.041*extend,-.017*load),spin,hips,chest,head)
  for(const i of SIDES){
    const leading=i===inside
    const f=pulse(.025,leading?.371:.484,.957,t)
    const stagger=(leading?1:-1)*f
    let y=-.793+.505*fold+.123*stagger
    let z=-.151-.266*fold-.143*stagger
    let x=.174+.042*fold+.128*extend
    let foot=.49+.428*f
    if(pike){
      y=-.77+.758*load+.063*stagger
      z=-.18-.652*load-.036*stagger
      x=.18-.072*load+.097*extend
    }else if(kind==='layout'){
      y=-.778+.158*f+.129*stagger
      z=-.136+.478*f-.189*stagger
      x=.183+.09*f
    }else if(kind==='star'){
      y=-.776+.581*f+.13*stagger
      z=-.16-.167*stagger
      x=.19+.589*f
      foot=.52+.317*stagger
    }else if(twist||roll){
      x=.197-.091*load+.162*extend
      y=-.761+.203*load+.185*stagger
      z=-.155-.366*stagger+.132*load
    }
    const raised=support===i
    const ankle=v(i*x,y,z).lerp(raised?v(.237*i,-.522,-.308):v(.193*i,-.785,.268),transfer)
    p.leg(i,ankle,v(i*(.362+.47*f*(kind==='star'?1:0)),.126,-1),
      turn(mix(foot,raised?.42:.876,transfer),.062*i))

    // Sweep around the shoulder in the chest frame. A straight path from
    // the crossed grip to the trailing hand cuts through the ribs and can
    // reverse the elbow plane just as the hands open for the next trick.
    const lag=pulse(.014,leading?.389:.483,.984,t)
    const backhand=twist||roll
    const gather=smooth(.013,leading?.324:.391,t)*smooth(.987,leading?.572:.653,t)
    let elevation=1.39+.112*stagger+.08*spot
    let azimuth=.47+.12*lag-.16*extend
    let bend=1.79+.14*stagger-.21*extend
    let swivel=1.17+.12*stagger
    if(loose){
      elevation=2.41+.276*lag+.113*stagger
      azimuth=.26-.21*stagger
      bend=.57-.29*lag
      swivel=1.54
    }else if(pike){
      elevation=1.61+.167*stagger
      azimuth=.47+.22*lag
      bend=1.21+.12*stagger
      swivel=1.16
    }else if(backhand){
      elevation=1.45+.53*stagger
      azimuth=1.03+.113*stagger
      bend=1.46+.162*stagger
      swivel=1.49-.23*stagger
    }
    elevation=mix(raised?.863:1.64,elevation,gather)
    azimuth=mix(raised?-.83:1.13,azimuth,gather)
    bend=mix(raised?.367:1.49,bend,gather)
    swivel=mix(raised?2.12:.926,swivel,gather)
    // The two tangents to the upper arm span the elbow's bend plane.
    // Rotate in that plane before applying the actual elbow flexion.
    const ca=Math.cos(elevation),sa=Math.sin(elevation)
    const cb=Math.cos(azimuth),sb=Math.sin(azimuth)
    const upper=v(i*sa*cb,-ca,-sa*sb)
    const fore=v(i*ca*cb,sa,-ca*sb).multiplyScalar(Math.cos(swivel))
      .addScaledVector(v(-i*sb,0,-cb),Math.sin(swivel))
      .multiplyScalar(Math.sin(bend)).addScaledVector(upper,Math.cos(bend))
    upper.applyQuaternion(p.chest.rotation)
    fore.applyQuaternion(p.chest.rotation)
    const protract=mix(.14*fold+(backhand?.123*load:0),raised?-.124:.164,transfer)
    const lift=mix(.092+.145*(loose?lag:prep),raised?-.081:.115,transfer)
    const arm=p.arms.get(i)!
    const wrist=v().copy(p.shoulder(i,protract,lift)).addScaledVector(upper,arm.a).addScaledVector(fore,arm.b)
    p.arm(i,wrist,upper,{
      grip:'open',gripFrom:'relax',gripProgress:1-.79*fold,protract,lift,
      roll:i*(.33*stagger+.103*lag),fingerLag:.13
    })
  }
}
