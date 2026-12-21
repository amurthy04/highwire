import test from 'node:test'
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {Texture,TextureLoader} from 'three'
import {buildingReflectionMaps,CityMaterial} from '../../src/city/material'
import {plazaField} from '../../src/city/emitter'
import {probeUniforms} from '../../src/city/irradiance'

test('architecture, vehicle and street materials share the live facade and light textures',async t=>{
  t.mock.method(TextureLoader.prototype,'load',(url:string,done:(map:Texture)=>void)=>{
    assert.ok(existsSync('public'+url),url)
    const texture=new Texture()
    texture.name=url
    done(texture)
    return texture
  })
  for(const quality of ['low','medium','high'] as const){
    const city=new CityMaterial(quality)
    try{
      await city.ready
      const {uBays,uSigns}=buildingReflectionMaps
      const high=quality==='high',low=quality==='low'
      assert.equal(uBays.value?.name,'/city/'+(high?'masonry':low?'facades-low':'facades')+'.webp')
      assert.equal(uSigns.value?.name,'/city/'+(high?'signs':'signs-low')+'.webp')
      for(const mesh of [city.detail,city.distant]){
        const maps=mesh.uniforms
        assert.equal(maps.uBays.value,uBays.value)
        assert.equal(maps.uSigns.value,uSigns.value)
        assert.equal(maps.uRelief.value?.name,low?undefined:high?'/city/stone.webp':'/city/relief.webp')
        assert.equal(maps.uBoardCenter,plazaField.uBoardCenter)
        assert.equal(maps.uBoardLumen,plazaField.uBoardLumen)
        assert.equal(maps.uTransport,probeUniforms.uTransport)
        assert.equal(maps.uScatter,probeUniforms.uScatter)
        assert.equal(maps.uGIWeight,city.probes.uniforms.uGIWeight)
      }
    }finally{city.dispose()}
    assert.equal(buildingReflectionMaps.uBays.value,null)
    assert.equal(buildingReflectionMaps.uSigns.value,null)
  }
})
