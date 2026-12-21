import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {ChaseCamera} from '../../src/engine/camera'
import type {Control} from '../../src/engine/input'
import {controlsAtPhysicsRate} from '../../src/engine/steps'
import {Motion,surfaceHeight} from '../../src/motion'
import {CHEST} from '../../src/motion/cable'
import {START} from '../../src/world/landmarks/perch'
import {avenue,north} from './fixtures'
import {midtown} from './midtown'

const rates=[24,60,90,120,144]
const back=north.clone().negate()
const feed={forward:north,move:back,swing:true}
const reel={forward:north,move:north,swing:true,glide:true}

test('Holding payout from the cast or after a reel keeps a loaded arc without a slack catch',()=>{
  const world=avenue(42,300,20)
  for(const hz of rates)for(const speed of [12,25,40,55])for(const wind of [false,true]){
    const m=new Motion(world)
    m.teleport(new Vector3(0,176,0),north)
    m.setVelocity(new Vector3(0,0,-speed))
    const chest=new Vector3(),v=new Vector3()
    let slack=0,payout=0,low=176,load=0,climb=0,peak=0
    for(let i=0;i<8*hz;i++){
      v.copy(m.vel)
      m.update(1/hz,wind&&i<.75*hz?reel:feed)
      const a=m.anchors[0]
      if(!a)break
      chest.copy(m.pos).y+=CHEST
      slack=Math.max(slack,a.length-chest.distanceTo(a.point))
      peak=Math.max(peak,v.distanceTo(m.vel)*hz)
      payout+=Math.max(0,-m.reelSpeed)/hz
      if(a.tension>.18)load+=1/hz
      low=Math.min(low,m.pos.y)
      climb=Math.max(climb,m.pos.y-low)
    }
    const label=JSON.stringify({hz,speed,wind,slack,payout,load,peak,climb})
    assert.ok(slack<.4&&peak<(wind?80:42),label)
    assert.ok(payout>7&&load>3.5&&climb>15,label)
    assert.ok(!m.anchors.length&&m.vel.y>3,label)
  }
})

test('Reeling after a payout on a regular cast does not trigger a dive recovery impulse',()=>{
  for(const hz of rates)for(const speed of [25,40,55]){
    const m=new Motion(avenue(42,300,20))
    m.teleport(new Vector3(0,176,0),north)
    m.setVelocity(new Vector3(0,0,-speed))
    let change=0
    const last=new Vector3(),accel=new Vector3()
    for(let i=0;i<2*hz;i++){
      const t=i/hz
      const input=t<.75||t>=1.5?reel:feed
      const slices=Math.ceil(120/hz),dt=1/(hz*slices)
      for(let j=0;j<slices;j++){
        accel.copy(m.vel)
        m.update(dt,input)
        accel.subVectors(m.vel,accel).divideScalar(dt)
        if(t>1.4)change=Math.max(change,last.distanceTo(accel))
        last.copy(accel)
      }
    }
    assert.ok(m.extended&&m.reelSpeed>10&&m.vel.y>10)
    assert.ok(change<42,JSON.stringify({hz,speed,change}))
  }
})

test('Payout keeps the first safety catch clear of the stepped tower even after releasing dive',async()=>{
  const world=await midtown(true)
  const spawn=new Vector3(START.x,surfaceHeight(world,START.x,START.z),START.z)
  const heading=new Vector3(START.dx,0,START.dz).normalize()
  for(const hz of rates)for(const release of [false,true]){
    const m=new Motion(world),c=new ChaseCamera(world)
    m.teleport(spawn,heading,true)
    c.resize(880,495);c.reset(m)
    const f:Control={forward:new Vector3(),move:new Vector3(),yaw:0,pitch:0,zoom:0,vertical:1,horizontal:0,
      strike:false,snare:false,surge:false,swing:true,dive:true}
    let first=0,low=Infinity,climb=0,payout=0
    for(let i=0;i<6*hz;i++){
      const t=i/hz
      if(first){
        f.vertical=-1
        if(release&&t>=first+.5)f.dive=false
      }
      controlsAtPhysicsRate(1/hz,f,dt=>{
        c.steer(dt,m,f)
        m.update(dt,f)
        if(!first&&m.extended)first=t
        if(!first)return
        assert.ok(!m.grounded&&m.mode==='swing'&&m.vel.length()>16,hz+' Hz at '+t)
        low=Math.min(low,m.pos.y)
        climb=Math.max(climb,m.pos.y-low)
        payout+=Math.max(0,-m.reelSpeed)*dt
      })
      c.update(1/hz,m)
    }
    assert.ok(first>0&&first<2&&climb>23&&payout>7,JSON.stringify({hz,release,first,climb,payout}))
  }
})
