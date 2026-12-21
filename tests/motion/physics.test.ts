import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { Motion, raycast } from '../../src/motion'
import type { MotionAnchor, MotionEventName, MotionInput } from '../../src/motion'
import { CHEST, constrain, pickAnchors } from '../../src/motion/cable'
import { avenue, block, city, north, still } from './fixtures'

const rest={forward:north,move:still}
const swing={...rest,swing:true}
const p=(x:number,y:number,z:number)=>new Vector3(x,y,z)
const dt=1/120

function simulate(m:Motion,seconds:number,input:MotionInput,rate=120) {
  for(let frame=0;frame<Math.round(rate*seconds);frame++)m.update(1/rate,input)
}
function line(point:Vector3,length:number):MotionAnchor {
  return {point,length,age:0,tension:0,side:1,buildingId:1}
}

test('Unpowered cable follows a pendulum period and energy budget',()=>{
  const r=30, angle=0.62, g=9.81
  const cable=line(p(0,CHEST+r*Math.cos(angle),0),r)
  const pos=p(r*Math.sin(angle),0,0),vel=p(0,0,0)
  let t=0
  while (pos.x>0 && t<6) {
    vel.y-=g*dt
    constrain(cable,pos,vel,dt,-1000,0)
    pos.addScaledVector(vel,dt)
    const distance=p(pos.x,pos.y+CHEST,0).distanceTo(cable.point)
    assert.ok(Math.abs(distance-r)<1e-6)
    t+=dt
  }
  const quarter=Math.PI/2*Math.sqrt(r/g)*(1+angle*angle/16)
  const speed=Math.sqrt(2*g*r*(1-Math.cos(angle)))
  assert.ok(Math.abs(t-quarter)<0.025)
  assert.ok(Math.abs(vel.length()-speed)<0.12)
})

test('A slack cable cannot push, and a high-speed catch has a force limit',()=>{
  const cable=line(p(0,CHEST+30,0),32)
  const pos=p(0,0,0),vel=p(0,16,0)
  constrain(cable,pos,vel,dt,-100,0)
  assert.deepEqual(vel,p(0,16,0))
  cable.length=30
  vel.y=-60
  constrain(cable,pos,vel,dt,-100,0)
  assert.ok(vel.y>-60 && vel.y<=-60+112*dt+1e-6)
  assert.ok(cable.length>30)
})

test('The anchor picker respects real exposed walls and line of sight',()=>{
  const front=block(1,13,-140,30,175,110)
  const hidden=block(2,31,-146,40,188,98)
  const w=city([hidden,front])
  const start=p(0,35,0)
  const [a]=pickAnchors(w,start,north,20,0,null)
  assert.ok(a)
  assert.equal(a.buildingId,1)
  assert.equal(a.side,1)
  assert.equal(a.point.x,13)
  assert.ok(a.point.y<=front.height)
  const chest=start.clone(); chest.y+=CHEST
  assert.ok(raycast(w,chest,a.point)!.t>0.99999)
  assert.equal(pickAnchors(city(),start,north,40,0,null).length,0)
  assert.equal(pickAnchors(w,p(0,150,0),north,40,0,null).length,0)
})

test('A held line produces repeated alternating arcs without street impacts',()=>{
  for(const [width,height] of [[12,45],[24,65],[36,120],[70,65]]){
    const world=avenue(width,height)
    const m=new Motion(world)
    m.teleport(p(0,0,0),north)
    let catches=0,swaps=0,hand=0,peak=0,airborne=0,rise=0,fall=0
    for(let frame=0;frame<60*120;frame++) {
      m.update(dt,swing)
      const line=m.anchors[0]
      assert.ok(Math.abs(m.pos.x)<width/2-0.4)
      assert.ok(!m.grounded)
      assert.ok(m.pos.y>0)
      if(m.mode==='swing')airborne++
      if(line && line.age<=dt*1.001) {
        catches++
        if(hand && line.side!==hand)swaps++
        hand=line.side
        const chest=m.pos.clone();chest.y+=CHEST
        const hit=raycast(world,chest,line.point)
        assert.ok(hit && hit.t>0.995)
      }
      if(line) {
        const chest=m.pos.clone();chest.y+=CHEST
        assert.ok(chest.distanceTo(line.point)<=line.length+1e-5)
      }
      peak=Math.max(peak,m.pos.y)
      rise=Math.max(rise,m.vel.y)
      fall=Math.min(fall,m.vel.y)
    }
    assert.ok(rise>9 && fall< -7)
    assert.ok(peak>16 && peak<height)
    assert.ok(catches>=14 && swaps>=catches*0.75)
    assert.ok(airborne>60*120*0.43)
    assert.ok(-m.pos.z>1600)
  }
})

