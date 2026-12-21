import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Vector3} from 'three'
import {Motion,type MotionAnchor} from '../../src/motion'
import {CHEST} from '../../src/motion/cable'
import {CornerLoad} from '../../src/hero/corner'
import {city} from '../motion/fixtures'
import {probe} from './player'

test('Reeling past a roof edge keeps the stacked gloves on the strand without jolting the body',()=>{
  // A reduced, mirrored version of the first turn out of Midtown. The
  // eave takes over 110 metres of cable while both hands are closed.
  for(const side of [-1,1] as const)for(const hz of [24,30,60,90,120,144]){
    const v=(x=0,y=0,z=0)=>new Vector3(x*side,y,z)
    const points=[6.7,3.4,1,14,-6.5,12.8,.5,0,.9,.2].map((n,i)=>i%2?n:n*side)
    const m=new Motion(city([{id:1,base:0,height:48.096,points}]))
    const forward=v(-.675,0,.739).normalize()
    m.manualSwing=true
    m.teleport(v(27.5,41.1,-3),forward)
    m.setVelocity(v(-21,-14,24))
    const hook=v(-102.607,82.827,-28.505)
    const chest=()=>m.pos.clone().add(v(0,CHEST,0))
    const line:MotionAnchor={side,point:hook,length:hook.distanceTo(chest()),age:1.1,flight:.275,tension:.51,buildingId:2}
    m.mode='swing'
    m.anchors.push(line)
    const {player,joint}=probe()
    const dt=1/hz,limit=58+.011*hz*hz
    const bones=['wrist_L','wrist_R','head','spine01','foot_L','foot_R']
    const last=bones.map(()=>v()),velocity=bones.map(()=>v())
    let time=0,angle=0
    try{
      for(let i=0;i<.6*hz;i++){
        m.update(dt,{forward,move:forward,glide:true,swing:true})
        if(m.anchors[0]!==line)break
        const pivot=line.point.clone(),length=line.length
        player.update(dt,m)
        assert.ok(line.point.equals(pivot)&&line.length===length)
        if(line.bends?.length){
          assert.equal(line.bends[0],hook)
          assert.ok(length<25)
          if(!time)angle=pivot.sub(chest()).angleTo(hook.clone().sub(chest()))
          const hand=player.wrist(side,v()),other=player.wrist(side===1?-1:1,v())
          const axis=line.point.clone().sub(hand).normalize()
          assert.ok(other.sub(hand).cross(axis).length()<.003,'upper glove left the live strand')
          time+=dt
        }
        for(const [n,name] of bones.entries()){
          const p=joint(name).sub(m.pos)
          const speed=p.clone().sub(last[n]).multiplyScalar(hz)
          if(time){
            const accel=speed.distanceTo(velocity[n])*hz
            // Allow the small immediate change in the angle between the
            // two palms as the new physical segment crosses their grip.
            assert.ok(accel<[limit,limit,39,28,85,85][n],name+' at '+hz+' Hz, acceleration '+accel)
            if(n<2)assert.ok(speed.length()<3.2,name+' at '+hz+' Hz, speed '+speed.length())
          }
          last[n].copy(p)
          velocity[n].copy(speed)
        }
        if(time>=.115)break
      }
      assert.ok(time>.08)
      // With the shorter physics substeps the line can catch the
      // vertical chamfer just before it would have hit the flat eave.
      if(120%hz===0)assert.ok(angle>.16)
    }finally{player.dispose()}
  }
})

test('A second bend, an unwrap and a replacement line each start with the right support',()=>{
  const m=new Motion(city()),corner=new CornerLoad()
  const pin=new Vector3(0,60,-110),elbow=new Vector3(3,23,-32)
  const line:MotionAnchor={point:pin,side:1,age:2,length:125,tension:.8,buildingId:1}
  m.mode='swing'
  m.anchors.push(line)
  const step=()=>{corner.advance(m,1/120,false);return corner.read(line)}
  assert.equal(step(),line)
  line.point=elbow;line.length=40;line.bends=[pin]
  for(let i=0;i<5;i++)step()
  const before=step().length
  assert.ok(before>40&&before<125)
  line.point=new Vector3(4,14,-14);line.length=20;line.bends.unshift(elbow)
  assert.ok(Math.abs(step().length-before)<4)
  line.point=pin;line.length=125;line.bends=[]
  assert.ok(step().length<before+4)
  for(let i=0;i<14;i++)step()
  assert.equal(step(),line)
  line.point=elbow;line.length=40;line.bends=[pin]
  assert.notEqual(step(),line)
  const fresh={...line,point:pin,length:125,bends:undefined,age:0}
  m.anchors[0]=fresh
  corner.advance(m,1/120,false)
  assert.equal(corner.read(fresh),fresh)
})
