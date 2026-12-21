import type {Group,Quaternion,Vector3} from 'three'
import {castTime} from '../motion/cast'
import {TRANSFER_OVERLAP} from '../motion/transfer'
import type {MotionAnchor,MotionState} from '../motion/types'
import type {Clock} from './movement'
import {type Pose,type Side,SIDES,mix,pulse,q,rotated,saturate,smooth,sub,turn,v,webSocket} from './pose'

const closure=.105

function contact(line:MotionAnchor){
  return line.age-(line.flight??(line.windup??0)+castTime(line.length))
}

/** Match the rendered fingers to the point where the strand leaves the
 * glove. The first web stays in its palm while the other pays out. */
export function transferGrip(line:MotionAnchor){
  return smooth(0,closure,contact(line))
}

export function bearingHand(s:MotionState){
  const next=s.mode==='swing'&&s.anchors[1]
  return next&&contact(next)>.5*TRANSFER_OVERLAP?next:s.anchors[0]
}

function pivot(s:MotionState,line:MotionAnchor,heading:number){
  const cs=Math.cos(heading),sn=Math.sin(heading)
  const {x,y,z}=sub(line.point,s.pos)
  return v(cs*x+sn*z,y,cs*z-sn*x)
}

/** During a switch or a sudden catch the ribs may still be turning
 * under a live cartridge. Aim from the actual blended shoulder. */
export function finishShot(p:Pose,s:MotionState,heading:number,frame:Group,grip:number,
  previous?:Quaternion,step=Math.PI){
  const line=s.anchors[0],arm=p.arms.get(line.side)!
  const upper=arm.upper.node,shoulder=v().setFromMatrixPosition(upper.matrixWorld)
  const target=pivot(s,line,heading).sub(frame.position)
    .applyQuaternion(q().copy(frame.quaternion).invert()).add(p.center)
  const socket=webSocket(line.side,v()).applyMatrix4(arm.end.node.matrixWorld)
  const local=q().setFromRotationMatrix(upper.parent!.matrixWorld).invert()
  const aim=target.sub(shoulder).applyQuaternion(local).normalize()
  const current=socket.sub(shoulder).applyQuaternion(local).normalize()
  upper.quaternion.premultiply(q().setFromUnitVectors(current,aim).slerp(q(),grip))
  // Limit the whole shoulder stroke, including the original pose blend.
  if(previous)upper.quaternion.copy(q().copy(previous).rotateTowards(upper.quaternion,step))
  upper.updateMatrixWorld(true)
}

/** Carry the elbow plane from an outstretched arm. Projecting a fixed
 * pole onto a moving radius can flip the elbow as the web passes overhead. */
function elbow(i:Side,axis:Vector3){
  return v(0,-.83,.38-.46*axis.z).normalize()
    .applyQuaternion(q().setFromUnitVectors(v(i,0,0),axis))
}

/** First row the supporting elbow down, then extend under the old hook.
 * Solve from the elbow to the pivot so a loaded forearm follows its web. */
function hold(p:Pose,line:MotionAnchor,pivot:Vector3,row:number,take:number){
  const i=line.side,arm=p.arms.get(i)!
  const lift=.31-.154*row+.089*take
  const protract=.146-.18*row-.089*take
  const shoulder=p.shoulder(i,protract,lift)
  const axis=sub(pivot,shoulder).normalize()
  const pole=elbow(i,axis)
  let flex=.42+.58*row+.18*take-.076*line.tension
  // If the old pin falls well behind the turning chest, sweep the elbow
  // out to the side. Let the forearm take the remaining angle instead
  // of driving the upper arm straight back through the shoulder stop.
  const out=rotated(v(i,0,0),p.chest.rotation)
  const rear=smooth(.293,.812,axis.dot(rotated(v(0,0,1),p.chest.rotation))+.463*Math.max(0,-out.dot(axis)))
  if(rear){
    flex+=rear*Math.max(0,axis.angleTo(out)-.712-flex)
    pole.lerp(out.projectOnPlane(axis).normalize(),rear).normalize()
  }
  const joint=v().copy(shoulder).addScaledVector(axis,arm.a*Math.cos(flex))
    .addScaledVector(pole,arm.a*Math.sin(flex))
  const wrist=v().copy(joint).addScaledVector(sub(pivot,joint).normalize(),arm.b)
  p.arm(i,wrist,pole,{lift,protract,grip:'grasp',roll:i*(.28+.32*row-.159*take)})
}

/** Draw the other hand beside the shoulder, open at the knuckles and
 * then snap the wrist back. The elbow leads the shot and checks the catch. */
