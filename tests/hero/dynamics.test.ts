import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Quaternion, Vector3 } from 'three'
import { BodyDynamics } from '../../src/hero/dynamics'
import { type Clock, movement } from '../../src/hero/movement'
import { type Pose, type Side, SIDES, gripContact, resetScratch, smooth } from '../../src/hero/pose'
import { motion, suit } from './fixture'

const up=new Vector3(0,1,0)
const dt=1/120
const clock=(side:Side):Clock=>({time:0,stride:0,heading:0,bank:0,previousSide:side,response:new BodyDynamics()})
const anchor=(side:Side)=>({point:new Vector3(14*side,33,-24),side,tension:0,age:0,length:42,buildingId:1})
const facing=(p:Pose,v:Vector3)=>v.clone().applyQuaternion(p.orientation).add(p.base)
function palm(p:Pose,side:Side){
  const finger=p.hands.get(side)!.digits[2].bones
  return facing(p,finger[0].position.clone().lerp(finger[1].position,gripContact))
}

test('Free fall adds no joint load and a catch travels from shoulder through ribs to pelvis before release',()=>{
  const response=new BodyDynamics(),line=anchor(1)
  const s=motion({mode:'fall',grounded:false})
  const arrivals=[0,0,0]
  let kick=0,rebound=0
  for(let frame=0;frame<=240;frame++){
    resetScratch()
    const time=frame*dt
    const loaded=time>.25&&time<=.55
    s.mode=loaded?'swing':'fall'
    s.anchors=loaded?[line]:[]
    line.tension=+loaded
    line.age=Math.max(0,time-.25)
    // The first quarter second is ballistic. Apply a constant upward
    // force for 300 ms, then release at the resulting velocity.
    s.vel.set(0,-9.81*time+59*Math.min(.30,line.age),-31)
    response.advance(s,0,dt,!frame)
    const values=[response.force,response.rib,response.hip]
    if(time<=.25)assert.ok(response.wind>.2&&values.every(x=>Math.abs(x)<1e-6))
    for(const [j,value] of values.entries()){
      if(value>.45&&!arrivals[j])arrivals[j]=time
      assert.ok(value>-.28&&value<1.25)
    }
    kick=Math.max(kick,response.kick)
    rebound=Math.min(rebound,response.kick)
  }
  const [shoulder,ribs,pelvis]=arrivals
  assert.ok(shoulder>.25&&shoulder<.34)
  assert.ok(ribs>shoulder+.036&&pelvis>ribs+.058&&pelvis<.56)
  assert.ok(kick>.65&&rebound<-.65)
  assert.ok(Math.abs(response.hip)<.01&&Math.abs(response.kick)<.01)
})

test('The first swing frame after a snap retains its boot inertia on the next tick',()=>{
  const {rig}=suit(),c=clock(1),line=anchor(1)
  const s=motion({mode:'swing',grounded:false,vel:new Vector3(0,-8,-41),anchors:[line]})
  const initial=new Map<string,Quaternion>()
  for(let frame=0;frame<2;frame++){
    resetScratch()
    c.time=s.age=line.age=frame*dt
    c.response!.advance(s,0,dt,!frame)
    movement(rig,s,c)
    for(const [name,joint] of rig.joints){
      if(!frame)initial.set(name,joint.local.clone())
      else assert.ok(initial.get(name)!.angleTo(joint.local)<.048,name)
    }
  }
})

// The torso follows a circular path past one fixed, slightly off-axis
// anchor. Repeat in a rotated world to catch mixed local/world forces.
function arc(hz:number,side:Side,heading=0,animated=true){
  const {rig}=suit(),c=clock(side),line=anchor(side)
  if(!animated)c.response=undefined
  const s=motion({mode:'swing',grounded:false,anchors:[line]})
  const radius=41,rate=1.01
  c.heading=heading
  line.point.set(side*8,radius+1.32,0).applyAxisAngle(up,-heading)
  line.length=Math.hypot(radius,8)
  const samples=[]
  for(let frame=0;frame<=hz*1.9;frame++){
    resetScratch()
    const t=frame/hz,angle=(t-.86)*rate
    s.pos.set(0,radius*(1-Math.cos(angle)),-radius*Math.sin(angle)).applyAxisAngle(up,-heading)
    s.vel.set(0,Math.sin(angle),-Math.cos(angle)).multiplyScalar(radius*rate).applyAxisAngle(up,-heading)
    c.time=s.age=line.age=t
    c.bank=s.roll=.113*Math.sin(t*2.12)
    c.load=c.trail=line.tension=.84*smooth(.07,.32,t)
    c.response?.advance(s,heading,1/hz,!frame)
    movement(rig,s,c)
    if(t>1.34){
      const first=palm(rig,side),second=palm(rig,side===1?-1:1)
      const axis=line.point.clone().sub(s.pos).applyAxisAngle(up,heading).sub(first).normalize()
      const spacing=second.sub(first)
      assert.ok(Math.abs(spacing.dot(axis)-.111)<.003)
      assert.ok(spacing.cross(axis).length()<.001,'glove slipped on the web')
    }
    const marker=(name:string)=>facing(rig,rig.at(name).position)
    samples.push([marker('head'),marker('wrist_L'),marker('wrist_R'),marker('foot_L'),marker('foot_R'),
      marker('lowerleg_L'),marker('lowerleg_R')])
  }
  return samples
}

