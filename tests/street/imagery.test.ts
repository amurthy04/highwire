import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readdir} from 'node:fs/promises'
import {metroImageTiles, stateImageTiles} from '../../src/street/imageTiles'
import {localTiles, coverTiles} from '../../src/street/coverTiles'
import {MeshLambertMaterial,Scene,Texture,TextureLoader,Vector3} from 'three'
import {Ground} from '../../src/street/ground'
import type {StreetTextures} from '../../src/street/materials'

test('All four ground image catalogs match the shipped tile coordinates', async () => {
  for (const [tier, catalog] of Object.entries({
    metro:metroImageTiles, state:stateImageTiles, local:localTiles, cover:coverTiles,
  })) {
    const names = await readdir(new URL('../../public/street/air/'+tier+'/', import.meta.url))
    const ids = names.filter(name=>name.endsWith('.webp')).map(name=>name.slice(0,-5))
    assert.ok(ids.length>0 && ids.every(id=>/^-?\d+_-?\d+$/.test(id)),tier)
    assert.deepEqual([...catalog].sort(), ids.sort(), tier)
  }
})

test('only illustrated cover receives the foliage grade while campus photographs stream in',t=>{
  const pending=new Map<string,()=>void>()
  t.mock.method(TextureLoader.prototype,'load',(url:string,ready:(t:Texture)=>void)=>{
    const image=new Texture()
    pending.set(url,()=>{image.image={width:1,height:1};ready(image)})
    return image
  })
  const flags:{value:boolean}[]=[]
  const maps={asphalt:new MeshLambertMaterial(),ground:(_:unknown,region:unknown,flag:{value:boolean})=>{
    flags.push(flag)
    return new MeshLambertMaterial()
  }}
  const ground=new Ground(new Scene(),maps as unknown as StreetTextures,'low')
  t.after(()=>{ground.dispose();maps.asphalt.dispose()})
  const focus=new Vector3(-56854,90,44409.4)
  const update=()=>ground.update(.4,focus)
  const add=(tx:number,tz:number)=>{
    ground.add({tx,tz,lod:'distant',size:2048,roads:[],buildings:[],areas:[],trees:[]})
    update()
  }
  const loaded=(key:string)=>{
    pending.get('/street/air/'+key+'.webp')!()
    update()
  }
  add(-28,21)
  loaded('cover/-4_2')
  assert.equal(flags[0].value,true)
  loaded('metro/-28_21')
  assert.equal(flags[0].value,false)
  add(-28,22)
  loaded('local/-28_22')
  assert.equal(flags[1].value,true)
  add(0,0)
  loaded('state/0_0')
  assert.equal(flags[2].value,false)
})
