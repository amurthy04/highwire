import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {Motion} from '../../src/motion'
import {LaunchPulse} from '../../src/motion/launchPulse'
import {avenue,block,city,north,still} from './fixtures'

const dt=1/120

test('A planted launch clears the surface immediately and builds to full speed within 100 ms',()=>{
  for(const taut of [0,.5,1]){
    const pulse=new LaunchPulse(),v=new Vector3()
    const target=new Vector3(0,.35,-Math.sqrt(1-.35**2)).multiplyScalar(74+31*taut)
    pulse.begin(v,target,true,false,taut,0)
    let forward=0,rise=0,fraction=0
    for(let i=1;i<=14;i++){
      const drive=pulse.step(v,dt)
      assert.ok(drive>=fraction&&drive-fraction<.16)
      fraction=drive
      forward-=v.z*dt
      rise+=v.y*dt
      if(i===1)assert.ok(forward>0&&forward<.02&&rise>0&&rise<.02)
      if(i===6)assert.ok(forward>.6&&forward<1.3&&rise>.2&&rise<.55)
      if(i===12)assert.ok(v.distanceTo(target)<.01)
    }
    assert.equal(pulse.active,false)
    assert.ok(v.distanceTo(target)<1e-8)
  }
})

test('Releasing R starts the push immediately, accepts steering and lets a dodge cancel the remaining force',()=>{
  const right=new Vector3(1,0,0)
  for(const level of [1,2])for(const evade of [true,false]){
    const m=new Motion(avenue())
    m.teleport(new Vector3(),north)
    m.level=level
    for(let i=0;i<120;i++)m.update(dt,{forward:north,move:still,boost:true})
    assert.equal(m.anchors.length,level===2?2:0)
    m.update(dt,{forward:north,move:right})
    assert.equal(m.mode,'burst')
    assert.equal(m.anchors.length,0)
    assert.ok(!m.grounded&&m.vel.y>0&&m.vel.length()<4)
    m.update(.12,{forward:north,move:right,evade})
    if(evade){
      assert.equal(m.mode,'evade')
      assert.equal(m.vel.z,0)
    }else{
      assert.ok(m.vel.x>2&&m.vel.z< -66)
      assert.ok(Math.abs(m.vel.length()-(level===1?74:105))<1)
    }
  }
})

test('Variable substeps preserve travel and exit speed through each kind of release',()=>{
  for(const origin of ['ground','air','wall'])for(const taut of [0,.45,1]){
    const wall=origin==='wall',planted=origin==='ground'
    const simulate=(steps:number[])=>{
      const v=new Vector3(9,planted?0:4,0),p=new Vector3()
      const exit=wall?new Vector3(-20,69,0):new Vector3(-17,18,-68)
      const pulse=new LaunchPulse()
      pulse.begin(v,exit,planted,wall,taut,planted?0:16)
      let t=0,i=0
      while(t<.15){
        const step=Math.min(.15-t,steps[i++%steps.length])
        pulse.step(v,step)
        p.addScaledVector(v,step)
        t+=step
      }
      assert.ok(v.distanceTo(exit)<1e-9)
      return p
    }
    const fixed=simulate([dt])
    assert.ok(fixed.distanceTo(simulate([1/144]))<1e-9)
    assert.ok(fixed.distanceTo(simulate([.007,.0063,.001,dt]))<1e-9)
  }
})

test('An airborne redirect carries lateral motion and respects steering corrections throughout the push',()=>{
  const pulse=new LaunchPulse(),v=new Vector3(31,4,9)
  const exit=new Vector3(0,13,-71),correction=new Vector3(-.6,-.3,.12)
  pulse.begin(v,exit,false,false,0,10)
  const target=exit.clone()
  exit.set(0,0,0) // The motion controller reuses its scratch vector.
  pulse.step(v,dt)
  assert.ok(v.x>28&&v.z>6)
  for(let i=0;i<12;i++){
    v.add(correction)
    pulse.step(v,dt)
  }
  assert.ok(v.distanceTo(target.addScaledVector(correction,12))<1e-9)
})

test('A low dive clears the roof and redirects into a shallow shot without adding speed',()=>{
  for(const height of [.005,.11,.64,1.3,3,40]){
    const pulse=new LaunchPulse(),v=new Vector3(18,-60,-26)
    const target=new Vector3(42,8,-54)
    pulse.begin(v,target,false,false,0,height)
    if(height>=3)assert.equal(v.y,-60)
    let y=height
    for(let i=0;i<12;i++){
      pulse.step(v,dt)
      y+=v.y*dt
      assert.ok(y>0)
    }
    assert.ok(Math.abs(v.length()-target.length())<1e-9)
    assert.ok(Math.abs(v.x*target.z-v.z*target.x)<1e-9)
    assert.ok(v.angleTo(target)<.022)
    if(height===3)assert.ok(v.y>target.y+.9)
  }
})

test('A late release measures the actual roof beneath the falling player',()=>{
  const world=city([block(91,-12,-100,24,150,21)])
  for(const hz of [24,60,120,144,240]){
    const m=new Motion(world)
    m.teleport(new Vector3(0,22.75,0),north)
    m.setVelocity(new Vector3(0,-60,-31))
    m.update(dt,{forward:north,move:still,boost:true})
    const y=m.pos.y
    let lowest=y
    for(let i=0;i<.15*hz;i++){
      m.update(1/hz,{forward:north,move:still})
      lowest=Math.min(lowest,m.pos.y)
      assert.equal(m.mode,'burst')
    }
    assert.ok(lowest>21&&lowest<y-.5)
    assert.ok(m.pos.y>y&&m.vel.z< -63)
  }
})
