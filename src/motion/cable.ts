import { Vector3 } from 'three'
import type { Entry } from './arc'
import { raycast } from './geometry'
import type { MotionAnchor, MotionBuilding, MotionWorld } from './types'

export const CHEST = 1.32
type Hand = -1|1
interface Candidate {
  x:number
  y:number
  z:number
  building:MotionBuilding
  score:number
  side:Hand
}

function insert(shortlist:Candidate[], option:Candidate) {
  let i=shortlist.length
  if (i>=12 && option.score>=shortlist[i-1].score) return
  while (i && option.score<shortlist[i-1].score) i--
  shortlist.splice(i,0,option)
  if (shortlist.length>12) shortlist.pop()
}

/** Pick exposed facade points, not arbitrary fixed points in the sky. */
export function pickAnchors(
  world:MotionWorld, pos:Vector3, heading:Vector3, speed:number,
  lastSide:Hand|0, lastId:number|null, split=false, entry?:Entry,
  transfer?:{side:Hand,pivot:Vector3,origin:Vector3,forward:Vector3,edge?:boolean,facade?:boolean},
):MotionAnchor[] {
  const p=new Vector3(pos.x,pos.y+CHEST,pos.z)
  const lead=entry?.lead??(split ? 17 : Math.min(82,24+0.76*speed))
  const sideDistance=entry ? Math.min(21,.26*lead) : split ? 24 : Math.max(12,0.36*lead)
  const lift=entry?.rise??(split ? 14 : Math.min(115,39+1.08*speed))
  const reach=entry ? Math.max(157,lead*1.68) : split ? 92 : Math.min(204,126+speed)
  const steep=entry||transfer?.edge
  const buildings=world.query(p.x,p.z,reach)
  const left:Candidate[]=[], right:Candidate[]=[]
  // XZ right vector is (-forward.z, forward.x).
  const hx=heading.x, hz=heading.z
  for (const b of buildings) {
    if (transfer&&(b.id===lastId||transfer.facade&&b.base>p.y))continue
    if (b.anchorable===false || b.height-p.y < (split ? 1 : 6) || b.base-p.y>reach) continue
    // Near roof level the usual lead can put a distant point on a
    // shallow line even though a closer part of the same face is high.
    const aimLead=transfer?.facade?Math.min(lead,1.2*(b.height-p.y)):lead
    const verts=b.points, holes=b.holes
    const last=holes?.length ?? 0
    for (let ring=0, from=0; ring<=last; ++ring) {
      const end=ring===last ? verts.length : holes![ring]*2
      for (let i=from, j=end-2; i<end; j=i, i+=2) {
        const x0=verts[j]-p.x, z0=verts[j+1]-p.z
        const ex=verts[i]-verts[j], ez=verts[i+1]-verts[j+1]
        const length2=ex*ex+ez*ez
        if (length2<0.01) continue
        const length=Math.sqrt(length2)
        // Exterior rings are CCW in map space. Courtyards reverse their winding.
        const visible=(z0*ex-x0*ez)/length
        if (visible<0.08 || visible>reach) continue
        const edgeSide=(z0+ez*0.5)*hx-(x0+ex*0.5)*hz < 0 ? -1 : 1
        const across=(ez*hx-ex*hz)
        // A long face crossing our path can provide a left and right grip.
        const straddles=(z0*hx-x0*hz)*((z0+ez)*hx-(x0+ex)*hz)<0
        for (let k=0;k<(straddles ? 2 : 1);k++) {
          const sign=k ? -edgeSide : edgeSide
          const aimX=aimLead*hx-hz*sideDistance*sign, aimZ=aimLead*hz+hx*sideDistance*sign
          const margin=Math.min(0.24,0.36/length)
          const u=Math.max(margin,Math.min(1-margin,((aimX-x0)*ex+(aimZ-z0)*ez)/length2))
          const dx=x0+u*ex, dz=z0+u*ez
          const along=dx*hx+dz*hz, lateral=dz*hx-dx*hz
          const offset=Math.abs(lateral)
          const horizontal=Math.hypot(dx,dz)
          if (horizontal>reach || along<(split ? -10 : 5) || horizontal<5) continue
          if (split ? offset<6 : offset>1.55*along+4) continue
          const lip=b.roofY ? b.roofY[j/2]+u*(b.roofY[i/2]-b.roofY[j/2]) : b.height
          // A shallower wall can still carry a long dive as long as the
          // resulting free segment leaves adequate clearance at the bottom.
          const target=entry?Math.max(lift*horizontal/lead,(horizontal*horizontal-entry.drop*entry.drop)/(2*entry.drop)):
            lift+Math.max(0,horizontal-lead)*.76
          const rise=Math.max(b.base+.2-p.y,Math.min(lip-.38-p.y,target))
          if (rise<=(split ? 0.5 : 5) || b.base+0.2>lip-0.38) continue
          if (!split && (rise<Math.min((steep?.34:.68)*offset,27) || along<Math.min((steep?.48:.82)*speed,46))) continue
          const side:Hand=lateral<0 ? -1 : 1
          if(transfer){
            // A second shot must come from the free side and actually
            // change the line of support, including across roof fixtures.
            if(side!==transfer.side||offset<3.4||along<Math.max(13,(transfer.edge?.52:.8)*speed))continue
            // Steering can swing a candidate across the mask. Reject it
            // before it can hide another usable point on the free side.
            const f=transfer.forward,o=transfer.origin
            const hand=side*((p.z+dz-o.z)*f.x-(p.x+dx-o.x)*f.z)
            if(transfer.facade ? hand<.5||horizontal>1.6*rise : hand< -1)continue
            const pivot=transfer.pivot
            if(Math.hypot(pivot.x-p.x-dx,pivot.y-p.y-rise,pivot.z-p.z-dz)<8)continue
          }
          const arcDrop=Math.hypot(horizontal,rise)-rise
          // Favor side walls, alternating hands and enough height for the arc.
          let score=Math.abs(along-lead)/lead + 0.7*Math.abs(offset-sideDistance)/lead
          if (transfer?.facade) {
            // A recessed wall can lose all twelve places to fixtures on
            // the roof behind it. Give nearby, high faces their own pass.
            score=offset/along+horizontal/rise+horizontal/lead
          } else if (split) {
            score+=0.4*Math.abs(rise-lift)/lift
          } else {
            if(entry) {
              const radius=Math.hypot(horizontal,rise)
              const radial=(entry.down*rise-entry.along*along)/radius
              score+=Math.abs(arcDrop-entry.drop)*1.3/entry.drop+
                Math.max(0,arcDrop-entry.drop)*2.6/entry.drop+
                Math.max(0,radial-10)*.034+offset/Math.max(24,along)
            }else score+=.48*Math.max(0,1-rise/lift)+1.8*Math.max(0,1-along/lead)
            if(!entry)score+=Math.min(1.5,0.8*Math.max(0,horizontal/Math.max(rise,1)-1.2))
            score+=0.30*Math.max(0,arcDrop-pos.y)/lead
            score+=0.58*Math.abs(across)/length
            if (lastSide===side) score+=0.64
            if (lastId===b.id) score+=0.4
          }
          insert(side<0 ? left : right,{
            score, side, x:p.x+dx, y:p.y+rise, z:p.z+dz, building:b,
          })
        }
      }
      from=end
    }
  }
  const viable=(candidates:Candidate[]):MotionAnchor|null=>{
    for (const c of candidates) {
      const point=new Vector3(c.x,c.y,c.z)
      const hit=raycast(world,p,point)
      if (hit && hit.t < 1 - 1e-5) continue
      if(transfer){
        const current=raycast(world,transfer.origin,point)
        if(current&&current.t<1-1e-5)continue
      }
      return {
        side:c.side, point, length:p.distanceTo(point),
        age:0, stretch:0, tension:split ? 0.34 : 0.05, buildingId:c.building.id,
      }
    }
    return null
  }
  if (split) {
    const l=viable(left), r=viable(right)
    return l && r ? [l,r] : []
  }
  const line=viable([...left,...right].sort((a,b)=>a.score-b.score))
  return line ? [line] : []
}

