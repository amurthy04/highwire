import { Euler, Matrix4, Quaternion, Vector3 } from 'three'
import type { Bone, Skeleton } from 'three'

export type Side = -1 | 1
export const SIDES = [-1,1] as const
export const PI = Math.PI, TAU = 2*PI
export const saturate = (n:number) => Math.max(0, Math.min(1, n))
export const mix = (a:number,b:number,t:number) => a+(b-a)*t
export const smooth = (a:number,b:number,x:number) => {
  const t=saturate((x-a)/(b-a))
  return t*t*(3-2*t)
}
export const pulse = (start:number, peak:number, end:number, t:number) =>
  smooth(start,peak,t)*smooth(end,peak,t)
export const suffix = (s:Side) => s===1?'_R':'_L'
/** Bore centre in wrist-bone coordinates. The fitted outlet sits 16.4 mm
 * along the hand, 35.3 mm palmward and 9.1 mm toward the thumb. */
export function webSocket(side:Side,out:Vector3) { return out.set(-.024145*side,-.026093,-.018204) }
export const gripContact=.39

// Temporary math values are scoped to one pose evaluation. Persistent state
// (joint transforms, render nodes and the animator) always copies its inputs.
const vectors:Vector3[]=[]
const quats:Quaternion[]=[]
let vi=0,qi=0
export function resetScratch(){vi=qi=0}
export function v(x=0,y=0,z=0){
  const i=vi++
  return (vectors[i]??=new Vector3()).set(x,y,z)
}
export function q(){
  const i=qi++
  return (quats[i]??=new Quaternion()).identity()
}
const basisMatrix=new Matrix4()
const angles=new Euler()

/** Angles relative to facing north. Positive pitch looks down. */
export function turn(pitch=0,yaw=0,bank=0) {
  return q().setFromEuler(angles.set(-pitch,-yaw,-bank,'YXZ'))
}
export function compose(a:Quaternion,b:Quaternion){return q().multiplyQuaternions(a,b)}
export function inverse(a:Quaternion){return q().copy(a).invert()}
export function blend(a:Quaternion,b:Quaternion,t:number){return q().slerpQuaternions(a,b,t)}
export function rotated(p:Vector3,r:Quaternion){return v().copy(p).applyQuaternion(r)}
export function sub(a:Vector3,b:Vector3){return v().subVectors(a,b)}

function basis(dir:Vector3,normal:Vector3) {
  const x=v().copy(dir).normalize()
  const z=v().crossVectors(x,normal)
  if(z.lengthSq()<1e-9)z.crossVectors(x,Math.abs(x.y)<.95?v(0,1,0):v(1,0,0))
  z.normalize()
  const y=v().crossVectors(z,x)
  return q().setFromRotationMatrix(basisMatrix.makeBasis(x,y,z))
}

class Joint {
  readonly rest = new Vector3()
  readonly position = new Vector3()
  readonly rotation = new Quaternion()
  readonly local = new Quaternion()
  readonly from = new Quaternion()
  constructor(readonly node:Bone,readonly parent?:Joint) {
    this.rest.copy(node.position)
    if(parent)this.rest.add(parent.rest)
  }
  point() {
    if(this.parent)this.position.copy(this.node.position).applyQuaternion(this.parent.rotation).add(this.parent.position)
    else this.position.set(0,0,0)
    return this.position
  }
  aim(orientation:Quaternion) {
    this.point()
    this.rotation.copy(orientation)
    if(this.parent)this.local.copy(this.parent.rotation).invert().multiply(orientation)
    else this.local.copy(orientation)
    return this
  }
  bend(rotation:Quaternion){
    this.point()
    this.local.copy(rotation)
    if(this.parent)this.rotation.multiplyQuaternions(this.parent.rotation,rotation)
    else this.rotation.copy(rotation)
    return this
  }
}

