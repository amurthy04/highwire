import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {Motion,raycast} from '../../src/motion'
import {ChaseCamera} from '../../src/engine/camera'
import {controlsAtPhysicsRate} from '../../src/engine/steps'
import type {Control} from '../../src/engine/input'
import {Arena} from '../../src/combat/arena'
import {block,city,north} from './fixtures'

function input():Control {
  return {forward:north.clone(),move:new Vector3(),horizontal:0,vertical:0,
    yaw:0,pitch:0,zoom:0,strike:false,snare:false,surge:false}
}

test('Holding a turn after a fast dive keeps steering the same way without braking the fall',()=>{
  const world=city()
  for(const hz of [24,30,60,120,144])for(const side of [-1,1]){
    const m=new Motion(world),coast=new Motion(world),camera=new ChaseCamera(world)
    const f=input(),neutral=input(),dt=1/hz
    m.teleport(new Vector3(0,145,0),north)
    m.setVelocity(new Vector3(0,-8,-50))
    camera.reset(m)
    f.dive=true
    for(let i=0;i<hz/2;i++){
      controlsAtPhysicsRate(dt,f,d=>{camera.steer(d,m,f);m.update(d,f)})
      camera.update(dt,m)
    }
    assert.equal(m.mode,'dive')
    coast.teleport(m.pos,north)
    coast.setVelocity(m.vel)
    f.dive=false
    f.horizontal=side
    let course=0
    for(let i=0;i<3*hz;i++){
      controlsAtPhysicsRate(dt,f,d=>{
        camera.steer(d,m,f)
        m.update(d,f)
        coast.update(d,neutral)
      })
      camera.update(dt,m)
      const next=side*Math.atan2(m.vel.x,-m.vel.z)
      assert.ok(next>course && Math.abs(side*camera.yaw-next)<.25)
      assert.ok(Math.abs(camera.lens.rotation.y+camera.yaw)<1e-6)
      course=next
    }
    assert.ok(course>1 && Math.abs(m.pos.y-coast.pos.y)<1e-6)
    assert.ok(Math.abs(m.vel.length()-coast.vel.length())<1e-6)
  }
})

test('Short taps, slow air turns and manual look retain the full input rate',()=>{
  const world=city()
  for(const hz of [30,60,120])for(const speed of [8,64]){
    const m=new Motion(world),camera=new ChaseCamera(world),f=input()
    m.teleport(new Vector3(0,100,0),north)
    m.setVelocity(new Vector3(0,6,-speed))
    camera.reset(m)
    f.horizontal=1
    const duration=speed===8?1:.1
    const step=()=>controlsAtPhysicsRate(1/hz,f,d=>{camera.steer(d,m,f);m.update(d,f)})
    for(let i=0;i<hz*duration;i++)step()
    assert.ok(Math.abs(camera.yaw-1.36*duration)<1e-6)
    const before=camera.yaw
    f.yaw=2.2
    step()
    assert.ok(Math.abs(camera.yaw-before-f.yaw)<1e-6)
    f.yaw=f.horizontal=0
    step()
    assert.ok(Math.abs(camera.yaw-before-2.2)<1e-6)
  }
})

test('Holding forward straightens an angled wall run and still allows a deliberate turn',()=>{
  const world=city([block(1,-14,-10,28,6,200)])
  for(const hz of [30,60,120])for(const strafe of [true,false]){
    const m=new Motion(world),camera=new ChaseCamera(world),dt=1/hz,f=input()
    m.teleport(new Vector3(),strafe?new Vector3(-1,0,0):new Vector3(.03,0,-1).normalize())
    camera.resize(880,495)
    camera.reset(m)
    for(let i=0;i<5*hz;i++){
      f.horizontal=+(strafe&&i/hz<.65)
      f.vertical=1-f.horizontal
      const yaw=camera.yaw
      controlsAtPhysicsRate(dt,f,d=>{camera.steer(d,m,f);m.update(d,f)})
      camera.update(dt,m)
      assert.ok(Math.abs(camera.yaw-yaw)<1.45*dt)
    }
    assert.equal(m.mode,'wallrun')
    assert.ok(Math.abs(m.pos.x)<7 && m.pos.y>60)
    assert.ok(Math.abs(camera.yaw)<.001 && Math.abs(m.vel.x)<.01)
    f.yaw=.41
    camera.steer(dt,m,f)
    assert.ok(Math.abs(camera.yaw-.41)<.001)
    f.yaw=0
    camera.steer(dt,m,f)
    assert.ok(Math.abs(camera.yaw-.41)<.001)
  }
})

