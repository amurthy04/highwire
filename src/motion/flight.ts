import type {Vector3} from 'three'
import {roofAt,sweep} from './geometry'
import type {MotionWorld} from './types'

const G=9.81
export const FLARE_DURATION=1.56
const clamp=(a:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,a))

const ease=(x:number)=>x<=0?0:x>=1?1:x*x*(3-2*x)

/** Normal load follows elbow spread and the time it takes the webbing
 * to fill. A brief high-pressure flare gives way to ordinary flight. */
export function flarePressure(time:number){
  return ease((time-.10)/.215)*ease((FLARE_DURATION-time)/.56)
}

/** Redirect the falling velocity with lift normal to the wind. Gravity
 * and drag still act throughout, including before the fabric has filled.
 * No power or forward kick comes from an unconnected web. */
export function flareWing(v:Vector3,aim:Vector3,dt:number,pressure:number){
  const h=Math.hypot(v.x,v.z)
  const y=v.y-G*dt
  const speed=Math.hypot(h,y)
  const angle=Math.atan2(y,h)
  const lift=Math.min(91,.046*speed*speed)*pressure
  const turn=Math.min(Math.max(0,-.092-angle),lift*dt/Math.max(.01,speed))
  const out=speed*Math.exp(-(.00115+.00151*pressure)*speed*dt)
  const planar=out*Math.cos(angle+turn)
  if(h>.001){v.x*=planar/h;v.z*=planar/h}
  else {v.x=aim.x*planar;v.z=aim.z*planar}
  v.y=out*Math.sin(angle+turn)
}

/**
 * A late cast can run out of height while the valve is still opening.
 * Reserve the fall during flight plus the vertical drop of the tightest
 * usable recovery circle. A prepared, clear swing needs no extra drag.
 */
export function brakeDemand(world:MotionWorld,p:Vector3,v:Vector3,flight:number){
  if(v.y>=-20)return 0
  const h=Math.hypot(v.x,v.z),speed=Math.hypot(h,v.y)
  const drop=-v.y*flight+speed*(speed-h)/124+1.2
  const horizon=Math.min(1.27,drop/-v.y)
  const end=p.clone().addScaledVector(v,horizon)
  end.y-=.5*G*horizon*horizon
  let roof=Math.max(world.floor(p.x,p.z),world.floor(end.x,end.z))
  if(p.y-roof>drop-7){
    const near=world.query((p.x+end.x)/2,(p.z+end.z)/2,.5*h*horizon+.66)
    const hit=sweep(near,p,end,.45,0,1.84)
    if(hit&&hit.normal.y>0)roof=Math.max(roof,hit.point.y)
  }
  // Near the height limit the first metre matters. A pure smoothstep
  // waits until the predicted shortfall is already significant. Reserve
  // room for the wrist opening and the first loaded physics slice. With
  // less airspeed the fabric has less authority over the incoming arc.
  const deficit=drop-(p.y-roof)
  const margin=Math.max(0,deficit+1.35)
  const authority=Math.max(1.83,.175*speed*ease((speed-10)/36))
  const load=margin*margin/((margin+1.1)*authority)
  return clamp(Math.max(ease(deficit/6.4),load),0,1)
}

export function brakePressure(age:number,flight:number){
  return ease((age-.021)/.119)*ease((flight+.166-age)/.19)
}

/** The membranes spend speed on drag and turn existing velocity into the
 * approaching arc. They cannot push forward from rest. Ease the lift out
 * as the loaded clutch takes over, even if the pilot keeps holding Dive. */
export function airBrake(v:Vector3,aim:Vector3,dt:number,pressure:number,untilContact:number){
  if(!(pressure>0)||v.y>=0)return
  const h=Math.hypot(v.x,v.z),speed=Math.hypot(h,v.y)
  const lift=Math.min(79,.030*speed*speed)*pressure*ease((untilContact+.042)/.091)
  const turn=Math.min(-Math.atan2(v.y,h),lift*dt/speed)
  const drag=1/(1+dt*pressure*Math.min(76/speed,.026*speed))
  const out=(h*Math.cos(turn)-v.y*Math.sin(turn))*drag
  v.y=(v.y*Math.cos(turn)+h*Math.sin(turn))*drag
  if(h>.001){v.x*=out/h;v.z*=out/h}
  else {v.x=aim.x*out;v.z=aim.z*out}
}

/** Generated daytime thermals. Geography supplies roof extents, ground and
 * water masks. This is a play model, not a measured atmospheric field. */
export function thermal(world:MotionWorld,p:Vector3) {
  const {x,y,z}=p
  if(world.water(x,z))return 0
  const alt=y-world.floor(x,z)
  if(alt<1)return 0
  // Broad patches over land, narrower and stronger plumes from large roofs.
  const field=Math.sin(x*.013+Math.cos(z*.009))*Math.sin(z*.016-Math.sin(x*.012))
  let lift=4.7*clamp((field-.52)/.48,0,1)**2*clamp(alt/22,0,1)*clamp((180-alt)/95,0,1)
  for(const b of world.query(x,z,13)) {
    if(b.anchorable===false || b.height<y-85 || b.height-b.base<5)continue
    const gap=y-roofAt(b,x,z,13)
    if(gap<=0||gap>=85)continue
    let area2=0
    const points=b.points,end=b.holes?.length?b.holes[0]*2:points.length
    for(let i=0,j=end-2;i<end;j=i,i+=2)
      area2+=(points[j]-x)*(points[i+1]-z)-(points[j+1]-z)*(points[i]-x)
    const strength=clamp((Math.abs(area2)-240)/1900,0,1)
    if(strength===0)continue
    const inside=roofAt(b,x,z)!==-Infinity?1:roofAt(b,x,z,6)!==-Infinity?.61:.22
    lift=Math.max(lift,5.4*strength*inside*clamp(gap/6,0,1)*(1-gap/85))
  }
  return lift
}

/**
 * Rotate air-relative velocity by a bounded lift impulse. Steering changes
 * direction, never magnitude. A flare spends kinetic energy, so holding
 * pitch up at low airspeed stalls. Only the ground safety assist at the
 * very bottom can inject energy. Vertical air motion is sampled separately.
 */
export function flyWing(
  velocity:Vector3,heading:Vector3,dt:number,pitch:number,bank:number,
  air:number,clearance:number,advanced:boolean
) {
  const horizontal=Math.hypot(velocity.x,velocity.z)
  const vertical=velocity.y-air-G*dt
  const speed=Math.hypot(horizontal,vertical)
  const angle=Math.atan2(vertical,horizontal)
  const stall=clamp((speed-11)/13,0,1)
  const target=-.083+pitch*.52*(pitch>0?stall:1)-.16*bank*bank
  const liftMax=Math.min(38,.038*speed*speed)*Math.cos(bank)
  const angleStep=clamp(target-angle,-.56*liftMax*dt/Math.max(.01,speed),liftMax*dt/Math.max(.01,speed))
  const turn=angle+angleStep
  const drag=(advanced?.00043:.00071)*speed*speed+.21*bank*bank
  const out=Math.max(0,speed-drag*dt)
  const planar=out*Math.max(0,Math.cos(turn))
  if(horizontal>.001){
    velocity.x*=planar/horizontal
    velocity.z*=planar/horizontal
  } else {
    velocity.x=heading.x*planar
    velocity.z=heading.z*planar
  }
  velocity.y=air+out*Math.sin(turn)
  // Cushion the final metres only. Don't arrest a fast dive in one frame.
  if(clearance<5)velocity.y=Math.max(velocity.y,Math.min((3.2-clearance)*2.6,vertical+air+34*dt))
}
