import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import type {MotionAnchor,MotionInput} from '../../src/motion'
import {Motion,raycast} from '../../src/motion'
import {CHEST,constrain} from '../../src/motion/cable'
import {avenue,block,city,north,still} from './fixtures'
const v=(x:number,y:number,z:number)=>new Vector3(x,y,z)
const dt=1/120,rest={forward:north,move:still},swing={...rest,swing:true}
const steps=(m:Motion,n:number,input:MotionInput)=>{for(let i=0;i<n;i++)m.update(dt,input)}

test('Unpowered cable has no accumulated angular drag over ten free oscillations',()=>{
  const length=30,angle=.62
  const pos=v(length*Math.sin(angle),0,0),vel=v(0,0,0)
  const line:MotionAnchor={point:v(0,CHEST+length*Math.cos(angle),0),side:1,length,age:0,tension:0,buildingId:1}
  const initial=9.81*length*(1-Math.cos(angle))
  let crossings=0
  for(let i=0;i<120*120 && crossings<20;i++){
    const x=pos.x
    vel.y-=9.81*dt
    constrain(line,pos,vel,dt,-1000,0)
    pos.addScaledVector(vel,dt)
    if(pos.x*x<0){
      crossings++
      assert.ok(Math.abs(vel.lengthSq()/(2*initial)-1)<.001,'energy drift above 0.1%')
    }
  }
  assert.equal(crossings,20)
})
test('Holding glide winds in an attached line, reverse feeds it out, release still coasts',()=>{
  function run(input:Partial<MotionInput>){
    const m=new Motion(avenue())
    m.teleport(v(0,70,0),north)
    m.setVelocity(v(0,-21,-34))
    steps(m,90,swing)
    const line=m.anchors[0]
    steps(m,66,{...swing,...input})
    assert.ok(line&&m.anchors[0]===line)
    const vel=m.vel.clone()
    m.update(dt,rest)
    assert.ok(m.vel.distanceTo(vel)<.23)
    return {length:line.length,y:m.pos.y}
  }
  const normal=run({}),reel=run({glide:true}),feed=run({move:v(0,0,1)})
  assert.ok(normal.length-reel.length>2)
  assert.ok(reel.y>normal.y+1)
  assert.ok(feed.length-normal.length>2)
  assert.ok(feed.y<normal.y-1)
})
test('A web wraps an intervening facade corner without cutting through the wall or re-firing',()=>{
  const w=city([block(1,30,-45,5,55,120),{...block(2,4,-10,8,10,100),anchorable:false}])
  let releases=0
  const m=new Motion(w,e=>{if(e.type==='release')releases++})
  m.teleport(v(-8,38,16),north)
  m.vel.set(0,0,-24)
  const point=v(30,75,-12),start=v(-8,38+CHEST,16)
  assert.ok(raycast(w,start,point)!.t>.999)
  const line:MotionAnchor={point,length:point.distanceTo(start),age:.2,buildingId:1,tension:0,side:1}
  m.anchors.push(line)
  let wrapped=0
  for(let i=0;i<55;i++){
    m.update(dt,swing)
    assert.equal(m.anchors[0],line)
    const c=m.pos.clone().add(v(0,CHEST,0))
    for(const end of [line.point,...line.bends??[]]) {
      const hit=raycast(w,c,end)
      assert.ok(!hit||hit.t>.998)
      c.copy(end)
    }
    if(line.bends?.length)wrapped++
  }
  assert.equal(releases,0)
  assert.ok(wrapped>15)
  m.vel.set(0,0,39)
  for(let i=0;i<65&&line.bends?.length;i++)m.update(dt,{forward:v(0,0,1),move:still,swing:true})
  assert.equal(m.anchors[0],line)
  assert.equal(line.bends?.length??0,0)
  assert.ok(line.point.distanceTo(v(30,75,-12))<1e-4)
})
test('Deliberate wall grip brakes to a stop, allows descent and lateral movement, and releases on jump',()=>{
  const m=new Motion(city([block(1,-50,-100,100,80,100)]))
  m.teleport(v(0,14,-16),north)
  m.setVelocity(v(0,0,-21))
  steps(m,35,{...rest,move:north})
  assert.equal(m.mode,'wallrun')
  const hold={...rest,glide:true}
  steps(m,90,hold)
  assert.ok(m.clinging)
  const at=m.pos.clone()
  steps(m,60,hold)
  assert.ok(at.distanceTo(m.pos)<1e-4)
  steps(m,60,{...hold,move:v(1,0,0)})
  assert.ok(m.pos.x>1)
  steps(m,60,{...hold,move:v(0,0,1)})
  assert.ok(m.pos.y<at.y-1)
  m.update(dt,{...hold,jump:true})
  assert.equal(m.mode,'jump')
  assert.ok(m.vel.z>9)
  assert.ok(!m.clinging)
})

test('A steep glide trades forward speed for height and eventually stalls in still air',()=>{
  const m=new Motion(city())
  m.solarLift=0
  m.teleport(v(0,150,0),north)
  m.vel.copy(v(0,0,-45))
  const up={move:still,forward:v(0,.8,-.6),glide:true}
  steps(m,180,up)
  assert.ok(m.pos.y>156)
  assert.ok(m.vel.length()<43)
  steps(m,900,up)
  const energy=.5*m.vel.lengthSq()+9.81*(m.pos.y-150)
  assert.ok(energy<.5*45*45)
  assert.ok(m.vel.y<2)
})

