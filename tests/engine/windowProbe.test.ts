import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DataTexture,FloatType,Mesh,RGBAFormat,ShaderMaterial,Vector3,WebGLRenderer,WebGLRenderTarget} from 'three'
import {WindowProbe} from '../../src/engine/windowProbe'
import {lightCycle,skyCycle} from '../../src/environment'
import {buildingReflectionMaps} from '../../src/city/material'
import {districtUniforms} from '../../src/city/district'
import {radianceUniforms} from '../../src/hero/radiance'

function rig(){
  const atlas=new DataTexture(new Uint8Array([255,255,255,0]),1,1)
  const boxes=new DataTexture(new Float32Array(16),4,1,RGBAFormat,FloatType)
  const prior=buildingReflectionMaps.uBays.value,tree=districtUniforms.uDistrictPlanes.value
  const sun=lightCycle.night.value,gold=skyCycle.dusk.value,rain=lightCycle.storm.value
  lightCycle.night.value=1
  skyCycle.dusk.value=lightCycle.storm.value=0
  buildingReflectionMaps.uBays.value=atlas
  districtUniforms.uDistrictPlanes.value=boxes
  const probe=new WindowProbe()
  const main=new WebGLRenderTarget(80,48)
  let target=main,fail=false
  const passes:WebGLRenderTarget[]=[],blend:number[]=[]
  const renderer={
    getRenderTarget(){return target},
    setRenderTarget(t:WebGLRenderTarget){target=t},
    render(mesh:Mesh){
      if(fail)throw new Error('lost')
      const u=(mesh.material as ShaderMaterial).uniforms
      passes.push(target)
      assert.notEqual(target,main)
      if(u.blendIn){
        blend.push(u.blendIn.value)
        assert.notEqual(target.texture,u.previous.value)
        assert.equal(u.rays.value,probe.rays.texture)
      }else{
        assert.equal(u.uDistrictPlanes.value,boxes)
        assert.equal(target,probe.rays)
      }
    }
  }
  const p=new Vector3(54,103,329)
  const draw=(dt=1/60)=>probe.draw(renderer as unknown as WebGLRenderer,p,dt)
  return {probe,passes,draw,p,blend,main,renderer,
    interrupt(){fail=true},
    dispose(){
      probe.dispose()
      main.dispose()
      atlas.dispose()
      boxes.dispose()
      buildingReflectionMaps.uBays.value=prior
      districtUniforms.uDistrictPlanes.value=tree
      lightCycle.night.value=sun
      skyCycle.dusk.value=gold
      lightCycle.storm.value=rain
    }}
}

test('The two angular filters light the moving suit without reading the active framebuffer',()=>{
  const r=rig()
  try{
    r.draw()
    const first=radianceUniforms.hCityField.value
    assert.ok(first)
    assert.equal(r.renderer.getRenderTarget(),r.main)
    assert.equal(r.passes.length,2)
    assert.equal(r.blend[0],1)
    assert.ok(Math.abs(radianceUniforms.hCityCenter.value.y-r.p.y-1.21)<1e-6)
    for(let i=0;i<8;i++)r.draw()
    assert.equal(r.passes.length,2,'idle scene should reuse its field')
    r.p.x+=1.15
    r.draw()
    assert.equal(r.passes.length,4)
    assert.ok(r.blend[1]>0&&r.blend[1]<1)
    assert.notEqual(first,radianceUniforms.hCityField.value)
    r.p.z+=300
    r.draw()
    assert.equal(r.blend[2],1,'landmark travel discards local lighting history')
    assert.equal(first,radianceUniforms.hCityField.value)
    lightCycle.night.value=0
    r.draw()
    assert.equal(radianceUniforms.hCityWeight.value,0)
    assert.equal(r.passes.length,6)
    skyCycle.dusk.value=.74
    r.draw()
    assert.equal(r.blend.at(-1),1)
  }finally{r.dispose()}
  assert.equal(radianceUniforms.hCityField.value,null)
})

test('Unloaded city and render interruption never leak a half-written probe',()=>{
  const r=rig()
  try{
    const prior=buildingReflectionMaps.uBays.value
    buildingReflectionMaps.uBays.value=null
    r.draw()
    assert.equal(r.passes.length,0)
    buildingReflectionMaps.uBays.value=prior
    r.interrupt()
    assert.throws(()=>r.draw(),/lost/)
    assert.equal(r.renderer.getRenderTarget(),r.main)
    assert.equal(radianceUniforms.hCityWeight.value,0)
  }finally{r.dispose()}
})
