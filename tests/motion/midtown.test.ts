import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3 } from 'three'
import { Motion, raycast, surfaceHeight } from '../../src/motion'
import { still } from './fixtures'
import { midtown } from './midtown'

test('Surveyed Midtown perches have real visible anchors and continuous one-button traversal',async()=>{
  const world=await midtown()
  assert.ok(world.buildings.length>9000)
  assert.ok(world.buildings.some(b=>b.roofY?.length))
  for (const [x,y,z,dx,dz] of [
    [457.086,96.357,-289.708,-0.552410,0.833572],
    [379.773,168.007,-329.854,-0.448649,0.893708],
    [-414.697,102.2,244.655,0.518634,-0.854996],
    [-236.293,95.38,-386.228,0.833572,0.552410],
  ]) {
    const pos=new Vector3(x,y,z)
    const forward=new Vector3(dx,0,dz).normalize()
    assert.ok(Math.abs(surfaceHeight(world,x,z)-y)<0.08)
    let catches=0
    const m=new Motion(world,e=>{if(e.type==='attach')catches++})
    m.teleport(pos,forward,true)
    const input={forward,move:still,swing:true}
    for(let i=0;i<13*60;i++) {
      const previous=m.pos.clone()
      m.update(1/60,input)
      assert.ok(m.pos.distanceTo(previous)<1.7)
      if(i===0) {
        const anchor=m.anchors[0]
        assert.ok(anchor)
        const chest=m.pos.clone()
        chest.y+=1.32
        const hit=raycast(world,chest,anchor.point)
        assert.ok(hit && hit.t>0.99)
      }
    }
    assert.ok(catches>=3)
    assert.ok(m.pos.clone().sub(pos).dot(forward)>300)
  }
})
