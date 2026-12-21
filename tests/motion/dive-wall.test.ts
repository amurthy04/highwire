import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {ChaseCamera} from '../../src/engine/camera'
import {controlsAtPhysicsRate,WebButton} from '../../src/engine/steps'
import type {Control} from '../../src/engine/input'
import {Motion,surfaceHeight,type MotionAnchor} from '../../src/motion'
import {recoveryZone} from '../../src/motion/arc'
import {roofAt} from '../../src/motion/geometry'
import {START} from '../../src/world/landmarks/perch'
import {block,city,north,still} from './fixtures'
import {midtown} from './midtown'

const rates=[24,30,60,120,144]
const dive={forward:north,move:still,swing:true,dive:true}

test('A dive after switching webs in Midtown slides down the glass and loads a real swing',async()=>{
  const world=await midtown(true)
  const spawn=new Vector3(START.x,surfaceHeight(world,START.x,START.z),START.z)
  const heading=new Vector3(START.dx,0,START.dz).normalize()
  for(const hz of rates){
    const m=new Motion(world),c=new ChaseCamera(world),button=new WebButton()
    m.teleport(spawn,heading,true)
    c.resize(880,495);c.reset(m)
    const f:Control={forward:new Vector3(),move:new Vector3(),yaw:0,pitch:0,zoom:0,vertical:0,horizontal:0,
      strike:false,snare:false,surge:false,swing:true}
    let switched=false,peak=0,low=Infinity,slide=0,load=0,fastest=0
    // Turn right from the starting perch, switch hands, then hold C
    // just before the rising arc reaches the broad face of the tower.
    for(const [seconds,key] of [[2.4,'D'],[14/60,'E'],[1.2,''],[6.25,'C']] as const){
      f.horizontal=+(key==='D')
      f.snare=key==='E'
      f.dive=key==='C'
      for(let i=0;i<Math.round(seconds*hz);i++){
        f.switchWeb=button.switch(f,false)
        controlsAtPhysicsRate(1/hz,f,dt=>{
          c.steer(dt,m,f);m.update(dt,f)
          if(m.switchWindow>0)switched=true
          if(!f.dive)return
          assert.ok(!m.grounded&&m.mode!=='wallrun'&&m.mode!=='vault',hz+' Hz '+m.mode)
          const {x,y,z}=m.pos
          peak=Math.max(peak,y);low=Math.min(low,y)
          for(const b of world.query(x,z,.42)){
            assert.ok(roofAt(b,x,z,.399)<=y+.001,'entered solid building '+b.id)
            if(m.mode==='dive'&&m.vel.y<0&&roofAt(b,x,z,.41)>y)slide-=m.vel.y*dt
          }
          if(m.anchors[0]?.tension>.2){
            load+=dt
            fastest=Math.max(fastest,m.vel.length())
          }
        })
        c.update(1/hz,m)
      }
    }
    assert.ok(switched&&slide>50&&peak-low>80&&m.pos.y>low+10,
      JSON.stringify({hz,switched,slide,peak,low,y:m.pos.y}))
    assert.ok(load>1.1&&fastest>40,hz+' Hz catch')
  }
})

test('A vertical wall slide opens along the unblocked side with a line or wings',()=>{
  for(const hz of rates)for(const sign of [-1,1])for(const anchorable of [true,false]){
    const world=city([
      {...block(41,-180,-80,360,75,225),anchorable},
      {...block(42,sign<0?7:-42,-5,35,72,225),anchorable}
    ])
    const m=new Motion(world)
    m.teleport(new Vector3(0,165,0),north)
    m.setVelocity(new Vector3(0,-30,-20))
    let low=Infinity,down=0,load=0,flare=0
    for(let i=0;i<hz*4.6;i++){
      const v=m.vel.clone()
      m.update(1/hz,dive)
      assert.ok(m.pos.z>=-4.6001&&!m.grounded&&m.mode!=='wallrun')
      if(m.mode==='dive')assert.equal(m.vel.x,0,'no sideways kick from bare glass')
      if(m.lowCatch)assert.ok((m.vel.length()-v.length())*hz<24)
      low=Math.min(low,m.pos.y)
      down=Math.min(down,m.vel.y)
      flare=Math.max(flare,m.flare)
      const a=m.anchors[0]
      if(a){
        assert.ok(anchorable&&a.point.x*sign>20&&a.buildingId===41)
        if(a.age<a.flight!)assert.equal(a.tension,0)
        if(a.tension>.2)load+=1/hz
      }
    }
    assert.ok(low>3&&low<19&&down< -46&&sign*m.pos.x>65)
    assert.ok(anchorable?load>1.4&&flare===0:flare>.95)
  }
})

