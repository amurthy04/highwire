import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import type {GeoTile} from '../../src/geo/types'
import {City} from '../../src/city'
import {Batch} from '../../src/city/geometry'
import {build} from '../../src/city/kernel'
import {Casements,extrusionGLSL} from '../../src/city/casements'
import {joinery,articulated} from '../../src/city/joinery'
import {PanelRuns,costLimit,trim,type TrimJob,type TrimResult} from '../../src/city/profiles'

const origin:TrimJob={kind:'trim',x:2.4,y:1.8,z:3,quality:'high',serial:88}
function run(){
  const batch=new Batch()
  const panels=batch.runs=new PanelRuns()
  batch.seed=171
  batch.tint=0xbbddff
  batch.wall(0,0,4.8,0,0,3.6,3.6,1,1,32)
  batch.wall(0,0,4.8,0,3.6,103.6,103.6,2,30,11)
  return panels.finish()
}

test('the cladding surrounds glass instead of covering it, with real handle clearance',()=>{
  for(let style=0;style<64;style++)if(articulated(style)){
    const sections=joinery(style)
    assert.ok(sections[0].length>0)
    for(const cut of sections.flat()){
      assert.ok(cut.l>=0&&cut.l<cut.r&&cut.r<=1)
      assert.ok(cut.t>=0&&cut.t<cut.b&&cut.b<=1)
      assert.ok(cut.back>=0&&cut.back<cut.front&&cut.front<=.3)
    }
  }
  const [wall,sash]=joinery(11)
  assert.ok(wall.some(c=>c.l===0&&c.r>.2&&c.front>.12))
  assert.ok(!wall.some(c=>c.l<.45&&c.r>.45&&c.t<.36&&c.b>.36))
  assert.ok(sash.some(c=>c.front<.08&&c.l>.26&&c.r<.35))
  const lobby=joinery(32)
  assert.equal(lobby[1].filter(c=>c.back>.07&&c.b-c.t>.22).length,2)
  assert.ok(lobby[0].some(c=>c.front>.23&&c.b===1))
})

test('trim uses the original wall plane and skips gables and blind walls',()=>{
  const batch=new Batch()
  const panels=batch.runs=new PanelRuns()
  batch.wall(10,0,10,10,0,5,8,2,1,11)
  batch.wall(10,0,10,10,0,6,6,2,2,61)
  batch.wall(10,0,10,10,0,6,6,2,2,30)
  batch.wall(10,0,10,10,0,6,6,2,2,49)
  assert.equal(panels.finish().runs.length,0)
  batch.wall(10,0,10,10,0,6,6,2,2,9)
  const wall=panels.finish()
  const result=trim({...origin,x:7},[wall])
  assert.equal(result.serial,88)
  assert.ok(result.groups.length>0)
  for(const g of result.groups){
    assert.equal(g.matrix.length,g.count*16)
    assert.equal(g.attributes.length,g.count*12)
    assert.equal(g.tint.length,g.count*3)
    for(let i=0;i<g.count;i++){
      const m=new T.Matrix4().fromArray(g.matrix,i*16)
      assert.ok(m.determinant()>0)
      assert.ok(m.elements[8]<0)
      assert.ok(m.elements[12]<10&&m.elements[12]>9.7)
      const shade=g.attributes[i*12+11]
      assert.ok(shade>.91&&shade<=1)
      if(g.attributes[i*12]===9)assert.equal((1-shade)*1048576,514)
    }
  }
  assert.equal(trim({...origin,x:34},[wall]).triangles,0)
})

test('coverage follows altitude, conservatively culls hidden bays and caps the moving region',()=>{
  const store=run()
  const office=trim({...origin,y:96},[store])
  assert.ok(office.groups.length>0)
  assert.ok(office.groups.every(g=>g.bounds[1]>10))
  assert.ok(trim(origin,[store]).groups.some(g=>g.bounds[1]===0))
  assert.equal(trim({...origin,y:224},[store]).triangles,0)
  assert.equal(trim({...origin,quality:'low'},[store]).triangles,0)
  const batch=new Batch()
  const panels=batch.runs=new PanelRuns()
  batch.wall(-40,-11,40,-11,-25,31,31,20,14,17)
  const front=panels.finish()
  batch.wall(-3,-26,3,-26,-2,6,6,2,2,11)
  const behind=panels.finish()
  assert.equal(trim(origin,[front]).triangles,trim(origin,[behind]).triangles)
  for(let i=0;i<6;i++)batch.wall(-64,1-i*1.2,64,1-i*1.2,-52,52,52,40,33,7)
  for(const quality of ['high','medium'] as const){
    const result=trim({...origin,quality},[panels.finish()])
    const sum=result.groups.reduce((n,g)=>n+g.count*(g.sector===6?20:12),0)
    assert.equal(result.triangles,sum)
    assert.ok(sum<=costLimit(quality)&&sum>costLimit(quality)*.95)
    assert.ok(result.groups.length<=7)
    assert.ok(result.ranges[0]>result.ranges[1]&&result.ranges[1]>result.ranges[2])
  }
})

