import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {Motion} from '../../src/motion'
import {flarePressure,flareWing} from '../../src/motion/flight'
import {block,city,north} from './fixtures'

const rates=[24,30,60,90,120,144]
const save={forward:north,move:north,swing:true,dive:true}

test('A last-second dive beside a low roof shows the wings before correcting the trajectory',()=>{
  for(const hz of rates){
    const world=city([block(18,-40,-39,80,46,99)])
    const events:string[]=[]
    const m=new Motion(world,e=>events.push(e.type))
    m.teleport(new Vector3(0,149,0),north,false)
    m.setVelocity(new Vector3(0,-50.6,-11.7))
    let firstLift=0,peak=0,min=149
    for(let i=0;i<hz*1.12;i++){
      const v=m.vel.clone()
      m.update(1/hz,save)
      assert.equal(m.mode,'glide')
      assert.equal(m.waitingCatch,true)
      assert.equal(m.anchors.length,0)
      assert.ok(v.distanceTo(m.vel)*hz<102)
      if(!firstLift&&m.vel.y>v.y)firstLift=(i+1)/hz
      peak=Math.max(peak,m.flare)
      min=Math.min(min,m.pos.y)
      if((i+1)/hz<=.1){
        assert.ok(m.vel.y<v.y)
        assert.ok(Math.abs(m.vel.z)<=11.7)
      }
    }
    assert.ok(firstLift>.1&&firstLift<.34,[hz,firstLift].join(':'))
    assert.equal(peak,1)
    assert.ok(m.vel.z< -46&&min>102)
    assert.deepEqual(events,['glide'])
  }
})

test('An auto-catch over water uses only deployed wings and clears the surface at all input rates',()=>{
  for(const hz of rates)for(const down of [0,30,59]){
    const m=new Motion(city([],true))
    m.teleport(new Vector3(0,128,0),north,false)
    m.setVelocity(new Vector3(0,-down,-21))
    let dive=0,glide=0,low=128,pressure=0
    for(let i=0;i<hz*6;i++){
      m.update(1/hz,save)
      assert.ok(!m.anchors.length&&!m.grounded)
      if(m.mode==='dive')dive++
      if(m.mode==='glide')glide++
      low=Math.min(low,m.pos.y)
      pressure=Math.max(pressure,m.flare)
    }
    assert.ok(low>2&&low<40&&pressure>.9&&dive>0&&glide>0)
    m.update(1/hz,{forward:north,move:north})
    assert.equal(m.waitingCatch,false)
    assert.equal(m.flare,0)
  }
})

test('Wing lift cannot add kinetic energy and unassisted free fall never deploys it',()=>{
  for(const hz of rates){
    const dt=1/hz
    for(const t of [0,.13,.24,.67,1.2,2.67])for(const y of [-79,-50,-28,-5]){
      const v=new Vector3(-4,y,-27)
      const gravity=v.clone()
      gravity.y-=9.81*dt
      flareWing(v,north,dt,flarePressure(t))
      assert.ok(v.length()<gravity.length())
    }
    for(const manual of [true,false]){
      const m=new Motion(city())
      m.manualSwing=manual
      m.teleport(new Vector3(0,53,0),north,false)
      m.setVelocity(new Vector3(0,-47,-15))
      for(let i=0;i<hz*.74;i++){
        m.update(dt,{...save,swing:manual})
        assert.equal(m.mode,'dive')
        assert.equal(m.flare,0)
        assert.equal(m.waitingCatch,false)
      }
    }
  }
})

test('Holding both controls resumes the dive beyond the last ledge once the wings have unloaded',()=>{
  for(const hz of rates)for(const span of [39,77,180]){
    const m=new Motion(city([block(18,-40,-span,80,span+6,99)]))
    m.teleport(new Vector3(0,149,0),north,false)
    m.setVelocity(new Vector3(0,-50.6,-11.7))
    let start=0
    // Give each path the same interval to accelerate after the drop.
    for(let i=0;i<(start?start+.73:2.4)*hz;i++){
      const before=m.vel.clone()
      m.update(1/hz,save)
      assert.ok(m.vel.distanceTo(before)*hz<98)
      if(m.mode==='dive'&&!start){
        start=(i+1)/hz
        assert.ok(-m.pos.z>span+.5,'still above the roof')
        assert.equal(m.flare,0)
        assert.equal(m.waitingCatch,false)
      }
      if(start)assert.equal(m.mode,'dive')
      else assert.equal(m.mode,'glide')
    }
    if(span===180)assert.equal(start,0)
    else {
      assert.ok(start>=1.42&&start<2.01)
      assert.ok(m.vel.y< -21)
    }
  }
})