test('A high wall cannot mask a lower terrace or the low side of a pitched roof',()=>{
  const wall=block(1,-25,-30,50,25,230)
  const terrace=block(2,-25,-30,50,35,110)
  const slope={...terrace,height:150,roofY:[150,150,100,100]}
  const start=new Vector3(0,135,0),vel=new Vector3(0,-46,-10)
  const opening=(blocks:typeof wall[])=>recoveryZone(city(blocks),start,vel,new Vector3(),true)
  assert.ok(!opening([wall]))
  assert.ok(opening([wall,terrace]))
  assert.ok(opening([wall,slope]))
})

test('Releasing C restores deliberate climbing and an unassisted dive can still land',()=>{
  const w=city([block(1,-80,-30,160,25,230)])
  for(const hz of rates)for(const manual of [false,true]){
    const m=new Motion(w)
    m.manualSwing=manual
    m.teleport(new Vector3(0,82,0),north)
    m.setVelocity(new Vector3(0,-24,-19))
    for(let i=0;i<hz*.6;i++)m.update(1/hz,dive)
    assert.equal(String(m.mode),'dive')
    if(manual){
      for(let i=0;i<hz*2;i++){
        m.update(1/hz,dive)
        assert.ok(!m.lowCatch&&!m.anchors.length)
      }
      assert.ok(m.grounded&&m.pos.y===0)
    }else{
      for(let i=0;i<hz*.86;i++)m.update(1/hz,{forward:north,move:north,swing:true})
      assert.ok(m.mode==='wallrun'&&m.vel.y>10)
    }
  }
})

test('Pulling back for a long catch at a Murray Hill wall carries the same shot through contact',async()=>{
  const world=await midtown(true)
  const forward=new Vector3(-.593,0,.805).normalize()
  const payout={forward,move:forward.clone().negate(),swing:true}
  for(const hz of rates){
    // The instant C gives way to Shift + S in a 172 km/h dive. The shot
    // is still in flight when the body reaches the first brick facade.
    const m=new Motion(world)
    m.teleport(new Vector3(332.32,60.65,-142.87),forward)
    m.setVelocity(new Vector3(-6.39,-46.65,8.67))
    let shot:MotionAnchor|undefined,load=0,low=Infinity
    for(let i=0;i<2*hz;i++){
      m.update(1/hz,payout)
      assert.ok(!m.grounded&&m.mode!=='wallrun'&&m.mode!=='vault',hz+' Hz '+m.mode)
      const {x,y,z}=m.pos,a=m.anchors[0]
      low=Math.min(low,y)
      for(const b of world.query(x,z,.42)){
        assert.ok(roofAt(b,x,z,.399)<=y+.001)
        if(a&&a.age<a.flight!&&roofAt(b,x,z,.41)>y)shot??=a
      }
      if(a&&a===shot&&a.tension>.2)load+=1/hz
    }
    assert.ok(shot&&load>.55&&low<32&&m.pos.y>low+3&&m.pos.x<305,
      JSON.stringify({hz,load,low,pos:m.pos}))
  }
})

test('Pulling back with swing held releases a descending wall run even where there is no hook',()=>{
  const world=city([{...block(1,-80,-30,160,25,230),anchorable:false}])
  const back=north.clone().negate()
  for(const hz of rates)for(const manual of [false,true]){
    const m=new Motion(world)
    m.manualSwing=manual
    m.teleport(new Vector3(0,82,0),north)
    m.setVelocity(new Vector3(0,-24,-19))
    for(let i=0;i<.6*hz;i++)m.update(1/hz,{forward:north,move:still,dive:true})
    for(let i=0;i<.1*hz;i++)m.update(1/hz,{forward:north,move:north})
    assert.equal(String(m.mode),'wallrun')
    assert.ok(m.vel.y< -15)
    for(let i=0;i<.9*hz;i++){
      m.update(1/hz,{forward:north,move:back,swing:true})
      assert.ok(m.vel.y<0&&!m.anchors.length&&m.mode!=='wallrun')
    }
    assert.equal(String(m.mode),manual?'fall':'glide')
    if(manual){
      assert.ok(m.braced)
      m.update(1/hz,{forward:north,move:still,jump:true})
      assert.ok(m.wallExit&&m.vel.z>12&&m.vel.y>12)
    }
  }
})
