import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {ChaseCamera} from '../../src/engine/camera'
import type {Control} from '../../src/engine/input'
import {controlsAtPhysicsRate} from '../../src/engine/steps'
import {Motion,type MotionAnchor} from '../../src/motion'
import {avenue,north} from './fixtures'
import {midtown} from './midtown'
import {openArc} from '../../src/motion/arc'

test('A catch precisely on a physics tick starts with a zero slice of lift',()=>{
  const v=new Vector3(-.1,-57,-19),before=v.clone()
  assert.equal(openArc(v,north,0,140,76),0)
  assert.deepEqual(v,before)
})

const rates=[24,60,90,120,144]

test('A prepared dive in a clear avenue loads progressively after contact and keeps its climb',()=>{
  const world=avenue(42,300,20)
  for(const hz of rates)for(const payout of [false,true]){
    const m=new Motion(world),c=new ChaseCamera(world)
    m.teleport(new Vector3(0,176,0),north)
    m.setVelocity(new Vector3(0,0,-25))
    c.resize(1280,720);c.reset(m)
    const f:Control={move:new Vector3(),forward:new Vector3(),vertical:1,horizontal:0,
      yaw:0,pitch:0,zoom:0,strike:false,snare:false,surge:false,dive:true,swing:true}
    const v=new Vector3(),a=new Vector3(),previous=new Vector3()
    let low=176,climb=0,peak=0,change=0,load=0
    for(let i=0;i<7.5*hz;i++){
      if(payout&&m.anchors.length)f.vertical=-1
      controlsAtPhysicsRate(1/hz,f,dt=>{
        c.steer(dt,m,f)
        v.copy(m.vel)
        m.update(dt,f)
        a.subVectors(m.vel,v).divideScalar(dt)
        const web=m.anchors[0]
        if(web){
          if(web.age<web.flight!)assert.equal(web.tension,0)
          if(web.age<web.flight!+.12){
            peak=Math.max(peak,a.length())
            change=Math.max(change,a.distanceTo(previous))
          }
          if(web.tension>.17)load+=dt
          low=Math.min(low,m.pos.y)
          climb=Math.max(climb,m.pos.y-low)
        }
        previous.copy(a)
      })
      c.update(1/hz,m)
    }
    const label=JSON.stringify({hz,payout,peak,change,low,load,climb})
    assert.ok(peak>100&&change<54,label)
    assert.ok(load>3&&low>8&&low<17&&climb>40,label)
  }
})

test('Last-second catches retain full braking over the street',()=>{
  const world=avenue(42,300,20)
  for(const hz of rates)for(const [height,down,speed] of [[30,42,6],[38,52,12],[62,72,6]]){
    const m=new Motion(world)
    m.teleport(new Vector3(0,height,0),north)
    m.setVelocity(new Vector3(0,-down,-speed))
    let low=height
    for(let frame=0;frame<2.1*hz;frame++){
      m.update(1/hz,{forward:north,move:north,swing:true,dive:true})
      assert.ok(!m.grounded)
      low=Math.min(low,m.pos.y)
    }
    assert.ok(low>.6&&low<5&&m.vel.y>12,JSON.stringify({hz,height,low,vy:m.vel.y}))
  }
})

test('A tight corner or late wrist turn preserves the second shot through a Midtown dive',async()=>{
  const world=await midtown(true)
  // A half-metre difference in the opening path hides the free hand's
  // target as it winds up, even though the first strand still clears.
  for(const [hz,p,v] of [
    [144,[-592.508304,71.522532,36.370374],[6.103567,-41.859210,-10.955121]],
    [120,[760.215660,64.852318,-238.430903],[7.773816,-42.836666,-14.024384]],
  ] as const){
    const m=new Motion(world),velocity=new Vector3(...v)
    const aim=velocity.clone().setY(0).normalize()
    m.teleport(new Vector3(...p),aim)
    m.setVelocity(velocity)
    let first:MotionAnchor|undefined,second:MotionAnchor|undefined
    for(let i=0;i<2*hz;i++){
      m.update(1/hz,{forward:aim,move:aim,swing:true,dive:true,switchWeb:!!first&&first.age>.46})
      first??=m.anchors[0]
      second??=m.anchors[1]
      if(second&&m.anchors[0]===second)break
    }
    assert.ok(first&&second&&second.carried&&m.anchors[0]===second,hz+' Hz')
  }
})