test('A short opening between two high roofs is not a safe place to restart a held dive',()=>{
  for(const hz of rates){
    const m=new Motion(city([block(18,-40,-39,80,46,99),block(22,-40,-187,80,40,96)]))
    m.teleport(new Vector3(0,149,0),north,false)
    m.setVelocity(new Vector3(0,-50.6,-11.7))
    for(let i=0;i<2.33*hz;i++){
      m.update(1/hz,save)
      assert.notEqual(m.mode,'dive')
      assert.ok(!m.grounded&&!m.impactWall)
    }
  }
})

test('A rising near miss keeps one continuous glide over the next roof',()=>{
  for(const hz of rates)for(const height of [87,102]){
    const events:string[]=[]
    const m=new Motion(city([block(18,-40,-39,80,46,99),block(20,-40,-274,80,90,height)]),
      e=>events.push(e.type))
    m.teleport(new Vector3(0,149,0),north,false)
    m.setVelocity(new Vector3(0,-50.6,-11.7))
    let rise=0,min=Infinity
    for(let i=0;i<hz*5.5;i++){
      const v=m.vel.clone()
      m.update(1/hz,save)
      rise=Math.max(rise,m.vel.y)
      assert.ok(!m.grounded&&!m.impactWall)
      if(m.pos.z< -184)min=Math.min(min,m.pos.y-height)
      assert.ok(v.distanceTo(m.vel)*hz<112)
      assert.equal(m.mode,'glide')
    }
    assert.ok(rise>1&&min>.2&&min<7)
    assert.deepEqual(events,['glide'])
  }
})

test('The glide cushion follows elevated terrace height without auto-jumping at the seam',()=>{
  for(const hz of rates){
    const events:string[]=[]
    const m=new Motion(city([block(18,-40,-39,80,46,99),block(20,-40,-144,80,90,99)]),
      e=>events.push(e.type))
    m.teleport(new Vector3(0,149,0),north,false)
    m.setVelocity(new Vector3(0,-50.6,-11.7))
    let low=Infinity
    for(let i=0;i<3.6*hz;i++){
      const v=m.vel.clone()
      m.update(1/hz,save)
      assert.ok(!m.grounded&&!m.impactWall)
      if(m.pos.z> -144.4&&m.pos.z< -53.6)low=Math.min(low,m.pos.y-99)
      assert.ok(m.vel.distanceTo(v)*hz<98)
    }
    assert.ok(low>3&&low<6)
    assert.equal(m.mode,'dive')
    assert.deepEqual(events,['glide'])
  }
})

test('Banking through a dive also checks the roof under the curved flight path',async()=>{
  const {ChaseCamera}=await import('../../src/engine/camera')
  const {surfaceHeight}=await import('../../src/motion')
  const world=city([block(1,-40,-39,80,46,99),block(2,-40,-121,80,30,40)])
  for(const hz of rates)for(const side of [-1,1]){
    const m=new Motion(world),c=new ChaseCamera(world)
    const input={horizontal:0,vertical:1,yaw:0,pitch:0,zoom:0,strike:false,snare:false,surge:false,dive:true,swing:true,move:new Vector3(),forward:new Vector3()}
    m.teleport(new Vector3(0,149,0),north)
    m.setVelocity(new Vector3(0,-50.6,-11.7))
    let low=Infinity,down=0
    for(let k=0;k<hz*4;k++){
      if(k/hz>=1.2){input.horizontal=side;input.vertical=0}
      c.steer(1/hz,m,input)
      m.update(1/hz,input)
      c.update(1/hz,m)
      const p=m.pos
      low=Math.min(low,p.y-surfaceHeight(world,p.x,p.z,p.y+.01,.4))
      if(m.mode==='dive'&&k/hz>1.2)down=Math.max(down,-m.vel.y)
      assert.ok(!m.impactWall&&!m.grounded)
    }
    assert.ok(low>8&&down>37,JSON.stringify({low,down,hz,side}))
  }
})
