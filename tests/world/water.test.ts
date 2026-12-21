import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import type {GeoTile} from '../../src/geo'
import type {Quality} from '../../src/environment'
import {skyCycle} from '../../src/environment'
import {Water,streamBanks,streamShelter} from '../../src/world/water'

function fixture(quality:Quality='high') {
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(63,16/9,.112,6500)
  camera.position.set(140,4,300)
  camera.lookAt(140,1,200)
  camera.updateMatrixWorld()
  const old=T.TextureLoader.prototype.loadAsync
  T.TextureLoader.prototype.loadAsync=async()=>new T.Texture()
  let water:Water
  try{water=new Water(scene,quality)}
  finally{T.TextureLoader.prototype.loadAsync=old}
  const tile:GeoTile={tx:0,tz:0,size:512,lod:'detail',roads:[],buildings:[],trees:[],
    areas:[{kind:'water',points:[40,40,450,40,450,490,40,490]}]}
  water.add(tile)
  const group=scene.getObjectByName('Harbors, rivers and lakes')!
  const mesh=group.children[0] as T.Mesh<T.BufferGeometry,T.ShaderMaterial>
  const pos=new T.Vector3(140,.225,295)
  const calls={target:null as T.WebGLRenderTarget|null,passes:0,fail:false}
  const driver={
    getRenderTarget:()=>calls.target,
    setRenderTarget:(target:T.WebGLRenderTarget|null)=>{calls.target=target},
    shadowMap:{autoUpdate:true},
    render(s:T.Scene,view:T.PerspectiveCamera){
      assert.equal(s,scene)
      assert.ok(!group.visible&&!this.shadowMap.autoUpdate)
      assert.ok(calls.target?.texture.generateMipmaps)
      assert.ok(Math.abs(view.position.y+camera.position.y-.44)<1e-6)
      assert.ok(Math.abs(new T.Vector3(140,.22,245).project(view).z+1)<1e-6)
      assert.ok(new T.Vector3(140,1,245).project(view).z> -1)
      assert.ok(new T.Vector3(140,-1,245).project(view).z< -1)
      calls.passes++
      if(calls.fail)throw new Error('interrupted')
    }
  }
  const tick=(dt:number,software=false)=>water.update(dt,pos,camera,driver as unknown as T.WebGLRenderer,software)
  return {water,mesh,pos,camera,tick,u:mesh.material.uniforms,calls,driver,group}
}

test('River depth bias leaves the surveyed water height intact on every quality setting',async()=>{
  for(const quality of ['low','medium','high'] as const){
    const {water,mesh,u,tick,calls}=fixture(quality)
    await water.ready
    const positions=mesh.geometry.getAttribute('position')
    const banks=mesh.geometry.getAttribute('shelter')
    assert.equal(banks.count,positions.count)
    assert.equal(banks.getX(0),0)
    assert.ok(Math.abs(banks.getY(0)-410*450/860)<.001)
    for(let i=0;i<positions.count;i++)assert.ok(Math.abs(positions.getY(i)-.22)<1e-6)
    assert.equal(mesh.material.polygonOffset,true)
    assert.equal(mesh.material.polygonOffsetUnits,-2)
    assert.equal(mesh.material.polygonOffsetFactor,0)
    const before=skyCycle.clock.value
    tick(1/60,true)
    assert.equal(calls.passes,0)
    assert.equal(u.uCloud,skyCycle.uCloud)
    assert.equal(skyCycle.clock.value,before)
    assert.ok(u.waveTime.value>0)
    tick(1/60)
    assert.equal(calls.passes,quality==='low'?0:1)
    water.dispose()
  }
})

test('bank span distinguishes sheltered streams, reflective canals and open water',()=>{
  const reach=(width:number)=>({points:[0,0,1600,0,1600,width,0,width]})
  assert.ok(streamShelter(reach(2))>.94)
  const canal=streamBanks(reach(24))
  assert.equal(canal.shelter,0)
  assert.ok(canal.width>23&&canal.width<24)
  assert.ok(streamBanks(reach(1200)).width>340)
})

test('The mirrored pass clips submerged geometry and restores state on interruption',()=>{
  const {water,camera,u,tick,calls,group,driver}=fixture()
  tick(1/60)
  assert.ok(u.reflectivity.value>0)
  const strength=u.reflectivity.value
  camera.position.y=430
  tick(1/60)
  assert.equal(calls.passes,1)
  assert.ok(u.reflectivity.value<strength)
  camera.position.y=4
  calls.fail=true
  assert.throws(()=>tick(1/60),/interrupted/)
  assert.ok(group.visible&&driver.shadowMap.autoUpdate)
  assert.equal(calls.target,null)
  water.dispose()
})

test('A wake follows real turns at 30, 60 and 120 Hz and clears across land or teleport',()=>{
  for(const hz of [30,60,120]){
    const {water,pos,u,tick}=fixture('low')
    tick(1/hz)
    for(let i=1;i<=hz;i++){
      pos.x=140+14.5*Math.min(.7,i/hz)
      pos.z=295-14.5*Math.max(0,i/hz-.7)
      tick(1/hz)
    }
    assert.equal(u.wake.value,1)
    const points=u.trail.value as T.Vector4[]
    assert.ok(points.at(-1)!.z>.56)
    for(const p of points){
      assert.ok(Math.abs(p.x-(140+14.5*Math.min(.7,1-p.z)))<1e-4)
      assert.ok(Math.abs(p.y-(295-14.5*Math.max(0,1-p.z-.7)))<1e-4)
      assert.ok(p.w>.98)
    }
    pos.x=28
    tick(1/hz)
    assert.equal(u.wake.value,0)
    pos.x=224
    tick(1/hz)
    pos.z=451
    tick(1/hz)
    for(const p of points)assert.deepEqual(p.toArray(),[224,451,0,0])
    pos.y=8
    tick(1/hz)
    assert.equal(u.wake.value,0)
    water.dispose()
  }
})