test('near instances reuse GPU buffers, bounds and shadow displacement',()=>{
  const scene=new T.Scene(),reference=new T.ShaderMaterial()
  const layer=new Casements(scene,reference)
  const data=trim(origin,[run()])
  layer.apply(data)
  const meshes=scene.children.slice() as T.InstancedMesh[]
  assert.ok(meshes.length>0)
  const lens=new T.Vector3(1.2,2,3)
  const radius=reference.uniforms.uTrimRadius.value
  assert.ok(radius.x>10)
  layer.apply({...data,ranges:[10,5,2]})
  layer.update(.03,lens)
  assert.ok(radius.x>10&&radius.x<data.ranges[0])
  for(const mesh of meshes){
    assert.ok(scene.children.includes(mesh)&&mesh.visible)
    assert.ok(mesh.castShadow&&mesh.receiveShadow&&mesh.frustumCulled)
    const material=mesh.material as T.ShaderMaterial
    assert.equal(material.uniforms.uTrimEye.value.x,lens.x)
    assert.equal(material.uniforms.uTrimRadius.value,radius)
    const shader={uniforms:{},vertexShader:'#include <begin_vertex>'}
    mesh.customDepthMaterial!.onBeforeCompile(shader as any,{} as T.WebGLRenderer)
    assert.ok(shader.vertexShader.includes(extrusionGLSL))
    assert.ok(shader.vertexShader.includes('transformed=trimPosition(transformed)'))
    assert.equal((shader.uniforms as any).uTrimRadius.value,radius)
    const m=new T.Matrix4(),p=new T.Vector3()
    for(let i=0;i<mesh.count;i++){
      mesh.getMatrixAt(i,m)
      p.setFromMatrixPosition(m)
      assert.ok(mesh.boundingBox!.containsPoint(p)&&mesh.boundingSphere!.containsPoint(p))
    }
  }
  layer.reset()
  assert.ok(meshes.every(mesh=>!mesh.visible))
  assert.equal(radius.x,0)
  layer.dispose()
  reference.dispose()
  assert.equal(scene.children.length,0)
})

const tile:GeoTile={tx:200,tz:200,size:512,lod:'detail',trees:[],roads:[],areas:[],buildings:[{
  points:[102410,102410,102440,102410,102440,102433,102410,102433],
  id:9,kind:'office',base:0,height:48,material:'glass'
}]}
const job={tx:tile.tx,tz:tile.tz,id:70,quality:'high' as const,detail:true,buildings:tile.buildings}
const at={...origin,x:102425,z:102435}

test('long frontages have one entrance per face and sampled side lights',()=>{
  const result=build(job)
  assert.equal(result.error,undefined)
  const {panel,span}=result.batches[0]
  let entrance=0
  for(let offset=0;offset<panel.length;offset+=16){
    const style=panel[offset]
    if(style>=32&&style<38){
      entrance++
      assert.equal(span[offset/2],1)
    }
  }
  assert.equal(entrance,4)
})

test('authored tower joinery takes precedence and does not disable its neighbours',()=>{
  const panels=new PanelRuns()
  const shaft={...job.buildings[0],style:2,customTrim:true}
  const result=build({...job,buildings:[shaft]},undefined,undefined,panels)
  assert.ok(result.batches[0].position.length>0)
  assert.equal(panels.finish().runs.length,0)
  const adjacent={...shaft,id:10,customTrim:false}
  build({...job,buildings:[shaft,adjacent]},undefined,undefined,panels)
  assert.ok(panels.finish().runs.length>0)
})

test('a released worker tile cannot contribute a ghost facade',async()=>{
  const messages:Array<{data:any;buffers:ArrayBuffer[]}>=[]
  const scope={postMessage:(data:unknown,options:{transfer:ArrayBuffer[]})=>
    messages.push({data,buffers:options.transfer}),onmessage:undefined as any}
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,'self')
  try{
    Object.defineProperty(globalThis,'self',{value:scope,configurable:true})
    await import('../../src/city/worker')
    scope.onmessage({data:structuredClone(job)})
    scope.onmessage({data:at})
    scope.onmessage({data:{kind:'release',id:job.id}})
    scope.onmessage({data:at})
    assert.equal(messages.length,3)
    const result=messages[1].data as TrimResult
    assert.ok(result.triangles>0)
    assert.equal(messages[1].buffers.length,result.groups.length*3)
    assert.equal(messages[2].data.triangles,0)
  }finally{
    if(descriptor)Object.defineProperty(globalThis,'self',descriptor)
    else Reflect.deleteProperty(globalThis,'self')
  }
})

test('the local fallback settles before revealing trim and clears it on travel',async t=>{
  t.mock.method(T.TextureLoader.prototype,'load',(_:string,done:(map:T.Texture)=>void)=>{
    const map=new T.Texture()
    done(map)
    return map
  })
  const scene=new T.Scene(),city=new City(scene,'high')
  const visible=()=>scene.children.some(o=>o instanceof T.InstancedMesh&&o.visible)
  try{
    city.add(tile)
    city.focus({x:at.x,z:at.z,street:true})
    await city.whenSettled()
    assert.ok(visible())
    assert.equal(city.pending,0)
    const cam=new T.PerspectiveCamera()
    cam.position.set(at.x,264,at.z)
    city.update(.03,cam.position,cam)
    await city.whenSettled()
    assert.ok(!visible())
    city.focus({x:at.x,z:at.z,street:true})
    await city.whenSettled()
    assert.ok(visible())
    city.remove(tile)
    await city.whenSettled()
    assert.equal(city.pending,0)
    assert.ok(!visible())
  }finally{city.dispose()}
  assert.equal(scene.children.length,0)
})
