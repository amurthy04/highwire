import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {loadTile,type GeoTile,type Road} from '../../src/geo'
import {makeCell} from '../../src/street/network'
import {streets} from '../../src/street/surfaces'

function ramp(id:number,z:number):Road{
  return {id,points:[20,z,180,z],kind:'motorway',width:6.44,lanes:2,
    oneWay:true,bridge:false,tunnel:false}
}
function network(...roads:Road[]):GeoTile{
  return {tx:0,tz:0,size:512,lod:'detail',roads,areas:[],buildings:[],trees:[]}
}
function area(a:Float32Array,include:(i:number)=>boolean){
  let sum=0
  for(let i=0;i<a.length;i+=42)if(include(i)){
    const ux=a[i+14]-a[i],uz=a[i+16]-a[i+2]
    const vx=a[i+28]-a[i],vz=a[i+30]-a[i+2]
    sum+=(uz*vx-ux*vz)*.5
  }
  return sum
}

test('three shallow joins draw each lane once, preserving inner dashes and outer shoulders',()=>{
  const roads=[ramp(1,70),ramp(2,74),ramp(3,76)]
  for(const order of [roads,[...roads].reverse()]){
    const a=streets(makeCell(network(...order),1),'low')
    // The three 8 m pavements share an 8 m strip inside the 14 m union.
    assert.ok(Math.abs(area(a,i=>a[i+6]===8)-14*160)<.01)
    assert.ok(Math.abs(area(a,i=>a[i+8]===0)-8*160)<.01)
    for(let i=0;i<a.length;i+=14){
      assert.ok(a[i+12]>4.4&&a[i+13]>4.4)
      assert.ok(a[i+8]===0||a[i+8]===4)
    }
  }
})

test('a surface ramp cuts both sidewalk and upright curb while an elevated span leaves them intact',()=>{
  const road:Road={...ramp(2,0),kind:'secondary',points:[92,20,92,120]}
  for(const bridge of [false,true]){
    const c=makeCell(network({...ramp(1,70),bridge},road),1)
    const a=streets(c,'high'),r=c.routes[1]
    const length=bridge?100:92
    assert.ok(Math.abs(area(a,i=>a[i+6]===9)-length*r.walk*2)<.01)
    if(bridge)continue
    assert.ok(Math.abs(area(a,i=>a[i+6]===8)-160*8-length*r.curb*2)<.01)
    let curb=0
    for(let i=0;i<a.length;i+=14){
      if(a[i+6]===10){
        curb++
        assert.ok(Math.abs(a[i+2]-70)>=4)
      }
      if(a[i+8]===0)assert.ok(a[i+12]<0&&a[i+13]<0)
    }
    assert.ok(curb>0)
  }
})

test('the Murray Hill tunnel approaches have one visible layer of asphalt at each merge',async t=>{
  t.mock.method(globalThis,'fetch',async(url:string)=>new Response(readFileSync('public'+url)))
  const tile=await loadTile(1,0)
  const cell=makeCell(tile)
  for(const quality of ['low','high'] as const){
    const a=streets(cell,quality)
    for(const [x,z] of [[837.11,147.01],[831.53,144.18],[836.73,145.12],
      [833.98,138.453],[834.52,135.21],[853.712,137.57],[848.38,152.69]]){
      const hits=[]
      for(let i=0;i<a.length;i+=42){
        if(a[i+6]<8||a[i+6]>9)continue
        const side=(j:number,k:number)=>(a[j]-x)*(a[k+2]-z)-(a[j+2]-z)*(a[k]-x)
        if(side(i,i+14)<0&&side(i+14,i+28)<0&&side(i+28,i)<0)
          hits.push([a[i+6],a[i+8]])
      }
      assert.deepEqual(hits,[[8,0]],`open pavement at ${x}, ${z}`)
    }
  }
})
