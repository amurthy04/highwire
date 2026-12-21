import type {MotionState} from '../motion'
import {type Pose, type Side, SIDES, TAU, mix, pulse, smooth, turn, v} from './pose'

/** Bank around the flight path. A steep fall rolls over the shoulder
 * instead of performing an upright cartwheel in front of the camera. */
export const rollAxis=(s:MotionState)=>turn(s.airRollPitch??.17)

export function evade(p:Pose,s:MotionState,side:Side){
  const t=s.phase,air=s.airRollPitch!==undefined
  const wind=air?smooth(9,62,s.vel.length()):0
  const cast=pulse(0,.176,.434,t),spot=pulse(.52,.802,1.03,t)
  const gather=pulse(.046,.429,.937,t)
  const close=smooth(.057,.348,t)*smooth(.931,.56,t)
  const phase=smooth(0,1,t)
  const spin=side*TAU*(.17*t+.83*phase)
  const pivot=rollAxis(s).multiply(turn(0,0,spin))
  const skew=side*(cast-spot)
  p.body(v(.049*skew,(air?.99:1.012)-(air?.087:.162)*close,.038*cast-.06*spot),pivot,
    turn(.067+.127*gather,-.149*skew+.078*side*close,-.115*side*cast),
    turn(.166+.301*close+.096*cast,.307*skew+.117*side*close,.224*side*cast-.146*side*spot),
    turn(-.108+.452*gather-.195*spot,side*(.341*cast-.28*spot),side*(.162*cast-.38*spot)))
  for(const i of SIDES){
    const inside=i===side
    // Lead with the near shoulder. The opposite elbow folds across the
    // ribs later, opens first and sweeps back out into the slipstream.
    const fold=smooth(inside?-.063:.056,inside?.295:.435,t)*smooth(inside?.952:.861,inside?.578:.45,t)
    const open=(inside?1:.21)*cast+(inside?.17:1)*spot
    const protract=.076+.248*fold+.082*open
    const lift=.047+.16*open-.045*fold
    const clear=inside?pulse(.081,.329,.578,t):pulse(.32,.63,.859,t)
    const upper=v(i*(.47-.296*fold+.43*open),-.565+.539*open+.092*fold+.226*clear,
      -.166-.136*fold-.191*open+.153*wind*(1-open)).normalize()
    const out=v(-i*(.26+.67*fold),.184+.786*fold+.707*clear,-1)
    // Solve from a continuous flexion angle, including the two release
    // frames when a previously loaded hand can be almost straight.
    const beta=.585+1.45*fold-.22*open+.096*clear
    out.addScaledVector(upper,-out.dot(upper)).normalize().multiplyScalar(Math.sin(beta))
      .addScaledVector(upper,Math.cos(beta))
    out.applyQuaternion(p.chest.rotation)
    upper.applyQuaternion(p.chest.rotation)
    const arm=p.arms.get(i)!
    const wrist=v().copy(p.shoulder(i,protract,lift)).addScaledVector(upper,arm.a).addScaledVector(out,arm.b)
    p.arm(i,wrist,upper,{gripFrom:'open',grip:'relax',gripProgress:fold,fingerLag:.135,
      protract,lift,roll:i*(.17+.424*fold-.267*open)})
    // The inside heel comes through first. The trailing leg stays
    // long until the hips pass the shoulder, then brakes the rotation.
    const foldKnee=inside?pulse(-.01,.339,.831,t):pulse(.137,.586,1.083,t)
    const lead=inside?cast:spot
    const drag=inside?spot:cast
    const ankle=v(i*(.151+.116*lead+.078*drag),
      -.781+mix(.285,.412,inside?1:0)*foldKnee+.052*close+.077*drag,
      -.106-.342*foldKnee+.389*drag+.046*wind)
    p.leg(i,ankle,v(i*(.318+.313*lead),.114+.11*foldKnee,-1),
      turn(.594+.374*drag-.257*foldKnee,.097*i+.118*skew,.077*i),.085*lead-.095*drag)
  }
}
