import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {Motion,raycast,surfaceHeight,type MotionInput,type PointTarget} from '../../src/motion'
import {findPull,pinPair,samplePull} from '../../src/motion/points'
import {avenue,block,city,north,still} from './fixtures'

const dt=1/120
const roof=block(71,-15,-64,30,16,27)
const deck=block(80,-9,-4,18,12,31)
const yard=city([roof,deck])
const p=new Vector3(0,31,0)
const forward=new Vector3(0,-.07,-1).normalize()
function step(m:Motion,input:Partial<MotionInput>={},t=dt){
  m.update(t,{move:still,forward,zip:false,...input})
}
function ride(){
  const events:string[]=[]
  const m=new Motion(yard,e=>events.push(e.type))
  m.teleport(p,forward,true)
  step(m)
  const target=m.pointTarget!
  assert.equal(target?.id,roof.id)
  step(m,{zip:true})
  assert.equal(m.mode,'zip')
  return {m,events,target}
}
test('Two original strands hit the exposed rim while the cylinder clears the wall and the boots settle inside',()=>{
  const path=findPull(yard,p,still,true,north,forward.y)!
  assert.ok(path?.target.pin)
  for(const anchor of pinPair(path)){
    assert.equal(anchor.buildingId,71)
    assert.ok(Math.abs(anchor.point.x)>.19)
    assert.ok(anchor.point.distanceTo(path.target.pin)<.23)
    assert.equal(raycast(yard,p.clone().add(new Vector3(0,1.32,0)),anchor.point),null)
  }
  const q=new Vector3()
  samplePull(path,.95*path.flight,q)
  assert.equal(q.distanceTo(p),0,'a web still in flight cannot exert force')
  let top=0
  for(let k=1;k<=600;k++){
    samplePull(path,path.duration*k/600,q)
    top=Math.max(top,q.y)
    assert.ok(q.y>=surfaceHeight(yard,q.x,q.z,Infinity,.4)-1e-7)
  }
  assert.ok(top>p.y+.35)
  const {m,target,events}=ride()
  let prev=0
  while(m.mode==='zip'&&prev++<500) {
    const a=m.pos.clone()
    step(m)
    assert.ok(a.distanceTo(m.pos)<.67)
  }
  assert.equal(m.mode,'plant')
  for(let i=0;i<220;i++)step(m)
  assert.ok(m.pos.distanceTo(target.pos)<.001&&m.grounded&&!m.anchors.length)
  assert.deepEqual(events,['zip','plant'])
  step(m,{jump:true})
  assert.equal(String(m.mode),'spring')
  assert.deepEqual(events,['zip','plant','spring'])
})
test('Buffering a jump, touching the rim, and a late launch all work. A well timed push carries more speed',()=>{
  const take=(timing:'early'|'late'|'catch')=>{
    const {m,events}=ride()
    for(let i=0;i<400&&!events.includes('spring');i++){
      const tap=timing==='early'?i===3:timing==='catch'?m.pointWindow:m.mode==='plant'&&m.age>.31
      step(m,{jump:tap})
    }
    assert.deepEqual(events,['zip','plant','spring'])
    assert.equal(m.pointPerfect,timing==='catch')
    assert.ok(m.vel.length()<1,'the legs must load before the impulse')
    let previous=0
    for(let i=0;i<12;i++){
      step(m,{trick:i===0})
      const current=m.vel.length()
      assert.ok(current>=previous&&current-previous<10,'a single continuous leg drive')
      if(i===2)assert.ok(m.pos.distanceTo(m.pointTarget!.pos)<.115,'trailing boot can reach the surface')
      previous=current
    }
    assert.ok(m.vel.dot(north)>26&&m.vel.y>7)
    const speed=m.vel.length()
    for(let i=0;i<24;i++)step(m)
    assert.equal(m.mode,'trick')
    assert.equal(m.trickName,'Backflip')
    assert.ok(!m.pointWindow&&!m.pointPrimed)
    return speed
  }
  const ordinary=take('early')
  assert.ok(Math.abs(take('late')-ordinary)<.1)
  assert.ok(take('catch')>=ordinary+7.5)
})
test('Ground Z distinguishes a tap, a sustained walk, a miss and a perch cast',()=>{
  const m=new Motion(yard)
  m.teleport(p,north)
  step(m,{zip:true,walk:true,move:north},.34)
  step(m,{move:north})
  assert.equal(m.mode,'run')
  step(m,{zip:true,walk:true},.066)
  step(m)
  assert.equal(String(m.mode),'zip')
  m.teleport(p,north,true)
  step(m,{zip:true,walk:true})
  assert.equal(String(m.mode),'zip')
  m.teleport(p,north.clone().negate(),true)
  step(m,{forward:north.clone().negate(),zip:true})
  assert.ok(m.pointMiss>0)
  assert.equal(String(m.mode),'perch')
  assert.ok(!m.pointTarget&&!m.anchors.length)
})
test('A narrow signal head can be planted on, but is never an invisible wall or a floating swing anchor',()=>{
  const world=city()
  const rail:PointTarget={kind:'rail',id:-84821,pos:new Vector3(0,6.71,-27),edge:new Vector3(1,0,0),distance:27}
  world.perches=()=>[rail]
  const m=new Motion(world)
  m.teleport(still,north)
  step(m,{zip:true})
  assert.equal(m.pointTarget?.kind,'rail')
  for(let i=0;i<170;i++)step(m)
  assert.equal(m.mode,'plant')
  assert.ok(m.pos.distanceTo(rail.pos)<.0001)
  assert.equal(surfaceHeight(world,m.pos.x,m.pos.z),0)
  step(m,{move:north})
  assert.ok(!m.grounded)
  for(let i=0;i<60;i++)step(m,{swing:true})
  assert.ok(!m.anchors.length&&!m.canSwing)
})
test('Blocked pins, obstruction during travel, combat and teleport all cancel safely',()=>{
  const blocked=block(92,-15,-30,30,2,130)
  assert.equal(findPull(city([roof,deck,blocked]),p,still,true,north,0),undefined)
  const wall=city([roof,deck,blocked])
  const data=city([roof,deck])
  const m=new Motion(data)
  m.teleport(p,north,true)
  step(m,{zip:true})
  assert.equal(m.mode,'zip')
  data.query=wall.query
  let min=0
  for(let i=0;i<160;i++){
    step(m)
    min=Math.min(min,m.pos.z)
  }
  assert.ok(min>=-27.61)
  assert.ok(!m.anchors.length&&!m.pointPrimed)
  const r=ride().m
  r.combatControl(.24,new Vector3(1,2,3),north)
  step(r)
  assert.ok(!r.anchors.length&&r.mode!=='zip')
  r.teleport(new Vector3(0,100,0),north)
  assert.ok(!r.pointTarget&&!r.pointWindow&&!r.pointPrimed&&!r.pointPerfect)
})
test('Glide hint predicts a real hook and uses the same cone as a live cast',()=>{
  for(const world of [avenue(),city()]){
    const m=new Motion(world)
    m.teleport(p,north)
    step(m)
    const available=m.canSwing
    step(m,{swing:true})
    assert.equal(available,m.anchors.length>0)
  }
})

