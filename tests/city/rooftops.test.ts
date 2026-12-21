import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {RoofSurvey,type DecodeRoof} from '../../src/city/rooftops/survey'
import photoIds from '../../src/city/rooftops/photos.json'
import {panelAverages} from '../../src/city/rooftops/averages'
import averages from '../../src/city/rooftops/averages.json'
import {Batch,emitBuilding} from '../../src/city/geometry'
import {DECK} from '../../src/city/rooftops/coating'
import type {Building} from '../../src/geo'

const start={x:540.767,z:-364.368}
const travel={x:-56856,z:44408}
const delivered=(id:string)=>readFileSync('public/city/orthos/'+id)

test('every active photo page matches its complete WebP and signed source catalog',()=>{
  const manifest=JSON.parse(delivered('manifest.json').toString())
  assert.ok(photoIds.length>=16)
  assert.equal(new Set(photoIds).size,photoIds.length)
  assert.equal(manifest.coreMetres,256)
  assert.ok(manifest.source.endsWith('/NYC_Orthos_2024/MapServer'))
  assert.match(delivered('CREDITS.txt').toString(),/creativecommons.org\/licenses\/by\/4.0/)
  let bytes=0
  for(const id of photoIds){
    const webp=delivered(id+'.webp')
    bytes+=webp.length
    assert.equal(webp.readUInt32LE(4)+8,webp.length,id)
    assert.equal(webp.toString('ascii',8,12),'WEBP')
    assert.equal(createHash('sha256').update(webp).digest('hex'),manifest.sha256[id],id)
  }
  assert.ok(bytes<172*1048576)
})

test('packed cladding and glazing uniforms retain all atlas colour and coverage values',()=>{
  const lookup=panelAverages.value
  assert.equal(lookup.byteLength,1024)
  assert.equal(averages.length,512)
  for(let j=0;j<128;j++)for(let channel=0;channel<4;channel++){
    const word=lookup[(j%64)*4+(j>=64?2:0)+(channel>>1)]
    const restored=((word>>>((channel&1)*16))&65535)/65535
    const srgb=averages[j*4+channel]/255
    const expected=channel===3?srgb:srgb<=.04045?srgb/12.92:((srgb+.055)/1.055)**2.4
    assert.ok(Math.abs(expected-restored)<=.51/65535)
  }
})

test('north-up layers reuse neighbours, obey quality budgets and leave no stale page on travel',async t=>{
  const calls:string[]=[]
  const decode:DecodeRoof=async(url,width)=>{
    calls.push(url)
    const data=new Uint8ClampedArray(4*width*width)
    const [x,z]=url.split('/').at(-1)!.split('.')[0].split('_').map(Number)
    data[0]=1+(x&3)+4*(z&3)
    return data
  }
  const low=new RoofSurvey('low',decode),city=new RoofSurvey('medium',decode)
  t.after(()=>{city.dispose();low.dispose()})
  await low.focus(start,true)
  assert.equal(calls.length,0)
  await city.focus(start,true)
  const pages=city.uniforms.uRoofPages.value
  assert.equal(calls.length,16)
  assert.equal(pages.image.depth,16)
  assert.equal((pages.image.data as Uint8Array).byteLength,16*1048576)
  const index=city.uniforms.uRoofIndex.value
  for(let i=0;i<16;i++){
    assert.equal(index[4*i],i%4)
    assert.equal(index[4*i+1],i<4?0:(i>>2)-4)
    assert.equal(index[4*i+2],1)
    assert.equal((pages.image.data as Uint8Array)[i*1048576],i+1)
  }
  const center=4*(1+4*2)
  assert.equal(index[center+3],16777215)
  await city.focus(start)
  assert.equal(calls.length,16)
  await city.focus({x:800,z:start.z})
  assert.ok(calls.slice().length<=20)
  assert.equal(city.uniforms.uRoofPages.value,pages)
  let released=0
  pages.addEventListener('dispose',()=>released++)
  await city.focus(travel,true)
  assert.equal(released,1)
  assert.equal(city.uniforms.uRoofPages.value.image.width,1)
  assert.ok(index.every(v=>v===0))
})

test('failed, late, aborted or partial decodes cannot replace the destination texture',async t=>{
  let finish!:()=>void
  const timer=new Promise<void>(resolve=>finish=resolve)
  const signals:AbortSignal[]=[]
  const survey=new RoofSurvey('medium',async(url,n,signal)=>{
    signals.push(signal)
    await timer
    return new Uint8ClampedArray(n*n*4)
  })
  t.after(()=>survey.dispose())
  const first=survey.focus(start,true)
  await survey.focus(travel,true)
  finish()
  await first
  assert.ok(signals.length&&signals.every(s=>s.aborted))
  assert.equal(survey.uniforms.uRoofPages.value.image.width,1)
  const bad=new RoofSurvey('medium',async url=>{
    if(url.endsWith('0_0.webp'))throw Error('Missing file')
    return new Uint8ClampedArray(4)
  })
  t.after(()=>bad.dispose())
  await bad.focus(start,true)
  assert.ok(bad.uniforms.uRoofIndex.value.every(v=>!v))
  assert.equal(bad.uniforms.uRoofPages.value.image.width,1)
})

test('aerial colours only tag projected horizontal decks, leaving glazing, props, gables and authored sites alone',()=>{
  const b:Building={id:47,points:[0,0,13,0,13,18,0,18],kind:'office',year:1960,height:107,base:0,roof:'flat'}
  const count=(p:Building,detail=true)=>{
    const batch=new Batch()
    emitBuilding(batch,p,detail)
    batch.top(5,5,108,1,0,2,1,41)
    const g=batch.build(),span=g.getAttribute('span')
    let n=0
    for(let i=0;i<span.count;i++)if(span.getX(i)===DECK){
      assert.equal(g.getAttribute('normal').getY(i),1)
      assert.equal(g.getAttribute('position').getY(i),107)
      n++
    }
    g.dispose()
    return n
  }
  assert.equal(count(b),4)
  assert.equal(count(b,false),0)
  assert.equal(count({...b,year:2025}),0)
  assert.equal(count({...b,roof:'hipped'}),0)
  assert.equal(count({...b,roofY:[107,103,103,107]}),0)
  assert.equal(count(Object.assign({},b,{style:17})),0)
})