/**
 * Two-segment inverse kinematics with an explicit elbow/knee plane.
 * The bind plane is derived from the actual limb, preserving the slight
 * A-pose bend and the different twist bases of the two arms and legs.
 */
class Limb {
  readonly a:number
  readonly b:number
  readonly upperInv = new Quaternion()
  readonly lowerInv = new Quaternion()
  constructor(readonly upper:Joint,readonly lower:Joint,readonly end:Joint,readonly twist?:Joint) {
    const d1=sub(lower.rest,upper.rest),d2=sub(end.rest,lower.rest)
    this.a=d1.length();this.b=d2.length()
    const normal=v().crossVectors(d1,d2).normalize()
    this.upperInv.copy(basis(d1,normal)).invert()
    this.lowerInv.copy(basis(d2,normal)).invert()
  }
  reach(target:Vector3,pole:Vector3,contactY?:number) {
    const d=sub(target,this.upper.point())
    if(d.lengthSq()<1e-6)d.set(0,-.01,0)
    const limit=this.a+this.b-.0015
    const distance=Math.max(Math.abs(this.a-this.b)+.016,d.length())
    // Ease into full extension, keeping continuous angular velocity as the
    // knee or elbow passes from a free reach into a taut line.
    const softness=.012
    const r=distance<limit-softness?distance:limit-
      Math.max(0,limit+softness-distance)**2/(4*softness)
    d.normalize()
    const e=v().copy(pole).addScaledVector(d,-pole.dot(d))
    if(e.lengthSq()<.0001) {
      e.copy(Math.abs(d.z)<.90?v(0,0,-1):v(0,-1,0))
      e.addScaledVector(d,-d.dot(e))
    }
    e.normalize()
    const axial=(this.a*this.a-this.b*this.b+r*r)/(2*r)
    const radial=Math.sqrt(Math.max(.000001,this.a*this.a-axial*axial))
    if(contactY!==undefined){
      // The two bone lengths constrain the knee to a circle. Intersect that
      // circle with the horizontal support plane, retaining the pole side.
      const lateral=v().set(-d.z,0,d.x).normalize()
      const vertical=v().crossVectors(lateral,d)
      if(vertical.y>1e-6){
        const t=(contactY-this.upper.position.y-axial*d.y)/(radial*vertical.y)
        const rise=Math.max(-1,Math.min(1,t))
        const advance=(e.dot(lateral)<0?-1:1)*Math.sqrt(1-rise*rise)
        e.copy(vertical).multiplyScalar(rise).addScaledVector(lateral,advance)
      }
    }
    const u=v().copy(d).multiplyScalar(axial).addScaledVector(e,radial)
    const l=v().copy(d).multiplyScalar(r).sub(u)
    const normal=v().crossVectors(e,d).normalize()
    this.upper.aim(compose(basis(u,normal),this.upperInv))
    this.lower.aim(compose(basis(l,normal),this.lowerInv))
    this.twist?.aim(this.lower.rotation)
    this.end.aim(this.lower.rotation)
    return l.normalize()
  }
}

type Grip = 'rest'|'open'|'relax'|'cast'|'hold'|'grasp'|'fist'|'peace'|'brace'
const grips:Record<Grip,readonly number[]>={
  rest:[.20,.185,.238,.306,.356],
  open:[.16,.11,.09,.13,.16],
  relax:[.28,.29,.38,.46,.51],
  hold:[.76,.70,.78,.78,.76],
  grasp:[.86,.856,.912,.909,.884],
  fist:[.93,.94,.95,.94,.91],
  cast:[.00,.03,.94,.95,.045],
  peace:[.40,.01,.01,.95,.95],
  brace:[.08,0,.015,.035,.065]
}
// Fine MCP angles fitted to the lengths and individual pad thicknesses of
// the skinned glove. Fingers carry pressure in a shallow arch over the palm.
const contactFlexion=[.124,-.001,-.100,-.032,.150] as const
const contactSpread=[0,-.190,-.017,.018,.235] as const

