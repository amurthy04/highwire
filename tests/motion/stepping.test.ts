import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {ChaseCamera} from '../../src/engine/camera'
import {controlsAtPhysicsRate} from '../../src/engine/steps'
import type {Control} from '../../src/engine/input'
import {Motion,surfaceHeight} from '../../src/motion'
import {START} from '../../src/world/landmarks/perch'
import {midtown} from './midtown'

function controls():Control {
  return {forward:new Vector3(),move:new Vector3(),yaw:0,pitch:0,zoom:0,vertical:1,horizontal:0,
    strike:false,snare:false,surge:false,swing:true}
}

test('Mouse delta and held buttons survive variable frame rates, pause and a 76 ms hitch',()=>{
  for(const dt of [.076,1/24,1/30,1/60,1/80,1/120,1/144,1/165]){
    const f=controls()
    Object.assign(f,{yaw:.49,pitch:-.15,zoom:2,jump:true})
    let time=0,yaw=0,pitch=0,zoom=0
    controlsAtPhysicsRate(dt,f,sub=>{
      assert.ok(sub<1/120+1e-10)
      assert.ok(f.jump&&f.swing)
      time+=sub;yaw+=f.yaw;pitch+=f.pitch;zoom+=f.zoom
    })
    assert.ok(Math.abs(time-dt)<1e-9&&Math.abs(.49-yaw)<1e-9&&Math.abs(pitch+.15)<1e-9&&Math.abs(zoom-2)<1e-9)
    let count=0
    controlsAtPhysicsRate(dt,f,()=>{count++;return false})
    assert.equal(count,1)
    assert.deepEqual([f.yaw,f.pitch,f.zoom],[.49,-.15,2])
  }
})

test('The same turns, dive and tricks in surveyed Midtown follow the same line at 24, 30, 40, 60 and 120 Hz',async()=>{
  const world=await midtown(true)
  const spawn=new Vector3(START.x,surfaceHeight(world,START.x,START.z),START.z)
  const forward=new Vector3(START.dx,0,START.dz).normalize()
  const run=(hz:number)=>{
    const m=new Motion(world)
    m.teleport(spawn,forward,true)
    const c=new ChaseCamera(world)
    c.resize(1920,1080);c.reset(m)
    const f=controls()
    const frames:number[][]=[]
    for(let i=0;i<hz*14;i++){
      const u=i/hz
      f.dive=u<3.5
      f.swing=u<5.5||u>=7.5
      f.trick=u>=5.5&&u<7
      f.horizontal=u>=6&&u<6.5?1:u>=9&&u<9.5?-.5:0
      f.vertical=u>=5.5&&u<6?0:1
      f.yaw=u>=10&&u<11?.5/hz:0
      f.pitch=u>=10&&u<10.5?-.18/hz:0
      controlsAtPhysicsRate(1/hz,f,dt=>{
        c.steer(dt,m,f)
        m.update(dt,f)
        frames.push([...m.pos.toArray(),...m.vel.toArray(),m.trickChain,m.anchors.length])
      })
      c.update(1/hz,m)
    }
    return frames
  }
  const ref=run(120)
  assert.ok(ref.some(f=>f[6]>=2))
  assert.ok(ref.some(f=>f[1]<115)&&ref.some(f=>f[4]>20))
  for(const hz of [24,30,40,60]){
    const actual=run(hz)
    assert.equal(actual.length,ref.length)
    for(let i=0;i<actual.length;i++)for(let j=0;j<actual[i].length;j++)
      assert.ok(Math.abs(actual[i][j]-ref[i][j])<1e-6,hz+' Hz tick '+i+' component '+j)
  }
})

test('From the starting roof a slightly delayed dive clears the stepped stone tower without killing speed',async()=>{
  const world=await midtown(true)
  const spawn=new Vector3(START.x,surfaceHeight(world,START.x,START.z),START.z)
  const forward=new Vector3(START.dx,0,START.dz).normalize()
  // This was a two-wall collision at 142 km/h. The downward ray cleared
  // the terraces, while the forward portion of the opening swing did not.
  for(const hz of [24,30,60,120,144])for(const lead of [.3,.7,.95,1,1.05,1.2]){
    const m=new Motion(world),c=new ChaseCamera(world),f=controls()
    m.teleport(spawn,forward,true)
    c.resize(880,495);c.reset(m)
    let height=Infinity,catchTime=Infinity,load=0,speed=Infinity,climb=0
    const label=hz+' Hz, dive at '+lead+'s'
    for(let i=0;i<6.65*hz;i++){
      const t=i/hz
      f.dive=t>=lead&&t<5
      controlsAtPhysicsRate(1/hz,f,d=>{c.steer(d,m,f);m.update(d,f)})
      c.update(1/hz,m)
      if(t<=lead)continue
      assert.ok(!m.grounded&&m.mode!=='wallrun'&&m.mode!=='vault',label)
      height=Math.min(height,m.pos.y)
      if(m.extended)catchTime=Math.min(catchTime,t)
      if(t>=catchTime&&t<catchTime+1.5)speed=Math.min(speed,m.vel.length())
      if((m.anchors[0]?.tension??0)>.22)load+=1/hz
      climb=Math.max(climb,m.pos.y-height)
    }
    assert.ok(catchTime<3.5&&speed>34&&load>1.05,label+' speed '+speed+' load '+load)
    assert.ok(height<spawn.y-50&&climb>36,label+' low '+height+' climb '+climb)
  }
})
