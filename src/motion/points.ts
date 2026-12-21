import {Vector3} from 'three'
import {wallPatch,wallStillThere} from './rebound'
import {streetLift,hopToClear,liftOff,riseSpeed,pullBounds,shortStep,stepTime} from './pullStreet'
import {castTime} from './cast'
import {CHEST} from './cable'
import {roofAt,sweep,touches} from './geometry'
import type {MotionAnchor,MotionBuilding,MotionWorld,PointTarget} from './types'

const range=156
// A shoulder starts the throw. The second cartridge opens just after the
// first. Keep the entry ballistic until both tips have reached their pins.
const leadTime=.077,trailTime=.1
const clamp=(x:number,a:number,b:number)=>Math.max(a,Math.min(x,b))
const up=new Vector3(0,1,0)
type Ranked={score:number,target:PointTarget}
type Picks={ranked:Ranked[],held?:PointTarget,ahead?:PointTarget}

/** During a dive the view can cross a facade just below the marked lip.
 * Hidden lamps and roofs behind it can fill the entire shortlist. Reserve
 * the nearest centred rim and allow a little more drift for a prior mark.
 * Measure aim at the exposed pin, before the setback for the boots. */
function keepRim(picks:Picks,t:PointTarget,p:Vector3,look:Vector3,pitch:number,prior?:PointTarget){
  if(!t.pin)return
  const x=t.pin.x-p.x,z=t.pin.z-p.z
  const along=x*look.x+z*look.z,side=Math.abs(z*look.x-x*look.z)
  if(side>.24*along||Math.abs(Math.atan2(t.pin.y-p.y-CHEST,along)-pitch)>.52)return
  if(side<.12*along&&(!picks.ahead||t.distance<picks.ahead.distance))picks.ahead=t
  // Several storeys can share one survey id. Accept movement along the
  // same edge, never a neighbouring tier or a newly streamed setback.
  if(!prior||Math.abs(t.pos.y-prior.pos.y)>.25||Math.abs(t.edge.dot(prior.edge))<.99)return
  const across=(t.pos.x-prior.pos.x)*t.edge.z-(t.pos.z-prior.pos.z)*t.edge.x
  if(Math.abs(across)>.25)return
  if(!picks.held||t.pos.distanceToSquared(prior.pos)<picks.held.pos.distanceToSquared(prior.pos))picks.held=t
}

function add(picks:Picks,t:PointTarget,p:Vector3,look:Vector3,pitch:number,speed:number,prior?:PointTarget) {
  const dx=t.pos.x-p.x,dz=t.pos.z-p.z,dy=t.pos.y-p.y-CHEST
  const distance=Math.sqrt(dx*dx+dy*dy+dz*dz)
  const forward=dx*look.x+dz*look.z,right=dz*look.x-dx*look.z
  if(distance<6.4||distance>range||forward<Math.max(3,.18*speed)||Math.abs(right)>2.5+.77*forward)return
  const angle=Math.atan2(dy,Math.hypot(dx,dz))-pitch
  if(Math.abs(angle)>.94)return
  const ideal=Math.min(104,38+speed*1.17)
  const holds=t.kind===prior?.kind&&t.id===prior.id&&t.pos.distanceToSquared(prior.pos)<4.5**2
  t.distance=distance
  if(t.kind==='ledge')keepRim(picks,t,p,look,pitch,holds?prior:undefined)
  // Mild hysteresis keeps the target from flickering between close eaves.
  // A slightly oblique rim in the centre of the lens is preferable to
  // a perfectly aligned roof far below it. Keep those distant options
  // available if the player is gliding above the whole neighbourhood.
  const outside=Math.max(0,Math.abs(angle)-.35)
  const score=Math.abs(right)/(forward+5)*1.45+.86*Math.abs(angle)+Math.abs(distance-ideal)/ideal*.188+outside*1.94
    +Math.max(0,distance-116)*.0025-(holds?.125:0)-(t.kind==='rail'?.175:t.kind==='fixture'?.098:0)
  const list=picks.ranked,size=list.length
  if(size===18&&list[size-1].score<=score)return
  let i=size
  while(i>0&&list[i-1].score>score)i--
  list.splice(i,0,{target:t,score})
  if(size===18)list.pop()
}

/** Choose the near lip, allowing either winding for authored roof props. The
 * pins hit the visible corner while the boots land on its horizontal top. */