export interface ArmStyle {
  grip?: Grip
  /** Bend the glove back to clear the firing line until the hook catches. */
  castExtension?: number
  gripFrom?: Grip
  gripProgress?: number
  /** Stagger the knuckles and finger joints during an unweighted release. */
  fingerLag?: number
  /** A deliberate rotation about the forearm overrides automatic pronation. */
  roll?:number
  /** Blend toward a prescribed roll as the arm crosses its natural plane. */
  rollWeight?:number
  /** Desired back-of-hand normal in the local pose frame. */
  back?: Vector3
  /** Hand direction, defaults to the forearm direction. */
  fingers?: Vector3
  /** For palm contact both axes must stay in the support frame. */
  palmLock?: boolean
  fingerStrength?:number
  /** Exact palm frame at the catch, with a continuous lead-in. */
  catchFrame?:Quaternion
  catchWeight?:number
  /** Rotate the clavicle forward and/or elevate it in radians. */
  protract?:number
  lift?:number
}

class Hand {
  readonly forward = new Vector3()
  readonly length:number
  private readonly inversePalm = new Quaternion()
  readonly gripPoint = new Vector3()
  readonly gripArc = new Vector3()
  readonly gripSweep = new Vector3()
  readonly gripLead = new Vector3()
  readonly digits:{bones:Joint[], axes:Vector3[]}[]=[]
  readonly dorsal = new Vector3()
  constructor(get:(name:string)=>Joint,readonly side:Side,readonly wrist:Joint) {
    const name=(i:number,j:number)=>get('finger'+i+'-'+j+suffix(side))
    const forward=sub(name(3,1).rest,wrist.rest)
    this.length=forward.length()
    forward.normalize()
    const across=sub(name(2,1).rest,name(5,1).rest).normalize()
    this.dorsal.crossVectors(forward,across).multiplyScalar(side).normalize()
    this.forward.copy(forward)
    // Fitted to the skinned glove. The cable passes the thumb pad before
    // sweeping in toward the pinch as the middle and ring fingers close.
    const radial=v().crossVectors(this.dorsal,forward).multiplyScalar(side)
    this.gripArc.copy(forward).multiplyScalar(.038).addScaledVector(this.dorsal,-.020).addScaledVector(radial,.018)
    this.gripSweep.copy(forward).multiplyScalar(.063).addScaledVector(this.dorsal,-.012).addScaledVector(radial,-.044)
    // Match the initial tangent to the barrel before sweeping sideways.
    this.gripLead.copy(forward).multiplyScalar(.033).addScaledVector(this.dorsal,-.078).addScaledVector(radial,-.165)
    this.inversePalm.copy(basis(forward,this.dorsal)).invert()
    for(let i=1;i<=5;i++){
      const bones=[name(i,1),name(i,2),name(i,3)]
      const toward = i===1?sub(name(4,1).rest,bones[0].rest).normalize():v().copy(this.dorsal).negate()
      const axes=[0,1,2].map(j=>{
        const k=Math.min(j,1)
        const d=sub(bones[k+1].rest,bones[k].rest)
        return new Vector3().crossVectors(d,toward).normalize()
      })
      this.digits.push({bones,axes})
    }
    // Predict the same strand contact used after skinning by Player.palm().
    const finger=this.digits[2],amount=grips.grasp[2]
    const fold=q().setFromAxisAngle(finger.axes[0],1.07*amount-.20)
    fold.premultiply(q().setFromAxisAngle(this.dorsal,.43*(1-amount)*.094*side))
    this.gripPoint.subVectors(finger.bones[1].rest,finger.bones[0].rest)
      .applyQuaternion(fold).multiplyScalar(gripContact).addScaledVector(this.forward,this.length)
  }
  frame(dir:Vector3,normal:Vector3) { return compose(basis(dir,normal),this.inversePalm) }
  grip(kind:Grip,from:Grip=kind,progress=1,planted=false,lag=0) {
    const curl=grips[kind]
    for(let i=0;i<5;i++) {
      const {bones,axes}=this.digits[i]
      for(let j=0;j<3;j++) {
        // The thumb frees the line first. Each fingertip finishes opening
        // just after the knuckle without losing the final posed grip.
        const phase=lag?smooth(lag*(i*.17+j*.15),1-lag*(1-i*.17-j*.15),progress):progress
        const amount=mix(grips[from][i],curl[i],phase)
        const theta=i===0?
          amount*(j===0?.82:j===1?.60:.52)-.06:
          amount*(j===0?1.07:j===1?1.38:1.04)-(j===0?.20:j===1?.17:.08)
        const rot=q().setFromAxisAngle(axes[j],theta)
        if(planted&&j===0)rot.multiply(q().setFromAxisAngle(axes[0],contactFlexion[i]))
        if(j===0&&i!==0) {
          const width=(k:Grip)=>k==='peace'?.20:k==='brace'?.055:.094
          const spread=(2.43-i)*(1-amount)*mix(width(from),width(kind),phase)
          rot.premultiply(q().setFromAxisAngle(this.dorsal,(spread+(planted?contactSpread[i]:0))*this.side))
        } else if(planted&&i===0&&j===0){
          rot.premultiply(q().setFromAxisAngle(v().crossVectors(this.forward,this.dorsal),-.069))
        }
        bones[j].bend(rot)
      }
    }
  }
  spreadThumb(){
    // Oppose the thumb less when braced on a wall. In bind pose the tip
    // wraps around 6 cm below the plane of the other fingertips.
    const thumb=this.digits[0].bones
    const shaft=sub(thumb[2].rest,thumb[0].rest).normalize()
    const plane=v().copy(shaft).addScaledVector(this.dorsal,-shaft.dot(this.dorsal)-.074).normalize()
    thumb[0].bend(q().setFromUnitVectors(shaft,plane))
    thumb[1].bend(q())
    thumb[2].bend(q())
  }
}