test('Release retains momentum and a new press can override auto-chain delay',()=>{
  const m=new Motion(avenue())
  m.teleport(p(0,30,0),north)
  simulate(m,2.2,swing)
  assert.equal(m.anchors.length,1)
  const before=m.vel.clone()
  m.update(dt,rest)
  assert.equal(m.anchors.length,0)
  assert.ok(before.distanceTo(m.vel)<0.2)
  m.update(dt,swing)
  assert.equal(m.anchors.length,1)
  m.update(dt,{...swing,jump:true})
  assert.equal(m.anchors.length,0)
  assert.ok(m.vel.y>=9.8)
  m.update(dt,rest)
  m.update(dt,swing)
  assert.equal(m.anchors.length,1)
})

test('Freefall accelerates under gravity, dive descends faster, landing arrests both',()=>{
  const ordinary=new Motion(city()),dive=new Motion(city())
  ordinary.teleport(p(0,85,0),north)
  dive.teleport(p(0,85,0),north)
  simulate(ordinary,1,rest)
  simulate(dive,1,{...rest,dive:true})
  assert.ok(Math.abs(ordinary.vel.y+9.81)<0.2)
  assert.ok(Math.abs(ordinary.pos.y-80.1)<0.15)
  assert.ok(dive.vel.y<ordinary.vel.y-6)
  assert.equal(dive.mode,'dive')
  simulate(ordinary,5,rest)
  simulate(dive,5,rest)
  for (const m of [ordinary,dive]) {
    assert.equal(m.pos.y,0)
    assert.ok(m.grounded)
    assert.equal(m.vel.y,0)
    assert.ok(m.impact>30)
  }
})

test('An exposed 180 m perch launches forward before a lower tower catches the line',()=>{
  const blocks=[block(1,-25,-0.2,50,90,180)]
  for(let i=0;i<8;i++) {
    const z=-147-i*85
    blocks.push(block(2+i*2,16,z,35,52,114),block(3+i*2,-51,z,35,52,114))
  }
  const m=new Motion(city(blocks))
  m.teleport(p(0,180,0),north,true)
  simulate(m,3,rest)
  assert.equal(m.mode,'perch')
  assert.deepEqual(m.pos,p(0,180,0))
  m.update(dt,swing)
  assert.ok(m.vel.z<0&&m.vel.z> -1)
  assert.equal(m.anchors.length,0)
  simulate(m,.10,swing)
  assert.ok(m.vel.z< -18)
  assert.equal(m.anchors.length,0)
  let first=Infinity
  for(let f=0;f<1200;f++) {
    m.update(dt,swing)
    if(m.anchors.length) {
      first=f/120
      assert.ok(m.anchors[0].point.y<=114)
      assert.ok(m.pos.y<114)
      break
    }
  }
  assert.ok(first<9)
})

test('Open water is traversable with no invented anchors or repeated jumps',()=>{
  const events:MotionEventName[]=[]
  const m=new Motion(city([],true),e=>events.push(e.type))
  m.teleport(p(0,0,0),north)
  simulate(m,40,swing)
  assert.equal(m.mode,'glide')
  assert.ok(-m.pos.z>1700)
  assert.ok(m.pos.y>2 && m.pos.y<5)
  assert.equal(m.anchors.length,0)
  assert.equal(events.filter(e=>e==='attach').length,0)
  assert.equal(events.filter(e=>e==='jump').length,1)
  simulate(m,2,rest)
  assert.equal(m.mode,'skim')
  assert.equal(m.pos.y,0)
})