test('Backing into an inside corner keeps the steering direction and a clear view of the suit',()=>{
  const world=city([block(1,-70,10,140,12,100),block(2,10,-70,12,80,105)])
  for(const hz of [30,60,120]){
    const m=new Motion(world),camera=new ChaseCamera(world),dt=1/hz,f=input()
    m.teleport(new Vector3(),new Vector3(-1,0,-1).normalize())
    camera.resize(880,495)
    camera.reset(m)
    const yaw=camera.yaw,lens=camera.lens
    f.vertical=-1
    for(let i=0;i<3*hz;i++){
      const before=lens.quaternion.clone()
      controlsAtPhysicsRate(dt,f,d=>{camera.steer(d,m,f);m.update(d,f)})
      camera.update(dt,m)
      const chest=m.pos.clone().add(new Vector3(0,1.18,0))
      assert.equal(camera.yaw,yaw)
      assert.ok(before.angleTo(lens.quaternion)<4*dt)
      assert.ok(lens.position.distanceTo(chest)>2)
      assert.equal(raycast(world,chest,lens.position,.112),null)
    }
    assert.equal(m.mode,'wallrun')
  }
})

test('Fast side passes predict the thin edge and keep a clear orbit through the exit',()=>{
  for(const hz of [30,60,120])for(const speed of [25,43,67])for(const sign of [1,-1]) {
    // The entire obstruction can pass between consecutive render frames.
    const width=.2,world=city([block(1,sign>0?0:-width,.445,width,5,50)])
    const m=new Motion(world),camera=new ChaseCamera(world),dt=1/hz
    m.teleport(new Vector3(-44*sign,24,0),north)
    m.vel.set(sign*speed,0,0)
    m.mode='swing'
    camera.resize(1920,1080)
    camera.reset(m)
    const lens=camera.lens,previous=lens.quaternion.clone()
    const arm=lens.position.clone().sub(m.pos)
    for(let i=0;i<(44/speed+1.65)*hz;i++){
      m.pos.x=sign*(-44+(i+.33)*dt*speed)
      camera.update(dt,m)
      const chest=m.pos.clone().add(new Vector3(0,1.18,0))
      const next=lens.position.clone().sub(m.pos)
      assert.equal(raycast(world,chest,lens.position,.112),null)
      assert.ok(lens.position.distanceTo(chest)>1.8)
      assert.ok(previous.angleTo(lens.quaternion)<4*dt)
      assert.ok(next.distanceTo(arm)<24*dt)
      assert.ok(Math.abs(camera.yaw)<1e-6)
      previous.copy(lens.quaternion)
      arm.copy(next)
    }
    assert.ok(Math.abs(lens.rotation.y)<.014)
  }
})

test('A dive grazing the last step of a roof keeps its line while a clean miss clears the ledge',()=>{
  const world=city([block(1,-20,0,40,30,26)])
  for(const hz of [24,30,60,120,144])for(const z of [2.62,2.38,1.8]){
    const c=new ChaseCamera(world),m=new Motion(world,e=>{
      if(e.type==='land'&&e.strength>.15)c.land(e.strength)
    })
    const dt=1/hz,f=input(),lens=c.lens
    m.teleport(new Vector3(0,38,z),north)
    m.setVelocity(new Vector3(0,-42,-10))
    c.resize(1440,810)
    c.reset(m,-.73)
    f.vertical=1
    f.dive=true
    // At 2.38 m the feet touch and leave the roof between render frames.
    // At 1.8 m they miss entirely and the arm has to clear the facade.
    const miss=z===1.8
    let lastY=lens.position.y,lastSpeed=0,grounded=false,closest=Infinity
    for(let i=0;i<.75*hz;i++){
      controlsAtPhysicsRate(dt,f,h=>{c.steer(h,m,f);m.update(h,f)})
      c.update(dt,m)
      grounded ||= m.grounded
      const chest=m.pos.clone().add(new Vector3(0,1.18,0))
      closest=Math.min(closest,chest.distanceTo(lens.position))
      assert.equal(raycast(world,chest,lens.position,.112),null)
      assert.ok(Math.abs(chest.project(lens).y)<.26)
      const speed=(lens.position.y-lastY)/dt
      if(!miss){
        assert.ok(Math.abs(lens.rotation.y)<.01)
        if(i)assert.ok(Math.abs(speed-lastSpeed)<15)
      }
      lastY=lens.position.y
      lastSpeed=speed
    }
    assert.equal(grounded,z===2.62)
    assert.equal(m.pos.y<20,miss)
    assert.ok(miss?closest>2.25&&closest<3:closest>4)
  }
})