test('The moving suit keeps both grips on the strand and reproduces the arc at 30, 60 and 120 Hz',()=>{
  for(const side of SIDES){
    const fine=arc(120,side),still=arc(120,side,0,false)
    let kick=0
    for(const [i,sample] of fine.entries()){
      if(i>160)for(const j of [3,4])kick=Math.max(kick,sample[j].distanceTo(still[i][j]))
    }
    assert.ok(kick>.12&&kick<.58,'trailing boots should respond to the arc')
    for(const rate of [30,60,120]){
      const samples=arc(rate,side,1.13)
      for(const [i,sample] of samples.entries())for(const [j,position] of sample.entries()){
        const difference=position.distanceTo(fine[i*(120/rate)][j])
        const tolerance=rate===120?.0001:j<3?.023:j<5?.037:.058
        assert.ok(difference<tolerance,'marker '+j+' differed by '+difference+' m at '+rate+' Hz')
      }
    }
  }
})

test('A dive cuts with the last casting hand, then both sleeves open under air pressure',()=>{
  const {rig}=suit(),s=motion({mode:'dive',grounded:false})
  for(const side of SIDES){
    const c=clock(side),previous=new Map<string,Quaternion>()
    for(let frame=0;frame<=240;frame++){
      resetScratch()
      const t=frame*dt
      s.vel.set(0,-10-36*t,-24)
      c.time=s.age=t
      c.bank=s.roll=.24*Math.sin(3*t)
      c.response!.advance(s,0,dt,!frame)
      movement(rig,s,c)
      const lead=rig.arms.get(side)!.end.position,other=rig.arms.get(side===1?-1:1)!.end.position
      for(const arm of rig.arms.values()){
        assert.ok(arm.lower.position.distanceTo(rig.head.position)>.24)
        assert.ok(arm.end.position.distanceTo(rig.head.position)>.24)
      }
      if(frame===54)assert.ok(lead.y>other.y+.55&&lead.y>rig.head.position.y)
      if(frame===240)assert.ok(Math.abs(lead.x-other.x)>.87&&Math.abs(lead.y-other.y)<.09)
      for(const [name,joint] of rig.joints){
        const prior=previous.get(name)
        if(prior){
          assert.ok(prior.angleTo(joint.local)<.15,name+' at '+t)
          prior.copy(joint.local)
        } else previous.set(name,joint.local.clone())
      }
    }
  }
})

test('Reversing the turn leads with the mask while the hips continue the previous swing',()=>{
  const {rig}=suit(),c=clock(1),line=anchor(1)
  line.tension=1
  const s=motion({mode:'swing',grounded:false,anchors:[line],vel:new Vector3(0,-17,-31)})
  const last=new Quaternion()
  for(let frame=0;frame<=96;frame++){
    resetScratch()
    c.time=line.age=s.age=2+frame*dt
    c.heading=.022*(frame<32?frame:64-frame)
    const response=c.response!
    response.advance(s,c.heading,dt,!frame)
    movement(rig,s,c)
    const mask=rig.orientation.clone().multiply(rig.head.rotation)
    if(frame)assert.ok(last.angleTo(mask)<.11,'mask snapped at '+frame)
    last.copy(mask)
    if(frame===16)assert.ok(response.look>.65&&response.lag<.15)
    if(frame===46)assert.ok(response.look<-.5&&response.lag>.14)
    if(frame===96)assert.ok(response.lag<-.25)
  }
})