function shoot(p:Pose,line:MotionAnchor,pivot:Vector3,fire:number,reach:number,hit:number){
  const i=line.side,arm=p.arms.get(i)!,hand=p.hands.get(i)!
  const open=saturate((fire+.21)/.169)
  const grip=transferGrip(line)
  const flick=pulse(-.128,.009,.129,fire)
  const lift=.101+.245*reach-.116*hit
  const protract=-.066+.386*reach-.218*hit
  const shoulder=p.shoulder(i,protract,lift)
  const aim=sub(pivot,shoulder).normalize()
  const axis=v(.685*i,.211,-.697).lerp(aim,reach).normalize()
  const pole=elbow(i,axis)
  const flex=1.78-1.383*reach+.071*pulse(.006,.047,.104,fire)+.524*hit
  const radius=Math.sqrt(arm.a**2+arm.b**2+2*arm.a*arm.b*Math.cos(flex))
  const wrist=v().copy(shoulder).addScaledVector(axis,radius)
  if(grip){
    const joint=v().copy(shoulder).addScaledVector(axis,arm.a*Math.cos(flex))
      .addScaledVector(pole,arm.a*Math.sin(flex))
    wrist.lerp(joint.addScaledVector(sub(pivot,joint).normalize(),arm.b),grip)
  }
  const roll=i*(.52+.791*flick-.193*grip)
  const forearm=arm.reach(wrist,pole)
  const back=rotated(hand.dorsal,arm.lower.rotation).applyAxisAngle(forearm,roll)
  // Hold the wrist back through the entire shot. This reach rolls the
  // forearm as it fires, so follow the rolled glove rather than world up.
  const fingers=forearm.addScaledVector(back,.771*open*(1-grip)+.033*flick).normalize()
  const style={lift,protract,roll,fingers,gripFrom:grip?'cast':'open',grip:grip?'grasp':'cast',
    gripProgress:grip?saturate(contact(line)/closure):open,fingerLag:.11} as const
  p.arm(i,wrist,pole,style)
  // The emitter sits under the wrist, offset from the arm axis. Rotate
  // the entire reach to sight it before the cartridge opens. Release
  // this constraint only once the new strand runs through the glove.
  const sight=smooth(-.109,-.021,fire)*(1-grip)
  if(sight){
    const socket=webSocket(i,v()).applyQuaternion(arm.end.rotation).add(arm.end.position)
    const correction=q().setFromUnitVectors(socket.sub(shoulder).normalize(),aim).slerp(q(),1-sight)
    wrist.sub(shoulder).applyQuaternion(correction).add(shoulder)
    p.arm(i,wrist,pole.applyQuaternion(correction),{...style,fingers:fingers.applyQuaternion(correction)})
  }
}

/** Two independent lines. Spot the new pin, twist the shoulder through
 * the throw, then swing the far hip and knee under the new support. */
export function transfer(p:Pose,s:MotionState,c:Clock){
  const old=c.response?.corner.read(s.anchors[0])??s.anchors[0]
  const next=c.response?.corner.read(s.anchors[1])??s.anchors[1]
  const side=next.side,fire=next.age-(next.windup??0),caught=contact(next)
  c.handover=0
  c.lastReach=next.age
  const a=pivot(s,old,c.heading),b=pivot(s,next,c.heading),chest=v(0,1.32,0)
  const from=sub(a,chest).normalize(),to=sub(b,chest).normalize()
  const reach=smooth(-.221,-.028,fire)
  const turnIn=smooth(-.221,.016,fire)
  const row=pulse(-.327,-.128,.074,fire)
  const hit=pulse(0,.102,.285,caught)*(.57+.43*next.tension)
  const take=smooth(-.029,TRANSFER_OVERLAP-.019,caught)
  const steer=smooth(-.052,.147,caught)
  const lag=c.response?.lag??0,wave=c.response?.wave??0
  const rise=smooth(-4,19,s.vel.y),wind=smooth(10,54,s.vel.length())
  const x=mix(from.x,to.x,take),z=mix(from.z,to.z,take)
  const pitch=.079-.652*z-.203*rise+.123*turnIn-.153*hit+.069*wave
  const bank=.603*x+.37*c.bank+.108*lag+side*(.138-.21*turnIn-.16*steer)
  const turnBody=side*(.134-.28*turnIn+.195*take)
  const lead=side*(.172-.565*turnIn+.186*steer)
  p.body(v(-.083*x-.044*lag,1.009-.049*row+.037*hit,-.072*z+.056*row),
    turn(pitch,turnBody,bank),
    turn(.219+.179*row+.111*hit+.069*wave,side*(-.227+.523*turnIn-.119*take)+.121*lag,
      side*(.103-.224*take)),
    turn(-.132-.081*rise+.123*row-.124*hit,lead+.153*to.x,
      side*(.205-.325*turnIn-.158*steer)),
    turn(-.672*pitch-.327*to.y-.083+.154*steer,.628*to.x-.47*turnBody,
      -.47*bank-.089*side*turnIn))
  hold(p,old,p.local(a.sub(p.base)),row,take)
  shoot(p,next,p.local(b.sub(p.base)),fire,reach,hit)

  // Brace the throw with the opposite knee. Fold the new knee out
  // before the old heel runs back, then let its boot swing through.
  // The stagger keeps a bent leg visible from the chase camera.
  for(const i of SIDES){
    const lead=i===side,leg=p.legs.get(i)!
    const lift=lead?smooth(-.179,.112,caught):1-smooth(-.088,.201,caught)
    const sweep=lead?smooth(-.121,.219,caught):1-smooth(-.081,.217,caught)
    const angle=-.382-.154*wind+1.191*sweep+(lead?-.059:.116)*row
    const bend=.647+1.208*lift+.124*row+.108*hit+(lead?-.093:.093)*wave
    const reach=Math.sqrt(leg.a**2+leg.b**2+2*leg.a*leg.b*Math.cos(bend))
    // Leave some leg inertia in the direction of travel. Turning the
    // entire kick with the ribs would throw the trailing foot skyward.
    const axis=v(i*(.176+.075*lift),-Math.cos(angle),-Math.sin(angle)).normalize()
    axis.lerp(p.local(axis),.51).normalize()
    const hip=leg.upper.point()
    const ankle=v().copy(hip).addScaledVector(axis,reach)
    const knee=v(i*(.413+.738*lift),.165+.169*lift,-1)
    const kick=c.response?.leg(i,p.orientation,ankle,knee,.46)??0
    ankle.sub(hip).setLength(reach).add(hip)
    p.leg(i,ankle,knee,turn(.961-.413*sweep+.184*row+kick,
      i*(.175+.133*lift),.118*i+.124*lag),.106*lift-.086*kick)
  }
}
