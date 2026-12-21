import type { MotionState, MotionWorld } from '../motion/types'
import { roofAt, sweep, raycast } from '../motion/geometry'
import { smooth, v } from './pose'

/** A live controller carries its collision world. Standalone costume poses
 * may omit it and then retain their unconstrained airborne silhouette. */
export type HeroState=MotionState & {readonly world?:MotionWorld}

export function landingPrep(s:HeroState) {
  const {world,pos,vel}=s
  if(!world || s.grounded || vel.y>=-3 || !['dive','glide','fall'].includes(s.mode))return 0
  // Include the acceleration during the lookahead. At terminal velocity the
  // fitted drag is significant, while a short fall is gravity dominated.
  const horizon=s.mode==='dive'?.394:.258
  const end=v().copy(pos).addScaledVector(vel,horizon)
  const gravity=s.mode==='glide'?0:Math.max(0,9.81+.00115*vel.length()*vel.y)
  end.y-=.5*gravity*horizon*horizon
  const near=world.query((pos.x+end.x)*.5,(pos.z+end.z)*.5,.41+.5*Math.hypot(end.x-pos.x,end.z-pos.z))
  const hit=sweep(near,pos,end,.4,0,1.85)
  // A vertical wall ahead will intercept the dive before the ground does.
  if(hit && hit.normal.y<=.2)return 0
  const ground=world.floor(end.x,end.z)
  const altitude=pos.y-ground
  const fraction=Math.min(hit?.t??1,altitude/Math.max(.001,pos.y-end.y))
  return smooth(horizon,.022,horizon*fraction)
}

export function lipPrep(s:HeroState) {
  const {world,pos,vel,wallNormal}=s
  if(!world || s.mode!=='wallrun' || s.clinging || vel.y<4)return 0
  const x=pos.x-.47*wallNormal.x,z=pos.z-.47*wallNormal.z
  let top=Infinity
  for(const b of world.query(x,z,.1)){
    if(b.base>pos.y+1.8 || b.height<pos.y-.07)continue
    const y=roofAt(b,x,z,.05)
    if(y>=pos.y-.07)top=Math.min(top,y)
  }
  return smooth(.198,.018,(top-pos.y)/vel.y)
}

/** The final running step is already gathering for the wall. Project the
 * chest above low curbs. On a glide, give the arm span time to fold.
 * Returning a candidate changes no collision or steering decisions. */
export function runningWall(s:HeroState) {
  const {world,pos,vel}=s
  // A hard, glancing landing can cover several metres while the boots
  // are still absorbing the drop. Begin the turn during that last step,
  // before the wall impulse can lift a forward-facing runner off the roof.
  const follow=s.mode==='land'&&!s.rollout&&!s.skid&&s.grounded
  if(!world||s.mode!=='run'&&s.mode!=='glide'&&s.mode!=='jump'&&!follow||vel.lengthSq()<4)return
  const horizon=s.mode==='glide'?.224:.162
  const start=v().copy(pos)
  start.y+=.928
  const end=v().copy(start).addScaledVector(vel,horizon)
  const near=world.query(.5*(start.x+end.x),.5*(start.z+end.z),.41+.5*start.distanceTo(end))
  const hit=sweep(near,start,end,.4,0,0)
  if(!hit||hit.normal.y!==0||hit.normal.dot(vel)>-2||hit.normal.dot(s.forward)>(follow?-.153:-.24))return
  return {normal:hit.normal,seconds:horizon*hit.t}
}

/** A shallow setback may not have room for the full step over a lip.
 * Raise the hands toward the next storey before the boots leave the rim. */
export function upperStorey(s:HeroState){
  if(!s.world||s.mode!=='vault'||s.phase<.213||s.mantleOut===undefined)return
  const n=s.wallNormal,speed=-s.vel.dot(n)
  if(speed<.8)return
  const chest=v().copy(s.pos)
  chest.y+=1.08
  const to=v().copy(chest).addScaledVector(n,-Math.min(1.21,Math.max(.406,s.mantleOut+.898+.4)))
  const hit=raycast(s.world,chest,to)
  if(!hit||hit.normal.dot(n)<.97)return
  const gap=hit.distance*hit.normal.dot(n)
  return {normal:hit.normal,gap,seconds:Math.min(.219,Math.max(.092,(gap-.4)/speed))}
}
