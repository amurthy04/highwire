import assert from 'node:assert/strict'
import {test} from 'node:test'
import {DataUtils,HalfFloatType,LinearFilter,MeshStandardMaterial,ShaderLib,type WebGLProgramParametersWithUniforms,type WebGLRenderer} from 'three'
import {RectAreaLightTexturesLib} from 'three/addons/lights/RectAreaLightTexturesLib.js'
import {areaTable} from '../../src/hero/area'
import {districtUniforms} from '../../src/city/district'
import {buildingReflectionMaps} from '../../src/city/material'
import {plazaField} from '../../src/city/emitter'
import {textile} from '../../src/hero/fabric'
import {ContactShade} from '../../src/hero/occlusion'
import {SkinPalette} from '../../src/hero/skinning'
import {suit} from './fixture'

test('The packed area light lookups share one half-float sampler and retain both edge rows',()=>{
  const lookup=areaTable()
  assert.equal(areaTable(),lookup)
  assert.equal(lookup.type,HalfFloatType)
  assert.equal(lookup.minFilter,LinearFilter)
  assert.equal(lookup.magFilter,LinearFilter)
  assert.equal(lookup.generateMipmaps,false)
  const {width,height,data}=lookup.image
  assert.equal(width,64)
  assert.equal(height,128)
  assert.ok(data instanceof Uint16Array)
  const len=64*64*4
  for(const [i,source] of [RectAreaLightTexturesLib.LTC_HALF_1,RectAreaLightTexturesLib.LTC_HALF_2].entries()){
    assert.deepEqual(data.subarray(i*len,(i+1)*len),source.image.data)
  }
  for(const sample of data)assert.ok(Number.isFinite(DataUtils.fromHalfFloat(sample)))
})

test('Mask, lenses and garment follow the same live buildings and moving signs',()=>{
  const {skeleton}=suit()
  const layer=new ContactShade(skeleton),skin=new SkinPalette(skeleton)
  const material=new MeshStandardMaterial()
  const weave=textile(material,skin,layer)
  const shader={...ShaderLib.standard,uniforms:{}} as WebGLProgramParametersWithUniforms
  material.onBeforeCompile(shader,{} as WebGLRenderer)
  assert.equal(shader.uniforms.hArea.value,areaTable())
  for(const source of [districtUniforms,buildingReflectionMaps,plazaField]){
    for(const [name,live] of Object.entries(source)){
      assert.equal(shader.uniforms[name],live,name)
    }
  }
  assert.ok(shader.fragmentShader.includes('cover=localReflection('))
  assert.ok(shader.fragmentShader.includes('LTC_Evaluate('))
  assert.ok(shader.fragmentShader.indexOf('vec3 nSuit=')<shader.fragmentShader.indexOf('vec3 surfaceWS=nSuit'))
  assert.ok(shader.fragmentShader.indexOf('outgoingLight =')<shader.fragmentShader.indexOf('cover=localReflection('))
  weave.dispose()
  material.dispose()
  skin.depth.dispose()
})
