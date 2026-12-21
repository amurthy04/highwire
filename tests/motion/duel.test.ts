import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {Motion} from '../../src/motion'
import {ChaseCamera} from '../../src/engine/camera'
import {Arena} from '../../src/combat/arena'
import {city,north} from './fixtures'
import type {Control} from '../../src/engine/input'

function setup(aspect:number){
 const world=city(),m=new Motion(world),camera=new ChaseCamera(world)
 m.teleport(new Vector3(0,0,0),north)
 camera.resize(aspect*900,900)
 camera.reset(m)
 const arena=new Arena(m,world)
 const foe=arena.spawn({kind:'doom',id:'test',position:new Vector3(0,2,-4)})
 arena.state.target=foe
 arena.state.active=true
 const controls={move:new Vector3(),forward:north.clone(),zoom:0,yaw:0,pitch:0,horizontal:0,vertical:0,strike:true} as Control
 return {m,camera,world,arena,foe,controls}
}
test('Close airborne duels maintain separate silhouettes without steering the strike',()=>{
 for(const aspect of [16/9,16/10,1,390/844]){
  const {m,camera,arena,foe,controls}=setup(aspect)
  m.pos.y=5
  for(let i=0;i<=120;i++){
    const n=1.33+Math.max(0,30-i*.52)
    foe.position.set(0,6.125,-n)
    foe.distance=n
    camera.steer(1/60,m,controls,arena.state)
    camera.update(1/60,m,arena.state)
    const hero=m.pos.clone().add(new Vector3(0,1.14,0)).project(camera.lens)
    const target=foe.position.clone().project(camera.lens)
    assert.ok(Math.abs(hero.x)<.81&&Math.abs(target.x)<.84,[aspect,i,hero.x,target.x].join(','))
    assert.ok(Math.abs(target.y)<.55&&Math.abs(hero.y)<.5)
    assert.ok(Math.abs(controls.forward.x)<1e-7&&controls.forward.z<-.94)
    if(i>94)assert.ok(target.x-hero.x>.24,[hero.x,target.x].join(','))
  }
 }
})
test('Landmark pitch remains steady at rest and yields to manual aim',()=>{
 const {m,camera,controls}=setup(16/9)
 m.grounded=true
 camera.reset(m,.203)
 controls.strike=false
 for(let i=0;i<120;i++){camera.steer(1/60,m,controls);camera.update(1/60,m)}
 assert.ok(Math.abs(camera.lens.rotation.x-.203)<.001)
 controls.pitch=-.24
 camera.steer(1/60,m,controls);camera.update(1/60,m)
 assert.ok(camera.lens.rotation.x<0)
})
