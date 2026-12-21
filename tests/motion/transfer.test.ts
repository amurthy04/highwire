import {test} from 'node:test'
import {WebButton} from '../../src/engine/steps'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {Motion,type MotionAnchor,type MotionBuilding,type MotionEvent} from '../../src/motion'
import {TRANSFER_OVERLAP,TRANSFER_REACH} from '../../src/motion/transfer'
import {avenue,block,city,north} from './fixtures'

test('A held switch never turns into an attack, or an attack into a web switch',()=>{
  const button=new WebButton()
  const key={snare:true,swing:true}
  assert.ok(button.switch(key,false))
  assert.ok(button.switch({...key,swing:false},true))
  assert.ok(button.switch(key,true))
  assert.ok(!button.switch({...key,snare:false},true))
  assert.ok(!button.switch(key,true))
  assert.ok(!button.switch(key,false))
  button.reset()
  assert.ok(button.switch(key,false))
})

const rates=[24,30,60,120,144]
const swing={move:north,forward:north,swing:true}
function rig(hz:number,manual=false){
  const events:MotionEvent[]=[]
  const world=avenue(48,215,32)
  const extra:MotionBuilding[]=[]
  const query=world.query.bind(world)
  world.query=(x,z,r)=>[...query(x,z,r),...extra]
  const m=new Motion(world,e=>events.push(e))
  m.manualSwing=manual
  m.teleport(new Vector3(0,85,0),north,false)
  m.setVelocity(new Vector3(0,-12,-30))
  const step=(switchWeb=false)=>m.update(1/hz,{...swing,switchWeb})
  return {m,events,step,extra}
}

test('One press during flight or while hanging switches the supporting hand only after both spans take load',()=>{
  for(const hz of rates)for(const manual of [false,true])for(const press of [.06,.67,1.17]){
    const {m,step,events}=rig(hz,manual)
    step()
    const old=m.anchors[0]
    let next:MotionAnchor|undefined,overlap=0,peak=0
    for(let k=1;k<3.3*hz;k++){
      const before=m.vel.clone()
      step(k/hz>=press)
      peak=Math.max(peak,m.vel.distanceTo(before)*hz)
      assert.equal(m.mode,'swing')
      if(m.anchors.length===2){
        const [a,b]=m.anchors
        next=b
        assert.equal(a,old)
        assert.ok(a.age>=a.flight!)
        assert.notEqual(b.side,old.side)
        assert.notEqual(b.buildingId,old.buildingId)
        assert.equal(b.windup,TRANSFER_REACH)
        if(b.age<b.windup!)assert.equal(events.filter(e=>e.type==='attach').length,1)
        if(b.age<b.flight!)assert.equal(b.tension,0)
        else overlap+=1/hz
        assert.equal(m.switchWindow,0)
      }else if(next)break
    }
    assert.ok(next&&m.anchors[0]===next)
    assert.ok(next.carried&&next.tension>0&&m.switchWindow>0&&m.switchMiss===0)
    assert.ok(Math.abs(overlap-TRANSFER_OVERLAP)<1/hz+.009)
    assert.ok(peak<146)
    assert.deepEqual(events.filter(e=>['attach','release'].includes(e.type)).map(e=>[e.type,e.side]),
      [['attach',undefined],['attach',next.side],['release',old.side]])
    for(let i=0;i<.48*hz;i++)step(true)
    assert.ok(m.anchors.length<2,'a held key cannot repeatedly fire')
  }
})

test('A blind second cast keeps the same pivot, velocity, and release timing as the single strand',()=>{
  for(const hz of rates){
    const make=()=>{
      const m=new Motion(city([block(16,17,-242,64,312,192)]))
      m.teleport(new Vector3(0,66,0),north,false)
      m.setVelocity(new Vector3(0,-5,-25))
      return m
    }
    const m=make(),reference=make()
    let miss=false
    for(let i=0;i<hz*2;i++){
      m.update(1/hz,{...swing,switchWeb:i===Math.round(hz*.66)})
      reference.update(1/hz,swing)
      assert.equal(m.anchors.length,reference.anchors.length)
      assert.ok(m.pos.distanceTo(reference.pos)<1e-8&&m.vel.distanceTo(reference.vel)<1e-8)
      if(m.switchMiss>0){
        miss=true
        assert.equal(m.anchors[0].buildingId,16)
      }
    }
    assert.ok(miss)
  }
})

test('If a second sightline closes, only an already-fired strand recoils and the old one stays pinned',()=>{
  for(const hz of rates)for(const moment of [.08,.36]){
    const {m,step,extra,events}=rig(hz)
    for(let k=0;k<.51*hz;k++)step()
    const old=m.anchors[0]
    step(true)
    const newLine=m.anchors[1]
    for(let k=0;k<hz&&newLine.age<moment;k++)step()
    assert.ok(newLine.age>=moment,'new web did not reach the test phase')
    const q=newLine.point.clone().lerp(m.pos,.48)
    extra.push(block(42,q.x-2,q.z-2,4,4,q.y+12,q.y-12))
    step()
    assert.ok(m.switchMiss>0&&m.anchors.length===1)
    assert.equal(m.anchors[0],old)
    assert.equal(events.filter(e=>e.type==='attach').length,moment>.3?2:1)
    assert.deepEqual(events.filter(e=>e.type==='release').map(e=>e.side),moment>.3?[newLine.side]:[])
  }
})

test('A manual release during windup, shot or shared load leaves no ghost cast or delayed success',()=>{
  for(const t of [.12,.38,.54]){
    const {m,step,events}=rig(120)
    for(let k=0;k<65;k++)step()
    step(true)
    for(let k=0;k<t*120;k++)step()
    assert.equal(m.anchors.length,2)
    for(let k=0;k<36;k++)m.update(1/120,{move:north,forward:north})
    assert.equal(m.anchors.length,0)
    assert.equal(m.switchWindow,0)
    assert.equal(events.filter(e=>e.type==='attach').length,t<TRANSFER_REACH?1:2)
    assert.equal(events.filter(e=>e.type==='release').length,1)
  }
})