test('A fast head-on approach eases into the glass and leaves the wall jump in control',()=>{
  const world=city([block(1,-90,-26,180,6,182)])
  for(const hz of [24,30,60,120,144]){
    const m=new Motion(world),camera=new ChaseCamera(world),f=input(),dt=1/hz
    m.teleport(new Vector3(0,52,0),north)
    m.setVelocity(new Vector3(0,15,-54))
    camera.resize(1440,810)
    camera.reset(m)
    const lens=camera.lens
    let wallTime=0,lastZ=lens.position.z,lastSpeed=0,jumped=false
    f.vertical=1
    for(let i=0;i<hz*2.2;i++){
      f.jump=wallTime>=.14
      f.swing=!f.jump
      const previous=lens.quaternion.clone()
      controlsAtPhysicsRate(dt,f,h=>{camera.steer(h,m,f);m.update(h,f)})
      camera.update(dt,m)
      if(m.mode==='wallrun')wallTime+=dt
      jumped ||= !!m.wallExit
      const speed=(lens.position.z-lastZ)/dt
      if(!f.jump){
        assert.equal(camera.yaw,0)
        if(i)assert.ok(Math.abs(speed-lastSpeed)<600*dt+2)
      }
      lastSpeed=speed
      lastZ=lens.position.z
      const chest=m.pos.clone().add(new Vector3(0,1.18,0))
      assert.equal(raycast(world,chest,lens.position,.112),null)
      assert.ok(chest.distanceTo(lens.position)>3.5)
      assert.ok(previous.angleTo(lens.quaternion)<3.9*dt)
    }
    assert.ok(jumped&&lens.getWorldDirection(new Vector3()).z>.99)
  }
})

test('A rising wall run holds the shot as the hands meet a projecting cornice',()=>{
  const world=city([block(1,0,-145,16,160,180),block(2,-.6,-145,10,160,51,48)])
  for(const hz of [24,30,60,120,144]){
    const m=new Motion(world),c=new ChaseCamera(world),f=input(),dt=1/hz
    const bearing=new Vector3(Math.sin(.15),0,-Math.cos(.15))
    m.teleport(new Vector3(-1.65,38,0),bearing)
    m.setVelocity(bearing.clone().multiplyScalar(48).setY(22))
    c.resize(1440,810)
    c.reset(m)
    f.vertical=1
    let reached=false
    for(let i=0;i<hz;i++){
      const before=c.lens.quaternion.clone()
      controlsAtPhysicsRate(dt,f,h=>{c.steer(h,m,f);m.update(h,f)})
      c.update(dt,m)
      reached ||= m.mode==='wallrun'&&m.vel.x< -6&&Math.abs(m.pos.y-45.94)<.01
      const chest=m.pos.clone().add(new Vector3(0,1.18,0))
      assert.equal(raycast(world,chest,c.lens.position,.112),null)
      assert.ok(c.lens.position.distanceTo(chest)>3.6)
      assert.ok(before.angleTo(c.lens.quaternion)<2*dt)
    }
    assert.ok(reached&&m.pos.y>51)
  }
})

test('Dive to directional trick keeps the avenue in view past an overhead sentry',()=>{
  const world=city(),m=new Motion(world),camera=new ChaseCamera(world)
  const arena=new Arena(m,world),f=input(),dt=1/60
  m.teleport(new Vector3(0,100,0),north)
  m.mode='dive'
  m.vel.set(0,-47,-8)
  const foe=arena.spawn({kind:'sentry',id:'patrol',position:new Vector3(1,123,-6)})
  arena.state.target=foe
  arena.state.active=true
  camera.resize(1920,1080)
  camera.reset(m)
  const lens=camera.lens
  for(let i=0;i<115;i++){
    const before=lens.quaternion.clone()
    f.dive=i<60
    f.trick=!f.dive
    f.horizontal=f.trick?-1:0
    if(f.trick)m.mode='trick'
    camera.steer(dt,m,f,arena.state)
    camera.update(dt,m,arena.state)
    if(f.trick){
      assert.ok(lens.rotation.x<-.48)
      assert.equal(f.horizontal,-1)
      assert.equal(f.move.length(),0)
    }
    assert.ok(before.angleTo(lens.quaternion)<2.35*dt)
    assert.equal(camera.yaw,0)
  }
  // A deliberate camera input always wins, even with trick held.
  f.yaw=.3
  f.pitch=.23
  const previous=lens.rotation.x
  camera.steer(dt,m,f,arena.state)
  camera.update(dt,m,arena.state)
  assert.equal(camera.yaw,.3)
  assert.ok(Math.abs(lens.rotation.x-previous-.23)<.001)
})

test('An extended arc tracks ascent, crest and fall without a horizon flip',()=>{
  const world=city(),m=new Motion(world),camera=new ChaseCamera(world),dt=1/60
  m.teleport(new Vector3(0,50,0),north)
  m.mode='swing'
  const state={...m,extended:true},f=input()
  f.swing=true
  camera.resize(1920,1080)
  camera.reset(state)
  let pitch=camera.lens.rotation.x
  for(let i=0;i<220;i++){
    state.vel.set(0,42*Math.cos(Math.PI*i/219),-15)
    camera.steer(dt,state,f)
    camera.update(dt,state)
    const next=camera.lens.rotation.x
    assert.ok(Math.abs(next-pitch)<1.63*dt)
    if(i===60)assert.ok(next>.16)
    pitch=next
  }
  assert.ok(pitch<-.54)
})