/** Bone-space solver. Contact coordinates are relative to the pelvis. */
export class Pose {
  readonly joints = new Map<string,Joint>()
  readonly arms = new Map<Side,Limb>()
  readonly legs = new Map<Side,Limb>()
  readonly hands = new Map<Side,Hand>()
  readonly base = new Vector3()
  readonly orientation = new Quaternion()
  readonly pelvis:Joint
  readonly chest:Joint
  readonly head:Joint
  readonly center = new Vector3()
  constructor(skeleton:Skeleton) {
    resetScratch()
    // Bring each shoulder socket under the deltoid. The original clothing
    // rig places it at the tip of the acromion. This preserves the exact
    // sleeve and glove lengths, including through overhead reaches.
    for(const side of SIDES) {
      const socket=skeleton.getBoneByName('upperarm'+suffix(side))!
      socket.position.x=side*Math.min(Math.abs(socket.position.x),.1916)
    }
    for(const bone of skeleton.bones) {
      const parent=bone.parent&&this.joints.get(bone.parent.name)
      this.joints.set(bone.name,new Joint(bone,parent||undefined))
    }
    this.pelvis=this.at('pelvis');this.chest=this.at('spine01');this.head=this.at('head')
    this.center.copy(this.pelvis.rest)
    // Keep room for the under-jaw rings during a turn. More shortening
    // pushes the rear edge of the mask into the top of the collar.
    for(const name of ['neck02','neck03','head'])this.at(name).node.position.multiplyScalar(.944)
    for(const side of SIDES) {
      const n=(s:string)=>this.at(s+suffix(side))
      const wrist=n('wrist')
      this.arms.set(side,new Limb(n('upperarm'),n('lowerarm'),wrist,n('twist')))
      this.legs.set(side,new Limb(n('upperleg'),n('lowerleg'),n('foot')))
      this.hands.set(side,new Hand(name=>this.at(name),side,wrist))
    }
  }
  at(name:string){
    const j=this.joints.get(name)
    if(!j)throw new Error('Suit joint missing: '+name)
    return j
  }
  body(base:Vector3,orientation:Quaternion,hips:Quaternion,chest:Quaternion,head:Quaternion){
    this.base.copy(base);this.orientation.copy(orientation)
    this.pelvis.aim(hips)
    this.at('spine04').aim(blend(hips,chest,.205))
    this.at('spine03').aim(blend(hips,chest,.408))
    this.at('spine02').aim(blend(hips,chest,.716))
    this.chest.aim(chest)
    this.at('neck01').aim(blend(chest,head,.19))
    this.at('neck02').aim(blend(chest,head,.41))
    this.at('neck03').aim(blend(chest,head,.70))
    this.head.aim(head)
    for(const side of SIDES)this.at('clavicle'+suffix(side)).aim(chest)
  }
  leg(side:Side,ankle:Vector3,knee:Vector3,foot:Quaternion,toe=0,contactY?:number) {
    const limb=this.legs.get(side)!
    limb.reach(ankle,knee,contactY)
    limb.end.aim(foot)
    this.at('toe'+suffix(side)).bend(turn(-toe))
  }
  /** Foot contact with a horizontal surface, including heel lift and toe roll. */
  plant(side:Side,x:number,z:number,yaw:number,heel:number,knee:Vector3,lift=0,contactY?:number,grade=0) {
    const h=heel<0?.095*Math.cos(heel)-.054*Math.sin(heel):
      .055*Math.cos(heel)+.132*Math.sin(heel)+.040*Math.cos(.14*heel)+.047*Math.sin(.14*heel)-.0038*smooth(.58,1.34,heel)
    const p=v(x,h+lift+grade,z).sub(this.base).applyQuaternion(inverse(this.orientation))
    this.leg(side,p,knee,compose(inverse(this.orientation),turn(heel,yaw)),Math.max(0,heel*.86)*(1-smooth(.015,.18,lift)),contactY===undefined?undefined:contactY-this.base.y)
  }
  shoulder(side:Side,protract=0,lift=0) {
    const local=q().setFromEuler(angles.set(0,side*protract,side*lift,'YXZ'))
    this.at('clavicle'+suffix(side)).bend(local)
    return this.arms.get(side)!.upper.point()
  }
  arm(side:Side,wrist:Vector3,pole:Vector3,options:ArmStyle={}) {
    const limb=this.arms.get(side)!
    const hand=this.hands.get(side)!
    this.shoulder(side,options.protract??0,options.lift??0)
    const forearm=limb.reach(wrist,pole)
    // Orient the back of the glove around the radius/ulna axis. A bounded
    // signed angle avoids a 360-degree wrist flip when an arm passes through
    // the plane of a held strand. Fingers can curl independently of the palm.
    let roll=options.roll??0
    if(options.back&&(options.roll===undefined||options.rollWeight!==undefined)){
      const current=rotated(hand.dorsal,limb.lower.rotation)
      const desired=v().copy(options.back).normalize()
      const sine=v().crossVectors(current,desired).dot(forearm)
      const cosine=current.dot(desired)
      roll=mix(Math.atan2(sine,Math.max(.19,cosine)),roll,options.rollWeight??0)
    }
    const base=compose(q().setFromAxisAngle(forearm,roll),limb.lower.rotation)
    const direction=rotated(hand.forward,base)
    const target=options.fingers?v().copy(forearm).lerp(options.fingers,options.fingerStrength??1).normalize():forearm
    const bend=q().setFromUnitVectors(direction,target)
    const flex=q().angleTo(bend)
    if(flex>1.28)bend.slerp(q(),1-1.28/flex)
    const palm=compose(bend,base)
    if(options.castExtension){
      // Rotate in the glove's own plane after pronation. The forearm
      // keeps its aim while the curled middle and ring fingers lift clear.
      const across=v().crossVectors(hand.forward,hand.dorsal).normalize()
      palm.multiply(q().setFromAxisAngle(across,.63*options.castExtension))
    }
    if(options.catchFrame&&options.catchWeight){
      const t=options.catchWeight
      palm.slerp(options.catchFrame,t)
      const natural=rotated(hand.dorsal,limb.lower.rotation)
      const planted=rotated(hand.dorsal,palm)
      roll=mix(roll,Math.atan2(v().crossVectors(natural,planted).dot(forearm),Math.max(.19,natural.dot(planted))),t)
    }
    limb.twist!.aim(compose(q().setFromAxisAngle(forearm,.69*roll),limb.lower.rotation))
    if(options.palmLock&&options.back&&options.fingers)limb.end.aim(hand.frame(options.fingers,options.back))
    else limb.end.aim(palm)
    hand.grip(options.grip??'relax',options.gripFrom,options.gripProgress,false,options.fingerLag)
    if(options.palmLock)hand.spreadThumb()
  }
  /** Ground the five pads independently of elbow rotation. Keeping the
   * glove fixed in the support plane lets the torso breathe above the arm. */
  plantHand(side:Side,x:number,z:number,yaw:number,pole:Vector3,protract:number,lift:number) {
    const hand=this.hands.get(side)!,arm=this.arms.get(side)!
    const inv=inverse(this.orientation)
    const wrist=v(x,.112,z).sub(this.base).applyQuaternion(inv)
    this.shoulder(side,protract,lift)
    const forearm=arm.reach(wrist,pole)
    const dir=v(Math.sin(yaw)*Math.cos(.514),-Math.sin(.514),-Math.cos(yaw)*Math.cos(.514)).applyQuaternion(inv)
    const normal=v(0,1,0).applyQuaternion(inv).applyAxisAngle(dir,.096*side)
    const palm=hand.frame(dir,normal)
    const natural=rotated(hand.dorsal,arm.lower.rotation)
    const planted=rotated(hand.dorsal,palm)
    const roll=Math.atan2(v().crossVectors(natural,planted).dot(forearm),Math.max(.19,natural.dot(planted)))
    arm.twist!.aim(compose(q().setFromAxisAngle(forearm,.69*roll),arm.lower.rotation))
    arm.end.aim(palm)
    hand.grip('brace','brace',1,true)
  }
  /** Map a direction from the player's facing frame into the action frame. */
  local(direction:Vector3) { return rotated(direction,inverse(this.orientation)) }
  /** Preserve the rendered pose on a state transition for a continuous blend. */
  snapshot() { for(const j of this.joints.values())j.from.copy(j.node.quaternion) }
  apply(t:number,dt=Infinity,ungrip=t,rate=20.4,
    guide?:(p:Pose,side:Side,t:number,target:Quaternion)=>void,
    carry?:(joint:Quaternion,target:Quaternion)=>void) {
    // A changing hand target can take the IK pole across its singularity
    // between two samples. Only limit exceptional rotations. Ordinary
    // grip, planted feet and uninterrupted motion pass through exactly.
    const target=q()
    const step=Math.min(Math.PI,dt*rate)
    const limit=Math.cos(step*.5)
    for(const j of this.joints.values()){
      const out=j.node.quaternion
      // Let the cable out of the palm before the catch pose has fully
      // blended into the next stunt. Leave the elbow under its old load.
      const a=ungrip>t&&j.node.name.startsWith('finger')?ungrip:t
      if(a===1)target.copy(j.local)
      else target.slerpQuaternions(j.from,j.local,a)
      if(guide&&a<1){
        if(j.node.name==='upperarm_L')guide(this,-1,a,target)
        if(j.node.name==='upperarm_R')guide(this,1,a,target)
      }
      carry?.(out,target)
      if(Math.abs(out.dot(target))>=limit)out.copy(target)
      else out.rotateTowards(target,step)
    }
  }
}