function rims(b:MotionBuilding,p:Vector3,look:Vector3,visit:(t:PointTarget)=>void) {
  if(b.anchorable===false||b.height<p.y-range||b.base>p.y+range)return
  const a=b.points
  const kind=b.pointKind??(b.id< -1_000_000?'fixture':'ledge')
  const end=b.holes?.length?2*b.holes[0]:a.length
  for(let i=0,j=end-2;i<end;j=i,i+=2){
    const x=a[j],z=a[j+1],ex=a[i]-x,ez=a[i+1]-z
    const l2=ex*ex+ez*ez
    if(l2<(kind==='fixture'?1.13:2.56))continue
    const length=Math.sqrt(l2),u=ex/length,v=ez/length
    const dx=x-p.x,dz=z-p.z
    const facing=dz*u-dx*v
    if(Math.abs(facing)<.15||Math.abs(facing)>range)continue
    const across=look.x*v-look.z*u
    // Where the view crosses this line. At grazing angles use the nearest
    // point to an aim point ahead, rather than sliding to a far corner.
    const margin=Math.min(.72,.43*length)
    const at=Math.abs(across)>.19?-(dz*look.x-dx*look.z)/across:
      (look.x*48-dx)*u+(look.z*48-dz)*v
    const s=clamp(at,margin,length-margin)
    const xx=x+u*s,zz=z+v*s
    if((xx-p.x)*look.x+(zz-p.z)*look.z<2)continue
    const nx=-v*Math.sign(facing),nz=u*Math.sign(facing)
    const setback=kind==='fixture'?.45:.68
    const px=xx+nx*setback,pz=zz+nz*setback
    if(!touches(b,px,pz)||touches(b,xx-.06*nx,zz-.06*nz))continue
    const y=roofAt(b,px,pz),lip=roofAt(b,xx,zz,.001)
    if(!Number.isFinite(y+lip)||Math.abs(lip-y)>.22)continue
    const edge=new Vector3(u,0,v)
    if(edge.z*look.x-edge.x*look.z<0)edge.negate()
    visit({pos:new Vector3(px,y,pz),pin:new Vector3(xx-.014*nx,lip+.026,zz-.014*nz),
      edge,distance:0,id:b.id,kind})
  }
}

export interface PullPath {
  target:PointTarget
  from:Vector3
  entry:Vector3
  velocity:Vector3
  airborne:boolean
  hop?:number
  arch?:number
  step?:{span:number,brake:number}
  control1:Vector3
  control2:Vector3
  heading:Vector3
  turnTime:number
  flight:number
  duration:number
  exitSpeed:number
  timing?:Float64Array
}

/** Pay for a very steep pull with travel time. The ordinary cubic is
 * untouched up to 55 m/s. Stretch the part that would accelerate past
 * that speed, keeping the initial tangent, landing and collision path.
 * This avoids a fast drop outrunning the wind-up or stopping abruptly. */
const divisions=36
function timePull(path:PullPath){
  const duration=path.duration-path.flight
  const incoming=path.velocity.length()
  if(path.entry.distanceToSquared(path.target.pos)<16**2&&incoming<20)return path
  const a=path.control1.clone().sub(path.entry)
  const b=path.control2.clone().sub(path.control1)
  const c=path.target.pos.clone().sub(path.control2)
  const derivative=new Vector3()
  let scale=1,elapsed=0
  for(let j=0;j<=divisions;j++){
    const t=j/divisions,wall=path.target.kind==='wall'
    const u=t+(wall?t*t:.61*t*t*t)*(1-t),v=1-u
    derivative.copy(a).multiplyScalar(v*v).addScaledVector(b,2*v*u).addScaledVector(c,u*u)
    // The derivative is divided by three until the final speed below.
    if(path.arch)derivative.y+=(32/3)*path.arch*u*v*(1-2*u)
    const speed=derivative.length()*3*(1+(wall?t*(2-3*t):.61*t*t*(3-4*t)))/duration
    const soft=55+Math.max(0,incoming-53)*(1-t)**4
    const next=speed<=soft?1:speed/(soft+11*Math.tanh((speed-soft)/11))
    if(j)elapsed+=duration*.5*(scale+next)/divisions
    if(!path.timing&&next>1.0001){
      const table=path.timing=new Float64Array(2*(divisions+1))
      for(let i=0;i<j;i++){
        table[2*i]=duration*i/divisions
        table[2*i+1]=1/duration
      }
    }
    if(path.timing){
      path.timing[j*2]=elapsed
      path.timing[j*2+1]=1/(duration*next)
    }
    scale=next
  }
  if(path.timing)path.duration=path.flight+elapsed
  return path
}

/** Inverse of the clock above. Match the local speed on both sides of
 * a sample so the hands and the lens do not feel discrete gear changes. */
