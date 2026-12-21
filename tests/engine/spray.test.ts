import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {Spray} from '../../src/engine/spray'
import {Motion} from '../../src/motion'
import {city,north} from '../motion/fixtures'

function fixture(){
  const scene=new T.Scene(),spray=new Spray(scene),m=new Motion(city([],true))
  m.teleport(new T.Vector3(35,0,18),north)
  m.mode='skim'
  const mesh=scene.children[0] as T.Mesh<T.InstancedBufferGeometry,T.ShaderMaterial>
  return {scene,spray,m,mesh,g:mesh.geometry}
}

test('A water impact throws droplets into ballistic arcs and leaves floating foam',()=>{
  const {spray,m,g,mesh}=fixture()
  const point=m.pos.clone(),velocity=new T.Vector3(6,0,-8)
  spray.impact(point,velocity,0)
  assert.equal(mesh.visible,false)
  spray.impact(point,velocity,.2)
  const light=g.instanceCount
  spray.reset()
  spray.impact(point,velocity,1)
  assert.ok(g.instanceCount>2*light)
  assert.ok(mesh.visible&&!mesh.material.depthWrite)
  assert.deepEqual(m.pos.toArray(),[35,0,18])
  assert.deepEqual(velocity.toArray(),[6,0,-8])
  for(let i=0;i<12;i++)spray.update(1/60,m)
  const a=g.attributes.origin,b=g.attributes.particle
  let height=0,drops=0,sprayCount=0,foam=0,crown=0
  for(let i=0;i<g.instanceCount;i++){
    const y=a.getY(i)
    assert.ok(y>=point.y&&Number.isFinite(a.getX(i)+a.getZ(i)))
    if(b.getY(i)===0){height=Math.max(height,y);drops++}
    else if(b.getY(i)===1)sprayCount++
    else if(b.getY(i)===2){assert.ok(y<point.y+.04);foam++}
    else {
      assert.ok(Math.abs(y-g.attributes.size.getY(i)-point.y)<1e-5)
      crown++
    }
  }
  assert.ok(height>.92&&height<1.7)
  assert.ok(drops>65&&sprayCount>20&&foam>30&&crown>20)
  for(let i=0;i<130;i++)spray.update(1/60,m)
  assert.equal(g.instanceCount,0)
  assert.equal(mesh.visible,false)
  spray.dispose()
})

test('Planing spray originates at both shoulders and the trailing feet only when touching water',()=>{
  for(const hz of [30,60,120]){
    const {spray,m,g}=fixture()
    m.vel.set(0,0,-14.5)
    m.pos.y=4
    m.grounded=false
    m.mode='fall'
    spray.update(1/hz,m)
    assert.equal(g.instanceCount,0)
    m.pos.y=0
    m.mode='skim'
    const stats=[0,0,0]
    for(let i=0;i<hz;i++){
      m.pos.z-=14.5/hz
      spray.update(1/hz,m)
      const p=g.attributes.origin
      for(let j=0;j<g.instanceCount;j++){
        const dx=p.getX(j)-m.pos.x,dz=p.getZ(j)-m.pos.z
        if(dz<.2&&dx<-.15)stats[0]++
        if(dz<.2&&dx>.15)stats[1]++
        if(dz>1&&dz<1.6)stats[2]++
      }
    }
    assert.ok(stats.every(n=>n>20))
    assert.ok(g.instanceCount>90&&g.instanceCount<270)
    m.vel.set(0,0,0)
    for(let i=0;i<hz;i++)spray.update(1/hz,m)
    assert.equal(g.instanceCount,0)
    spray.dispose()
  }
})

test('Overlapping entries stay bounded and reset releases the persistent draw',()=>{
  const {scene,spray,m,g,mesh}=fixture()
  const records=g.attributes.origin
  for(let i=0;i<30;i++)spray.impact(m.pos,m.vel,2)
  assert.ok(g.instanceCount<=1024&&g.instanceCount>100)
  assert.equal(records,g.attributes.origin)
  spray.reset()
  assert.ok(!mesh.visible&&g.instanceCount===0)
  spray.dispose()
  assert.equal(scene.children.length,0)
})
