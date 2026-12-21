import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {landing} from '../../src/game/patrol'
import {nassau} from '../../src/world/landmarks/campus/nassau'
import {raycast} from '../../src/motion'
import {city,block,north} from './fixtures'

const street={x:0,z:0,name:'path',area:'campus',street:true}
test('An unobstructed street spawn preserves position and heading',()=>{
  const pose=landing(city(),street,north.clone())
  assert.deepEqual(pose.base,new Vector3())
  assert.deepEqual(pose.forward,north)
  assert.ok(!pose.perch)
})
test('Street travel at a facade opens toward traversable ground with a clear chase shoulder',()=>{
  const world=city([block(1,-24,-20,48,19,20)])
  const {base,forward}=landing(world,street,north.clone())
  assert.ok(base.length()<=8.01)
  const eye=base.clone().add(new Vector3(0,1.2,0))
  assert.ok(!raycast(world,eye,eye.clone().addScaledVector(forward,8),.4))
  assert.ok(!raycast(world,eye,eye.clone().addScaledVector(forward,-3.2),.33))
})
test('Nassau Hall bronze and stone stop both a shoulder camera and the player',()=>{
  const model=nassau()
  try{
    const {site}=model,w=city(site.forms)
    const at=(x:number,y:number,z:number)=>{
      const [u,v]=site.point(x,z)
      return new Vector3(u,site.y+y,v)
    }
    for(const s of [-1,1]){
      const from=at(.41,1.78,-14.55),eye=at(.41+4*s,1.78,-14.55)
      assert.ok(raycast(w,from,eye,.14))
      assert.ok(raycast(w,from,eye,.4))
      assert.ok(!raycast(w,at(.41,3.5,-14.55),at(.41+4*s,3.5,-14.55),.14))
    }
  } finally {model.site.dispose();model.dispose?.()}
})