test('Pressing zip during the brief gap between targets retries on the first clear surface',()=>{
  const world=city()
  let visible=false
  const rail:PointTarget={kind:'rail',id:-771,pos:new Vector3(0,9,-41),edge:new Vector3(1,0,0),distance:41}
  world.perches=()=>visible?[rail]:[]
  const m=new Motion(world)
  m.teleport(p,north)
  m.setVelocity(new Vector3(0,-8,-22))
  step(m,{zip:true})
  for(let i=0;i<9;i++)step(m)
  visible=true
  for(let i=0;i<12;i++)step(m)
  assert.equal(m.mode,'zip')
  assert.equal(m.pointMiss,0)
})

test('A planted lamp keeps the old boot contact while previewing the next launch separately',()=>{
  const world=city()
  const beams:PointTarget[]=[-36,-65].map((z,i)=>({kind:'rail',id:-771-i,pos:new Vector3(0,9,z),
    edge:new Vector3(1,0,0),distance:-z}))
  world.perches=()=>beams
  const m=new Motion(world)
  m.teleport(new Vector3(0,15,0),north)
  step(m,{zip:true})
  for(let i=0;i<180;i++)step(m)
  assert.equal(m.mode,'plant')
  assert.equal(m.pointTarget?.id,beams[0].id)
  assert.equal(m.nextPoint?.id,beams[1].id)
  step(m,{zip:true})
  assert.equal(m.pointTarget?.id,beams[1].id)
  assert.equal(m.nextPoint,undefined)
})

test('Steep pulls bound the powered speed without cutting the cubic or losing the incoming tangent',()=>{
  const to:PointTarget={kind:'fixture',id:-114,pos:new Vector3(6.5,67.81,-102.1),edge:new Vector3(1,0,0),distance:0}
  const world=city()
  world.perches=()=>[to]
  const p=new Vector3(0,176.118,0),velocity=new Vector3(.309,12.987,-22.21)
  const path=findPull(world,p,velocity,false,north,-.165)!
  assert.ok(path.timing)
  assert.ok(path.duration>3&&path.duration<3.5)
  const stride=1/720
  const here=new Vector3(),prior=p.clone()
  let peak=0
  for(let t=stride;t<path.duration+stride;t+=stride){
    samplePull(path,t,here)
    peak=Math.max(peak,here.distanceTo(prior)/stride)
    prior.copy(here)
  }
  assert.ok(peak>62&&peak<66.2)
  assert.ok(here.distanceTo(to.pos)<1e-5)
  const t=path.flight
  const left=samplePull(path,t,new Vector3()).sub(samplePull(path,t-.0001,new Vector3()))
  const right=samplePull(path,t+.0001,new Vector3()).sub(samplePull(path,t,new Vector3()))
  assert.ok(left.distanceTo(right)*1e4<.03,'velocity changed at first tension')
})

test('A visible target wins over a central but offscreen signal below',()=>{
  const world=city()
  const low:PointTarget={kind:'rail',id:1,pos:new Vector3(0,9,-79),edge:new Vector3(1,0,0),distance:0}
  const high:PointTarget={kind:'fixture',id:2,pos:new Vector3(22,63,-68),edge:new Vector3(1,0,0),distance:0}
  world.perches=()=>[low,high]
  const p=new Vector3(0,88,0),velocity=new Vector3(0,5,-28)
  assert.equal(findPull(world,p,velocity,false,north,-.16,low)?.target.id,2)
  assert.equal(findPull(world,p,velocity,false,north,-.76,high)?.target.id,1)
})