test('The long swing pumps both legs under load and settles on a slack line',()=>{
  function excursion(loaded:boolean){
    const {rig}=suit(),c=clock(1),line=anchor(1)
    const vel=loaded?new Vector3(0,-8,-41):new Vector3(0,0,-4)
    const s=motion({mode:'swing',grounded:false,vel,anchors:[line]})
    const boots=[[] as number[],[] as number[]]
    // Hold the input geometry fixed to isolate the leg oscillation.
    for(let frame=0;frame<=480;frame++){
      resetScratch()
      c.time=s.age=line.age=2+frame*dt
      line.tension=loaded?.84:0
      c.response!.advance(s,0,dt,!frame)
      movement(rig,s,c)
      if(frame>=60)for(const [j,i] of SIDES.entries()){
        boots[j].push(facing(rig,rig.legs.get(i)!.end.position).z)
      }
    }
    return boots.map(values=>Math.max(...values)-Math.min(...values))
  }
  const low=excursion(false),high=excursion(true)
  for(let i=0;i<2;i++)assert.ok(low[i]<.12&&high[i]>.22&&high[i]<.83)
})

test('Letting out the line transfers the bent knee through a long, unloaded swing',()=>{
  for(const side of SIDES)for(const hz of [24,60,120]){
    const {rig}=suit(),c=clock(side),dt=1/hz
    const line={...anchor(side),length:70,age:1.52,tension:.084,point:new Vector3(side*18,65,-16)}
    const s=motion({mode:'swing',grounded:false,vel:new Vector3(0,-5,-35),anchors:[line],feeding:true,reelSpeed:-8.5})
    const heights:number[]=[],turn:number[]=[]
    let jump=0,last:Vector3|undefined
    for(let i=0;i<hz*2.12;i++){
      resetScratch()
      c.time+=dt;line.age+=dt;s.age+=dt
      c.response!.advance(s,0,dt,i===0)
      movement(rig,s,c)
      const lead=facing(rig,rig.legs.get(side)!.end.position)
      const other=facing(rig,rig.legs.get(side===1?-1:1)!.end.position)
      heights.push(lead.y-other.y)
      turn.push(facing(rig,rig.head.position).x)
      if(last)jump=Math.max(jump,last.distanceTo(lead)*hz)
      last=lead
    }
    assert.ok(Math.max(...heights)>.21&&Math.min(...heights)<-.19,'height differential '+[Math.max(...heights),Math.min(...heights)])
    assert.ok(Math.max(...turn)-Math.min(...turn)>.048)
    assert.ok(jump<5.6,'abrupt ankle travel '+jump)
  }
})

// A jump over the park can close on a hook 120 m away for two seconds
// before the web carries significant weight. Both hands have already
// joined but the legs still need to follow the change of flight path.
test('A long shallow first swing exchanges the high knee as it crests, even with only take-up tension',()=>{
  for(const side of SIDES)for(const hz of [24,30,60,120,144]){
    const {rig}=suit(),c=clock(side)
    const line={...anchor(side),point:new Vector3(70.6*side,66.8,-70.9),flight:.252,windup:.114}
    const s=motion({mode:'swing',grounded:false,anchors:[line]})
    const h=1/hz
    let min=1,max=-1,fastest=0,mask=0
    const last=new Vector3(),initial=new Quaternion()
    for(let k=0;k<=2.96*hz;k++){
      resetScratch()
      const t=c.time=line.age=s.age=k*h
      const loaded=Math.max(0,t-2.09)
      s.pos.set(0,11.65*t-4.905*t*t+7.4*loaded*loaded,-14.6*t-3.18*t*t)
      s.vel.set(0,11.65-9.81*t+14.8*loaded,-14.6-6.36*t)
      line.tension=.1*smooth(.25,.36,t)+.63*smooth(2.06,2.94,t)
      line.length=line.point.distanceTo(s.pos)
      c.response!.advance(s,0,h,!k)
      movement(rig,s,c)
      const shoe=facing(rig,rig.legs.get(side)!.end.position)
      const foot=facing(rig,rig.legs.get(side===1?-1:1)!.end.position)
      if(t>.55){
        min=Math.min(min,shoe.y-foot.y)
        max=Math.max(max,shoe.y-foot.y)
        fastest=Math.max(fastest,shoe.distanceTo(last)*hz)
        if(t>.72&&t-h<=.72)initial.copy(rig.orientation).multiply(rig.head.rotation)
        if(t>.81)mask=Math.max(mask,initial.angleTo(rig.orientation.clone().multiply(rig.head.rotation)))
      }
      last.copy(shoe)
    }
    assert.ok(max>.31&&min<-.15,'ankle height difference '+[max,min])
    assert.ok(fastest<6.2,'ankle speed '+fastest)
    assert.ok(mask>.14,'mask arc '+mask)
  }
})