function progress(path:PullPath,t:number){
  if(t>=path.duration)return 1
  const table=path.timing,time=t-path.flight
  if(!table)return time/(path.duration-path.flight)
  let i=0,j=divisions
  while(i+1<j){
    const k=(i+j)>>1
    if(time<table[2*k])j=k
    else i=k
  }
  const span=table[2*j]-table[2*i]
  const a=(time-table[2*i])/span,b=1-a
  return (i+a*a*(1+2*b))/divisions+
    a*b*span*(b*table[2*i+1]-a*table[2*j+1])
}

/** Continue on the incoming trajectory until contact. After the catch a
 * curved two-hand pull takes the feet above the lip and back down onto it.
 * The late easing leaves enough contact speed for a deliberate compression. */
export function samplePull(path:PullPath,t:number,out:Vector3) {
  if(t<=path.flight) {
    out.copy(path.from).addScaledVector(path.velocity,stepTime(t,path.step))
    if(path.hop)out.y+=liftOff(path.hop,t)
    else if(path.airborne)out.y-=4.905*t*t
    return out
  }
  const a=progress(path,t)
  // A wall arrest has to remove the entire inward velocity. At u=1
  // the derivative of a+a²(1-a) is zero, so a boot never stops instantly.
  const u=a+(path.target.kind==='wall'?a*a:.61*a*a*a)*(1-a),v=1-u
  out.copy(path.entry).multiplyScalar(v*v*v).addScaledVector(path.control1,3*v*v*u)
    .addScaledVector(path.control2,3*v*u*u).addScaledVector(path.target.pos,u*u*u)
  if(path.arch)out.y+=16*path.arch*(u*v)**2
  return out
}

export function pinPair(path:PullPath):MotionAnchor[] {
  const t=path.target
  const pin=t.pin??t.pos
  const across=t.edge.clone()
  if(across.z*path.heading.x-across.x*path.heading.z<0)across.negate()
  const chest=path.from.clone().addScaledVector(up,CHEST)
  // A hanging shoulder can travel almost half a turn. Reserve time to
  // brake the arm before firing, using the turn or leg drive if present.
  // Leave the catch time and the body's trajectory unchanged.
  const prepare=path.hop?path.turnTime:Math.max(.098-leadTime,path.turnTime)
  return ([-1,1] as const).map(side=>{
    const point=pin.clone().addScaledVector(across,(t.kind==='rail'?.075:.21)*side)
    const windup=prepare+(side===(t.id%2===0?1:-1)?leadTime:trailTime)
    return {point,length:chest.distanceTo(point),age:0,side,tension:0,buildingId:t.id,flight:path.flight,windup}
  })
}

function clear(world:MotionWorld,bodies:readonly MotionBuilding[],path:PullPath,pins:MotionAnchor[]) {
  const start=path.from.clone().addScaledVector(up,CHEST)
  const p=path.from.clone(),q=new Vector3()
  for(const a of pins){
    if(sweep(bodies,start,a.point))return false
    samplePull(path,a.windup!,q).addScaledVector(up,CHEST)
    if(sweep(bodies,q,a.point))return false
  }
  const n=Math.ceil(path.duration*11)+5,before=path.hop?5:path.airborne?2:1
  for(let i=1-before;i<=n;i++){
    const time=i<0?path.flight*(1+i/before):path.flight+(path.duration-path.flight)*i/n
    samplePull(path,time,q)
    const hit=sweep(bodies,p,q,.4,0,1.85)
    if(hit&&!(i===n&&hit.t>=.9999&&hit.normal.y>.99&&hit.building.id===path.target.id))return false
    if(q.y+.035<world.floor(q.x,q.z))return false
    p.copy(q)
  }
  return true
}