test('Wall runs crest actual roofs, or kick away on a deliberate jump',()=>{
  const w=city([block(1,-30,-100,60,64,65)])
  const m=new Motion(w)
  const up={forward:north,move:north}
  simulate(m,4.5,up)
  assert.equal(m.mode,'wallrun')
  assert.ok(m.vel.y>10)
  assert.equal(m.wallNormal.z,1)
  m.update(dt,{...up,jump:true})
  assert.equal(m.mode,'jump')
  assert.ok(m.vel.y>11 && m.vel.z>12)

  m.teleport(p(0,0,0),north)
  let vaulted=false
  for(let i=0;i<9*120;i++) {
    m.update(dt,up)
    if (m.mode==='vault')vaulted=true
  }
  assert.ok(vaulted)
  assert.ok(m.pos.z< -42)
  assert.equal(m.pos.y,65)
  assert.ok(m.grounded)
})

test('Completed aerial tricks lower launch cooldown, and charge benefits from a second facade',()=>{
  const speed:number[]=[]
  for (const level of [1,2,3]) {
    const events:MotionEventName[]=[]
    const m=new Motion(avenue(),e=>events.push(e.type))
    m.teleport(p(0,8,0),north)
    m.level=level
    simulate(m,0.9,{...rest,boost:true})
    assert.equal(m.charge,1)
    assert.equal(m.anchors.length,level===1 ? 0 : 2)
    if (level>1)assert.notEqual(m.anchors[0].side,m.anchors[1].side)
    m.update(dt,rest)
    assert.equal(m.mode,'burst')
    assert.equal(m.anchors.length,0)
    assert.equal(m.boostCooldown,level>=3 ? 2.9 : 4.2)
    simulate(m,.1,rest)
    speed.push(m.vel.length())
    simulate(m,0.6,rest)
    const previous=m.boostCooldown
    m.update(dt,{...rest,move:p(1,0,0),trick:true})
    assert.equal(m.trickAxis,'right')
    assert.equal(m.mode,'trick')
    simulate(m,0.6,rest)
    assert.equal(events.filter(e=>e==='trick').length,1)
    assert.ok(previous-m.boostCooldown>1.05)
  }
  assert.ok(speed[0]>70 && speed[1]>speed[0]+25)
})

test('A dodge interrupts an airborne combat lunge and times out before its cooldown',()=>{
  const m=new Motion(city())
  m.teleport(p(0,22,0),north)
  m.combatControl(0.5,p(0,0,-35),north)
  simulate(m,0.1,rest)
  assert.equal(m.pos.y,22)
  assert.ok(Math.abs(m.pos.z+3.5)<0.001)
  m.update(dt,{...rest,evade:true})
  assert.equal(m.mode,'evade')
  assert.ok(m.invulnerable)
  m.combatControl(0.5,p(0,0,-30),north)
  assert.ok(Math.abs(m.vel.x)>10)
  simulate(m,0.28,rest)
  assert.ok(!m.invulnerable)
  assert.ok(m.evadeCooldown>0)
  simulate(m,0.65,rest)
  assert.equal(m.evadeCooldown,0)
  assert.ok(m.pos.y<22)
})

test('Fixed substeps keep common render rates bitwise consistent',()=>{
  const poses=[15,24,30,40,60,120].map(rate=>{
    const m=new Motion(avenue())
    m.teleport(p(0,25,0),north)
    simulate(m,5,swing,rate)
    simulate(m,1,rest,rate)
    simulate(m,2,{...rest,glide:true},rate)
    simulate(m,7,swing,rate)
    return {pos:m.pos.toArray(),vel:m.vel.toArray(),mode:m.mode}
  })
  for(const pose of poses)assert.deepEqual(pose,poses[0])
})