/**
 * One-sided upper-body distance joint. Predict the endpoint after gravity and
 * steering, then apply the cable impulse along the CURRENT radius. This keeps
 * angular momentum about a fixed hook unchanged by tension. Pulling toward the
 * predicted normal instead also damps tangential speed at each substep.
 *
 * The spring and dashpot use an implicit scalar solve for extension. Excess
 * load slips the clutch, rather than storing an entire dive as spring energy.
 * A negative reel speed feeds cable when there is clearance below the arc.
 */
export function constrain(
  line:MotionAnchor, pos:Vector3, velocity:Vector3,
  dt:number, floor:number, reel:number, motorLoad=0, assisted=true, pickup=0,share=1,
):void {
  const a=line.point
  const x=pos.x-a.x, y=pos.y+CHEST-a.y, z=pos.z-a.z
  const r=Math.hypot(x,z), radius=Math.hypot(r,y)
  const timeToBottom=Math.max(0.33,Math.min(2.2,r/Math.max(8,Math.hypot(velocity.x,velocity.z))))
  const clearance=safeLength(a.y,floor)
  const stretch=line.stretch??0
  const rest=line.length-stretch
  const nearGround=assisted?Math.max(0,rest-clearance)/timeToBottom:0
  const wind=Math.min(28,Math.max(0,reel)+nearGround*1.25)
  const feed=reel<0?Math.min(-reel*dt,Math.max(0,clearance-rest)):0
  let limit=Math.max(4.5,rest-wind*dt+feed)
  const px=x+velocity.x*dt, py=y+velocity.y*dt, pz=z+velocity.z*dt
  const distance=Math.hypot(px,py,pz)
  if(pickup>0&&dt>0&&reel>0&&line.stretch!==undefined&&distance<radius-17*dt){
    // The assisted draw can overrun the powered spool as the player
    // rushes toward the anchor. The secondary clutch winds only as much
    // slack as the approach creates, plus a small, controlled extension.
    // Its force still goes through the damped solve below. Never apply
    // approach speed as a velocity change to the player.
    const amount=Math.min(1,((radius-distance)/dt-17)/7)
    const draw=Math.min(.109*pickup*amount,stretch+.83*dt)
    limit=Math.min(limit,Math.max(4.5,rest-54*dt,distance-draw))
  }
  const overshoot=distance-limit
  let force=0,extension=0
  if (overshoot>0 && radius>1e-5) {
    // Solve for the distance correction s = dt² [k(e-s) + d(e-s-e0)/dt].
    // Short webs have less give. These constants are per unit player mass.
    let correction=overshoot
    if(line.stretch!==undefined) {
      const omega=Math.max(10,Math.min(19,96/Math.sqrt(limit)))
      const damping=1.23*omega*dt,stiffness=(omega*dt)**2
      correction=Math.max(0,(stiffness*overshoot+damping*(overshoot-stretch))/(1+stiffness+damping))
    }
    // The lateral component of the predicted position stays fixed. Solve
    // the remaining radial coordinate on the sphere, not along the chord.
    const radial=(x*px+y*py+z*pz)/radius
    const lateral2=Math.max(0,distance*distance-radial*radial)
    const target=distance-correction
    const inward=Math.max(0,radial-Math.sqrt(Math.max(0,target*target-lateral2)))
    // The bank or air flare already supplied part of the normal force.
    // Share the acceleration budget during assisted catches, letting the
    // clutch yield instead of applying the same correction a second time.
    const available=assisted?Math.max(24,112-.86*motorLoad):112
    const dv=Math.min(inward/dt,available*dt*share)
    const scale=dv/radius
    velocity.x-=x*scale
    velocity.y-=y*scale
    velocity.z-=z*scale
    force=dv/dt
    if(force>1e-4)line.carried=true
    const actual=Math.sqrt(lateral2+(radial-dv*dt)**2)
    if(line.stretch!==undefined) extension=Math.min(Math.max(0,actual-limit),.018*limit+.16,1.55)
    limit=Math.max(limit,actual-extension)
  } else if(reel>=0) {
    // A free-running clutch takes up slack but never pushes the player away.
    limit=Math.max(4.5,distance,motorLoad>1?0:limit-18*dt)
  }
  if(line.stretch!==undefined)line.stretch=extension
  line.length=limit+extension
  const signal=Math.min(1,force/53+motorLoad/108+(overshoot>-.18?.1:.015))
  line.tension+=(signal-line.tension)*(1-Math.exp(-(signal>line.tension?23:11)*dt))
  line.age+=dt
}

/** Longest unstretched line that leaves room below the pivot. */
export function safeLength(height:number,floor:number) {
  return Math.max(5,height-CHEST-floor-4.6)
}