function plan(world:MotionWorld,near:readonly MotionBuilding[],pos:Vector3,vel:Vector3,airborne:boolean,
    t:PointTarget,facing?:Vector3,assisted=false,hop?:{speed:number,time:number}):PullPath|undefined{
  // The camera can orbit independently on a perch. A long turn needs
  // time to plant the far foot and get both shoulders behind the shot.
  const dir=t.pos.clone().sub(pos).setY(0).normalize()
  const yaw=facing?Math.acos(clamp(dir.dot(facing),-1,1)):0
  const turnTime=Math.max(Math.max(0,yaw-.57)/11.8,(hop?.time??0)-leadTime)
  const flight=castTime(t.distance)+.09+turnTime
  const step=hop?shortStep(world,pos,vel,flight):undefined
  const entry=pos.clone().addScaledVector(vel,stepTime(flight,step))
  if(hop)entry.y+=liftOff(hop.speed,flight)
  else if(airborne)entry.y-=4.905*flight**2
  const delta=t.pos.clone().sub(entry)
  const length=delta.length(),speed=vel.length()
  const heading=delta.clone().setY(0)
  const h=heading.length()
  if(h<1.2||length<4)return
  heading.normalize()
  const pull=clamp(.16+length/(45+Math.min(speed*.51,28)),.345,3.45)
  const c1=entry.clone().addScaledVector(vel,(1-(step?.brake??0))*Math.min(pull/3,length*.38/Math.max(.1,speed)))
  if(hop)c1.y+=riseSpeed(hop.speed,flight)*pull/3
  else if(airborne)c1.y-=9.81*flight*pull/3
  const n=t.normal
  const c2=t.pos.clone()
  if(n){
    const approach=-delta.dot(n)
    if(approach<2.34)return
    // Decelerate perpendicular to the glass. The last few metres carry
    // the soles in first, ready to load the knees and push back out.
    c2.addScaledVector(n,clamp(.24*approach,1.7,9.8))
    c2.y+=clamp(-.045*delta.y,-1.36,2.1)
  }else{
    c2.addScaledVector(heading,-clamp(.24*h,.9,15))
    c2.y+=clamp(1.25+.052*length+.03*Math.abs(delta.y),1.8,11)
  }
  const path:PullPath={target:t,from:pos.clone(),velocity:vel.clone(),airborne,entry,heading,turnTime,
    control1:c1,control2:c2,duration:flight+pull,flight,exitSpeed:clamp(35+.42*speed+.07*length,37,68)}
  if(hop)path.hop=hop.speed
  if(step)path.step=step
  if(!airborne)c1.y+=Math.min(6,1.6+length*.042)
  const pins=pinPair(path),bounds=pullBounds(path,pins)
  const corridor=near.length>16?world.query(bounds.x,bounds.z,bounds.radius):near
  if(!clear(world,corridor,path,pins)){
    // A small flare avoids a parapet when leaving a roof or arriving steeply.
    c1.y=Math.max(c1.y,entry.y+2.25,entry.y+delta.y*.24)
    c2.y+=Math.min(5,length*.065)
    if(!clear(world,corridor,path,pins))return
  }
  timePull(path)
  if(!world.obstacles)return path
  const lift=streetLift(world,path,pins,samplePull,bounds)
  if(!lift)return path
  if(lift.wall&&!assisted&&n&&t.pin&&lift.wall<=Math.min(.4*h,7)){
    // Keep the same face and horizontal aim. Check the higher patch for
    // windows, a setback or a roof edge before moving the two anchors.
    const raise=lift.wall+.094
    const high={...t,pos:t.pos.clone(),pin:t.pin.clone()}
    high.pos.y+=raise
    high.pin.y+=raise
    high.distance=pos.clone().addScaledVector(up,CHEST).distanceTo(high.pin)
    if(wallStillThere(world,high)){
      const over=plan(world,near,pos,vel,airborne,high,facing,true)
      if(over)return over
    }
  }
  if(lift.wall||lift.arch>Math.min(.092*length+.58,4.3)){
    if(!airborne&&!assisted&&lift.hop<2.46)
      return plan(world,near,pos,vel,true,t,facing,true,hopToClear(lift.hop,lift.wait))
    return
  }
  path.arch=lift.arch*1.06+.034
  path.duration=flight+pull
  path.timing=undefined
  timePull(path)
  if(clear(world,corridor,path,pins)&&!streetLift(world,path,pins,samplePull,bounds))return path
}

export function findPull(world:MotionWorld,p:Vector3,vel:Vector3,grounded:boolean,look:Vector3,
    pitchY:number,prior?:PointTarget,facing?:Vector3,allowWall=false):PullPath|undefined {
  const picks:Picks={ranked:[]},speed=vel.length()
  const pitch=Math.asin(clamp(pitchY,-1,1))
  const offer=(t:PointTarget)=>add(picks,t,p,look,pitch,speed,prior)
  for(const t of world.perches?.(p.x,p.z,range)??[])offer(t)
  const bodies=world.query(p.x,p.z,range+5)
  for(const b of bodies)rims(b,p,look,offer)
  for(const {target} of picks.ranked){
    const path=plan(world,bodies,p,vel,!grounded,target,facing)
    if(path)return path
  }
  // A reserve still has to clear both shots and the whole landing arc.
  // By the time the pins bite, a fast approach may have passed the lip.
  for(const target of [picks.held,picks.ahead]){
    if(!target||picks.ranked.some(r=>r.target===target))continue
    const path=plan(world,bodies,p,vel,!grounded,target,facing)
    if(path&&path.heading.dot(look)>.86)return path
    if(target===picks.ahead)break
  }
  // A wall is a fallback. Do not steal the lamp or roof the player had
  // in view or rerank any of the ordinary point-launch paths.
  if(allowWall){
    const t=wallPatch(world,bodies,p,look,pitch,vel,grounded)
    if(t)return plan(world,bodies,p,vel,!grounded,t,facing)
  }
}