test('A broad warm roof provides localized lift, absent at night or over open water',()=>{
  const roof=block(8,-60,-120,120,180,23)
  const heights=[1,0].map(sun=>{
    const m=new Motion(city([roof]))
    m.solarLift=sun
    m.teleport(v(0,35,0),north)
    m.vel.copy(v(0,0,-31))
    steps(m,240,{...rest,glide:true})
    return m.pos.y
  })
  assert.ok(heights[0]>heights[1]+3)
  const water=[1,0].map(sun=>{
    const m=new Motion(city([],true))
    m.solarLift=sun
    m.teleport(v(0,35,0),north)
    m.vel.copy(v(0,0,-31))
    steps(m,240,{...rest,glide:true})
    return m.pos.y
  })
  assert.equal(water[0],water[1])
})

test('Elastic extension recovers under a lighter load, with a force-limited catch',()=>{
  const pos=v(0,35,0),vel=v(0,-17,0)
  const line:MotionAnchor={point:v(0,35+CHEST+40,0),length:40,age:0,tension:.02,buildingId:1,side:1,stretch:0}
  let peak=0,peakLoad=0
  for(let i=0;i<180;i++){
    vel.y-=9.81*dt
    const incoming=vel.y
    constrain(line,pos,vel,dt,-100,0)
    pos.addScaledVector(vel,dt)
    const load=(vel.y-incoming)/dt
    peakLoad=Math.max(peakLoad,load)
    assert.ok(load>=0&&load<112.00001)
    peak=Math.max(peak,line.stretch!)
  }
  assert.ok(peak>.3&&peak<=1.55)
  assert.ok(peakLoad>75)
  assert.ok(line.stretch!<.15)
})

test('A cast in flight cannot load the spring or apply a force, even in a steep dive',()=>{
  const m=new Motion(avenue())
  m.manualSwing=true
  m.teleport(v(0,64,0),north)
  m.setVelocity(v(0,-42,-19))
  let samples=0
  const predicted=m.vel.clone()
  while(!m.anchors.length||m.anchors[0].age<m.anchors[0].flight!){
    predicted.y-=dt*9.81
    predicted.multiplyScalar(Math.exp(-.00135*predicted.length()*dt))
    m.update(dt,swing)
    const a=m.anchors[0]
    assert.ok(a?.flight&&a.flight>.05)
    assert.equal(a.tension,0)
    assert.equal(a.stretch,0)
    assert.ok(predicted.distanceTo(m.vel)<1e-8)
    // The arm now rises before payout. Count the free-flight samples
    // separately so a late firing gesture cannot hide a stalled cast.
    assert.ok((a.windup??0)<=.2)
    assert.ok(a.flight!-(a.windup??0)<=.179001)
    assert.ok(++samples<=Math.ceil(a.flight!/dt+.00001))
  }
  steps(m,10,swing)
  assert.ok(m.anchors[0].tension>.4)
})
test('Manual release carries tangent velocity, and a held web swings back on the same pivot',()=>{
  const m=new Motion(city())
  m.manualSwing=true
  const pivot=v(0,90+CHEST,0),start=v(0,66,18)
  m.teleport(start,north)
  m.setVelocity(still)
  const anchor:MotionAnchor={point:pivot,length:30,age:.2,side:-1,buildingId:1,tension:.1,stretch:0}
  m.anchors.push(anchor)
  let crossings=0
  for(let i=0;i<1450;i++){
    const z=m.pos.z
    m.update(dt,swing)
    if(z*m.pos.z<0)crossings++
    assert.equal(m.anchors[0],anchor)
    assert.ok(m.vel.lengthSq()*.5+9.81*(m.pos.y-66)<.3)
  }
  assert.equal(crossings,2)
  const expected=m.vel.clone()
  expected.y-=9.81*dt
  expected.multiplyScalar(Math.exp(-.00185*expected.length()*dt))
  m.update(dt,rest)
  assert.equal(m.anchors.length,0)
  assert.ok(m.vel.distanceTo(expected)<1e-9)
})

test('Carrying a reel through automatic release preserves the upswing and an explicit glide still wins',()=>{
  for(const fps of [24,30,60,120,144])for(const action of ['coast','wings','toggle']){
    const m=new Motion(avenue())
    m.teleport(v(0,70,0),north)
    m.setVelocity(v(0,-21,-34))
    const f={...swing,glide:false}
    for(let k=0;k<fps*3;k++){
      f.glide=k>=.75*fps
      m.update(1/fps,f)
      if(!m.anchors.length)break
    }
    assert.equal(m.mode,'fall')
    assert.ok(m.vel.y>28)
    for(let k=0;k<.36*fps;k++) {
      m.update(1/fps,f)
      assert.equal(m.mode,'fall','the same held reel should not open wings')
    }
    if(action==='coast'){
      for(let k=0;k<.7*fps;k++)m.update(1/fps,f)
    }else if(action==='wings'){
      m.update(1/fps,{...f,swing:false})
    }else{
      m.update(1/fps,{...f,glide:false})
      m.update(1/fps,f)
    }
    assert.equal(m.mode,'glide')
  }
})
