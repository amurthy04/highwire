/** Run with node --import tsx tools/motion/benchmark.ts. Motion only, no renderer.
 * Virtual 120 Hz controller, 60 Hz chase camera. Camera velocities are world
 * velocities evaluated at display rate, not instantaneous spring derivatives. */
import {Vector3} from 'three'
import type {MotionAnchor,MotionInput} from '../../src/motion'
import {Motion,raycast} from '../../src/motion'
import {CHEST,constrain} from '../../src/motion/cable'
import {ChaseCamera} from '../../src/engine/camera'
import type {Control} from '../../src/engine/input'
import {avenue,block,city,north,still} from '../../tests/motion/fixtures'

const v=(x:number,y:number,z:number)=>new Vector3(x,y,z)
const dt=1/120,rest={forward:north,move:still}
const r=(x:number)=>Math.round(x*100000)/100000
function pendulum() {
  const length=30,angle=.62
  const pos=v(length*Math.sin(angle),0,0),vel=v(0,0,0)
  const line:MotionAnchor={point:v(0,CHEST+length*Math.cos(angle),0),side:1,length,age:0,tension:0,buildingId:1}
  const initial=9.81*length*(1-Math.cos(angle))
  const speeds:number[]=[]
  for(let i=0;i<120*120 && speeds.length<20;i++){
    const x=pos.x
    vel.y-=9.81*dt
    constrain(line,pos,vel,dt,-1000,0)
    pos.addScaledVector(vel,dt)
    if(pos.x*x<0)speeds.push(vel.length())
  }
  return {bottomCrossings:speeds.length,firstMps:r(speeds[0]),lastMps:r(speeds.at(-1)!),energyRetainedPct:r(50*speeds.at(-1)!**2/initial)}
}
function coast(input:Partial<MotionInput>) {
  const m=new Motion(avenue())
  m.teleport(v(0,70,0),north)
  m.setVelocity(v(0,-21,-34))
  for(let i=0;i<156;i++)m.update(dt,{...rest,swing:true,...(i>=90?input:{})})
  return {lineM:r(m.anchors[0]?.length??-1),altitudeM:r(m.pos.y),speedMps:r(m.vel.length())}
}
function corner() {
  // A moving point passing an edge of the neighbouring wall, with a real
  // principal anchor 26 m beyond that edge. No manual reattachment.
  const b=block(1,30,-45,5,55,120)
  const occluder={...block(2,4,-10,8,10,100),anchorable:false}
  const world=city([b,occluder])
  let releases=0,blocked=0,bentFrames=0
  const m=new Motion(world,e=>{if(e.type==='release')releases++})
  m.teleport(v(-8,38,16),north)
  m.vel.set(0,0,-24)
  const point=v(30,75,-12)
  const line:MotionAnchor={point,length:point.distanceTo(v(-8,38+CHEST,16)),age:.2,buildingId:1,tension:0,side:1}
  m.anchors.push(line)
  for(let i=0;i<55;i++){
    m.update(dt,{...rest,swing:true})
    if(m.anchors[0]!==line)break
    if('bends' in line && (line.bends as unknown[]).length)bentFrames++
    const hit=raycast(world,m.pos.clone().add(v(0,CHEST,0)),line.point)
    if(hit&&hit.t<.998)blocked++
  }
  return {releases,blocked,bentFrames}
}
function camera(){
  const world=city(),m=new Motion(world)
  const cam=new ChaseCamera(world)
  const input:Control={...rest,forward:north.clone(),move:still.clone(),yaw:0,pitch:0,horizontal:0,vertical:0,zoom:0,strike:false,snare:false,surge:false}
  m.teleport(v(0,42,0),north)
  m.setVelocity(v(0,-37,-24))
  cam.resize(1920,1080);cam.reset(m)
  let maxDelta=0,maxCenter=0
  let before=cam.lens.position.clone(),prevV:Vector3|null=null
  for(let i=0;i<150;i++){
    const dt=1/60
    cam.steer(dt,m,input)
    const grounded=m.grounded
    m.update(dt,input)
    if(!grounded&&m.grounded)cam.land(Math.min(1,m.impact/35))
    cam.update(dt,m)
    const now=cam.lens.position
    const speed=now.clone().sub(before).multiplyScalar(60)
    if(prevV)maxDelta=Math.max(maxDelta,Math.abs(speed.y-prevV.y))
    before.copy(now);prevV=speed
    maxCenter=Math.max(maxCenter,Math.abs(m.pos.clone().add(v(0,1,0)).project(cam.lens).y))
  }
  return {maxVerticalVelocityChangeMps:r(maxDelta),maxCenterOffsetNdc:r(maxCenter)}
}
function street() {
  const world=avenue()
  let attachments=0,groundFrames=0,peak=0
  const m=new Motion(world,e=>{if(e.type==='attach')attachments++})
  m.teleport(v(0,0,0),north)
  const input={...rest,swing:true}
  for(let i=0;i<7200;i++) {
    m.update(dt,input)
    if(m.grounded)groundFrames++
    peak=Math.max(peak,m.pos.y)
  }
  return {attachments,groundFrames,peakM:r(peak),travelM:r(-m.pos.z)}
}
const sample=street()
const timings:number[]=[]
for(let i=0;i<15;i++){
  const start=performance.now()
  street()
  timings.push((performance.now()-start)*1000/7200)
}
timings.sort((a,b)=>a-b)
console.log(JSON.stringify({pendulum:pendulum(),corner:corner(),coast:coast({}),winch:coast({glide:true}),feed:coast({move:v(0,0,1)}),landingCamera:camera(),avenue60s:sample,medianSyntheticMicrosecondsPerSubstep:r(timings[7])},null,2))
