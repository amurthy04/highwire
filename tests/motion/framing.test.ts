import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {ChaseCamera} from '../../src/engine/camera'
import type {Control} from '../../src/engine/input'
import {controlsAtPhysicsRate} from '../../src/engine/steps'
import {movement} from '../../src/hero/movement'
import {resetScratch} from '../../src/hero/pose'
import {Motion} from '../../src/motion'
import {makeProbe} from '../hero/skin'
import {avenue,city,north} from './fixtures'

function input():Control {
  return {forward:north.clone(),move:new Vector3(),horizontal:0,vertical:0,
    yaw:0,pitch:0,zoom:0,strike:false,snare:false,surge:false}
}

test('Idle and both planted launch poses keep the mask and rear boot clear of the HUD',()=>{
  const {rig,groups,transform,update,palette}=makeProbe()
  const world=avenue(),m=new Motion(world),camera=new ChaseCamera(world)
  try{
    for(const [aspect,fov,zoom,pitch] of [
      [16/9,62,1,-.058],[16/10,48,.64,-.45],[1,62,.875,.18],[390/844,62,1,-.14]
    ])for(const level of [0,1,2]){
      m.teleport(new Vector3(),north)
      m.level=Math.max(1,level)
      camera.resize(aspect*900,900)
      camera.fov=fov
      camera.reset(m,pitch)
      const f=input()
      f.boost=level>0
      f.zoom=4*(zoom-1)
      camera.steer(1/60,m,f)
      for(let i=0;i<60;i++)m.update(1/60,f)
      camera.update(1,m,undefined,true)
      assert.equal(m.mode,level?'charge':'idle')
      assert.equal(m.anchors.length,level===2?2:0)
      resetScratch()
      movement(rig,m,{time:1,heading:0,bank:0,stride:0,previousSide:1})
      update()
      // The trailing boot projects much lower than the motion origin.
      let top=1,bottom=0
      for(const group of [groups[0],groups[1],groups[6]])for(const i of group){
        const y=.5*(1-transform(i).add(m.pos).project(camera.lens).y)
        top=Math.min(top,y)
        bottom=Math.max(bottom,y)
      }
      assert.ok(top>.09 && bottom<.86,JSON.stringify({aspect,fov,zoom,pitch,level,top,bottom}))
    }
  }finally{palette.depth.dispose()}
})

test('A turned rooftop launch keeps aim and eases into the high speed field of view',()=>{
  for(const hz of [30,60,120]){
    const world=city(),m=new Motion(world),camera=new ChaseCamera(world),f=input()
    const dt=1/hz,lens=camera.lens
    m.teleport(new Vector3(),north,true)
    camera.resize(880,495)
    camera.reset(m)
    for(let i=0;i<hz*2.8;i++){
      f.yaw=i<hz*.6?1.8*dt:0
      f.boost=i>=hz*.6 && i<hz*2.4
      const oldFov=lens.fov,arm=lens.position.clone().sub(m.pos)
      controlsAtPhysicsRate(dt,f,sub=>{camera.steer(sub,m,f);m.update(sub,f)})
      camera.update(dt,m)
      if(i<hz*.6)continue
      assert.ok(Math.abs(camera.yaw-1.08)<1e-6)
      if(f.boost)assert.ok(Math.abs(lens.rotation.x+.058)<1e-6)
      else {
        assert.equal(m.mode,'burst')
        assert.ok(Math.abs(lens.fov-oldFov)<65*dt)
        assert.ok(lens.position.clone().sub(m.pos).distanceTo(arm)<9*dt)
      }
    }
    assert.ok(lens.fov>67)
  }
})