test('Looking down during a long fall stays steady until the player aims up or catches',()=>{
  for (const aimUp of [true,false]){
    const world=city(),m=new Motion(world),camera=new ChaseCamera(world)
    m.teleport(new Vector3(0,620,0),north)
    m.mode='fall'
    m.vel.set(0,-39,-12)
    m.roll=1
    const f=input(),dt=1/60
    camera.reset(m)
    for(let i=0;i<720;i++){
      f.pitch=i<60?-1.29*dt:0
      camera.steer(dt,m,f)
      m.pos.addScaledVector(m.vel,dt)
      camera.update(dt,m)
      if(i>140){
        assert.ok(camera.lens.rotation.x< -1.28)
        assert.ok(Math.abs(camera.lens.rotation.z)<.001)
        assert.ok(Math.abs(f.forward.x)<1e-6&&f.forward.z<0)
      }
    }
    if(!aimUp){
      m.mode='swing'
      f.swing=true
      m.vel.set(0,22,-32)
    }
    for(let i=0;i<170;i++){
      f.pitch=aimUp&&i===0?.19:0
      const previous=camera.lens.rotation.x
      camera.steer(dt,m,f)
      camera.update(dt,m)
      if(!f.pitch)assert.ok(Math.abs(camera.lens.rotation.x-previous)<1.63*dt)
    }
    assert.ok(camera.lens.rotation.x>(aimUp?-.72:-.06))
  }
})

test('Treading, planing and water photos frame the part of the body above the surface',()=>{
  const world=city([],true),m=new Motion(world),camera=new ChaseCamera(world)
  m.teleport(new Vector3(),north)
  assert.equal(m.mode,'skim')
  assert.ok(m.onSurface)
  camera.resize(1920,1080)
  camera.reset(m)
  const dt=1/60,f=input(),lens=camera.lens
  for(let i=0;i<180;i++){
    const speed=i<50?0:i<105?2.35:14.5
    m.vel.z=-speed
    camera.steer(dt,m,f)
    const old=lens.position.clone().sub(m.pos)
    m.pos.addScaledVector(m.vel,dt)
    camera.update(dt,m)
    const arm=lens.position.clone().sub(m.pos)
    assert.ok(arm.distanceTo(old)<.12)
    const head=m.pos.clone().add(new Vector3(0,.47,0)).project(lens)
    assert.ok(Math.abs(head.x)<.18&&Math.abs(head.y)<.25)
    if(i===104)assert.ok(arm.z>2.15&&arm.z<2.3&&arm.y<.7)
    if(i===179)assert.ok(arm.z>2.94&&arm.z<3.1&&arm.y>1)
  }
  camera.beginPhoto(m)
  camera.photo(dt,f)
  const pivot=m.pos.clone().add(new Vector3(0,.22,0)).project(lens)
  assert.ok(Math.hypot(pivot.x,pivot.y)<1e-6)
})

test('The destination enters the picture before a steep zip takes load without redirecting launch aim',()=>{
  for(const hz of [24,30,60,120]){
    const start=new Vector3(0,176.118,0)
    const pos=new Vector3(6.5,67.81,-102.1)
    const world=city()
    world.perches=()=>[{kind:'fixture',id:-114,pos,edge:new Vector3(1,0,0),distance:0}]
    const m=new Motion(world),cam=new ChaseCamera(world),dt=1/hz,f=input()
    cam.resize(880,495)
    m.teleport(start,north)
    m.setVelocity(new Vector3(.309,12.987,-22.21))
    cam.reset(m)
    let visible=0,contact=0
    for(let i=0;i<hz*4;i++){
      f.zip=!i
      f.jump=m.pointWindow
      controlsAtPhysicsRate(dt,f,h=>{cam.steer(h,m,f);m.update(h,f)})
      cam.update(dt,m)
      const screen=pos.clone().project(cam.lens)
      if(m.mode==='zip'){
        if(m.age>.26){
          assert.ok(Math.abs(screen.y)<.91&&Math.abs(screen.x)<.88)
          visible++
        }
        assert.ok(Math.abs(f.forward.x)<1e-4)
      }
      if(m.mode==='plant')contact+=dt
      if(m.mode==='spring')break
    }
    assert.ok(visible>hz*2.7)
    assert.ok(contact>=.05&&contact<.107)
    assert.ok(m.pointPerfect)
  }
})
