import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import type {Quality} from '../../src/environment'
import type {GeoTile} from '../../src/geo/types'
import {ARBOR_COUNT,arborGeometry} from '../../src/street/arbor'
import {Foliage} from '../../src/street/foliage'
import {makeCell} from '../../src/street/network'
import {planting,type Tree} from '../../src/street/planting'
import type {Paving} from '../../src/street/paving'
import type {ContactShadows} from '../../src/street/shadows'
import {decodeTrees,encodeTrees} from '../../src/street/transfer'

test('Tree tiers preserve a rooted, branching volume and disjoint wood and leaf triangles',()=>{
  for(let shape=0;shape<ARBOR_COUNT;shape++){
    const sizes:T.Vector3[]=[]
    for(const mid of [false,true]){
      const g=arborGeometry(shape,mid)
      const indices=g.index!.array
      assert.ok(indices.length/3<=(mid?400:2500))
      for(const data of Object.values(g.attributes))assert.ok(data.array.every(Number.isFinite))
      const {position,normal,uv,sprout}=g.attributes
      let tips=0,branches=0
      for(let i=0;i<position.count;i++){
        assert.ok(Math.abs(Math.hypot(normal.getX(i),normal.getY(i),normal.getZ(i))-1)<.0001)
        const y=position.getY(i)
        if(sprout.getW(i)>0){
          assert.ok(uv.getX(i)>=0&&uv.getX(i)<=1&&uv.getY(i)>=0&&uv.getY(i)<=1)
          assert.ok(y>0,'hanging leaves reach below grade')
          if(sprout.getX(i)===1)tips++
        }else if(Math.hypot(position.getX(i),position.getZ(i))>.85&&y>1)branches++
      }
      assert.ok(tips>=100&&branches>=24)
      for(let i=0;i<indices.length;i+=3){
        const a=sprout.getW(indices[i])
        assert.equal(sprout.getW(indices[i+1]),a)
        assert.equal(sprout.getW(indices[i+2]),a)
      }
      g.computeBoundingBox()
      const bounds=g.boundingBox!
      assert.ok(bounds.min.y<-.1&&bounds.max.y>9&&bounds.max.y<11.5)
      const size=bounds.getSize(new T.Vector3())
      assert.ok(size.x>4.4&&size.z>4.4)
      sizes.push(size)
      g.dispose()
    }
    assert.ok(sizes[0].distanceTo(sizes[1])<2.1)
  }
})

test('Leaf clusters vary in exposure and warmth while the wood stays neutral',()=>{
  for(let shape=0;shape<ARBOR_COUNT;shape++)for(const mid of [false,true]){
    const g=arborGeometry(shape,mid)
    const {sprout,position,color}=g.attributes
    let min=Infinity,max=-Infinity,low=0,high=0,lower=0,upper=0
    for(let i=0;i<sprout.count;i++){
      if(sprout.getW(i)<0){
        assert.equal(color.getX(i),color.getY(i))
        assert.equal(color.getZ(i),color.getY(i))
        continue
      }
      const open=sprout.getZ(i),warmth=color.getX(i)/color.getY(i)
      assert.ok(open>=0&&open<=1)
      min=Math.min(min,warmth);max=Math.max(max,warmth)
      if(position.getY(i)<5){low+=open;lower++}
      if(position.getY(i)>8){high+=open;upper++}
    }
    assert.ok(max-min>.20)
    assert.ok(high/upper>low/lower)
    g.dispose()
  }
})

const tileAt=(x:number,z:number):GeoTile=>({
  tx:Math.floor(x/512),tz:Math.floor(z/512),size:512,lod:'detail',
  buildings:[],roads:[],trees:[],areas:[],
})

test('Mixed woods use regional estimates without reclassifying mapped or park trees',()=>{
  function sample(x:number,z:number,park=false) {
    const tile=tileAt(x,z),mx=tile.tx*512,mz=tile.tz*512
    tile.trees=[mx+25,mz+57]
    tile.areas=[{kind:park?'park':'woods',points:[mx,mz,mx+254,mz,mx+254,mz+254,mx,mz+254]}]
    const trees=decodeTrees(encodeTrees(planting(makeCell(tile))))
    assert.ok(trees.length>65)
    assert.equal(trees[0].x,mx+25)
    assert.equal(trees[0].z,mz+57)
    assert.notEqual(trees[0].profile,4)
    assert.ok(trees.every(t=>Number.isInteger(t.profile)&&t.profile>=0&&t.profile<ARBOR_COUNT))
    return trees.filter(t=>t.profile===4).length/trees.length
  }
  const lowland=sample(-57000,45000)
  const north=sample(-44000,-385000)
  const pinelands=sample(-53000,119000)
  const island=sample(99000,-15500)
  assert.ok(lowland<.09&&north>lowland&&north<.27)
  assert.ok(pinelands>.55&&pinelands<.82&&island>.55&&island<.82)
  assert.equal(sample(-53000,119000,true),0)
  assert.equal(sample(-53000,119000),pinelands)
})

function fixture(quality:Quality,trees:Tree[],paving?:Pick<Paving,'height'>) {
  const scene=new T.Scene()
  const camera=new T.PerspectiveCamera(60,1.6,.1,1600)
  const cell=makeCell(tileAt(0,0))
  const old=T.TextureLoader.prototype.load
  const requests:string[]=[]
  T.TextureLoader.prototype.load=function(url,onLoad){
    const tex=new T.Texture()
    requests.push(url)
    queueMicrotask(()=>onLoad?.(tex))
    return tex
  }
  let grove:Foliage
  try {grove=new Foliage(scene,quality,{value:0},paving)}
  finally{T.TextureLoader.prototype.load=old}
  grove.add(cell,trees)
  const levels=new Map<number,number>()
  const render=(distance:number,dt=.4)=>{
    camera.position.set(0,5,distance)
    camera.lookAt(0,5,0)
    camera.updateMatrixWorld()
    levels.clear()
    grove.update(dt,camera,{add(x:number,y:number){levels.set(x,y)}} as unknown as ContactShadows)
    return (scene.children as T.InstancedMesh[]).filter(m=>m.visible)
  }
  return {grove,cell,render,scene,requests,levels}
}
const stem=(x=0,z=0,profile=0):Tree=>({x,z,y:0,size:1,profile,turn:.8,hue:.46,value:1,distance:0})

test('Tree contact follows grass and raised paving without querying grade every frame',()=>{
  let samples=0
  const paving={height(x:number,z:number,h:number){
    samples++
    return h+(x<0?.003:.12)
  }}
  const trees=[{...stem(-2),y:.02},{...stem(2),y:.02}]
  const {grove,render,levels}=fixture('high',trees,paving)
  render(16)
  assert.ok(Math.abs(levels.get(-2)!-.003)<.0001)
  assert.ok(Math.abs(levels.get(2)!-.12)<.0001)
  render(16,1/60)
  assert.equal(samples,2)
  assert.equal(levels.size,2)
  render(205)
  assert.equal(levels.size,2)
  render(260)
  assert.equal(levels.size,0)
  grove.dispose()
})

test('Autumn color changes gradually and stays with the same tree through every tier',()=>{
  const tree=stem(),{grove,render}=fixture('high',[tree])
  const paint=(z:number)=>{
    const out=new T.Color()
    render(z)[0].getColorAt(0,out)
    return out
  }
  let last=paint(20)
  for(let i=0;i<=100;i++){
    tree.hue=i/100
    const color=paint(20)
    if(i)assert.ok(Math.abs(last.r-color.r)+Math.abs(last.g-color.g)+Math.abs(last.b-color.b)<.13)
    if(i%10===0){
      assert.deepEqual(paint(105),color)
      assert.deepEqual(paint(205),color)
    }
    last=color
  }
  assert.ok(last.r>last.g*3)
  grove.dispose()
})

test('Stable tier changes, a shared wind shadow, bounded texture loading and disposal',async()=>{
  const {grove,cell,render,scene,requests}=fixture('high',[stem()])
  await grove.ready
  assert.equal(requests.length,3)
  assert.equal(new Set(requests).size,requests.length)
  const [near]=render(20)
  const [mid]=render(90)
  assert.ok(near.castShadow&&near.customDepthMaterial instanceof T.MeshDepthMaterial)
  assert.equal(near.customDepthMaterial.map,(near.material as T.MeshLambertMaterial).map)
  const shaders=[T.ShaderLib.lambert,T.ShaderLib.depth].map((base,i)=>{
    const program={vertexShader:base.vertexShader,fragmentShader:base.fragmentShader,uniforms:{}}
    const material=i?near.customDepthMaterial!:near.material as T.MeshLambertMaterial
    material.onBeforeCompile(program as Parameters<T.Material['onBeforeCompile']>[0],{} as T.WebGLRenderer)
    return program.uniforms as Record<string,T.IUniform>
  })
  assert.ok(shaders[0].tWind&&shaders[0].treeStorm)
  assert.equal(shaders[0].tWind,shaders[1].tWind)
  assert.equal(shaders[0].treeStorm,shaders[1].treeStorm)
  assert.ok(!mid.castShadow&&mid.receiveShadow)
  assert.equal(render(69)[0],mid)
  assert.equal(render(60)[0],near)
  assert.equal(render(69)[0],near)
  assert.equal(render(80)[0],mid)
  const [far]=render(205)
  assert.equal(far.geometry.index!.count,6)
  assert.equal(render(193)[0],far)
  assert.equal(render(183)[0],mid)
  grove.remove(cell)
  assert.equal(render(30).length,0)
  grove.dispose()
  assert.equal(scene.children.length,0)
})

test('A full distant ring retains the closest trees even when far stems arrive first',()=>{
  const trees=Array.from({length:3100},(_,i)=>stem(0,-90-i*.093)).reverse()
  const {grove,render}=fixture('low',trees)
  const [far]=render(5)
  assert.equal(far.count,1900)
  const matrix=new T.Matrix4()
  const visible=new Set<number>()
  for(let i=0;i<far.count;i++){
    far.getMatrixAt(i,matrix)
    visible.add(matrix.elements[14])
  }
  for(const tree of trees.slice(-far.count))assert.ok(visible.has(Math.fround(tree.z)))
  grove.dispose()
})

test('Dense woodland stays instanced within the triangle budget on every quality tier',()=>{
  const woodland=Array.from({length:12500},(_,i)=>stem(i%125-62,-Math.floor(i/125)*2,i%ARBOR_COUNT))
  for(const [quality,ceiling] of [['high',167000],['medium',80000],['low',21000]] as const){
    const {grove,render}=fixture(quality,woodland)
    const draws=render(12)
    assert.ok(draws.length<=2*ARBOR_COUNT+1)
    assert.ok(draws.some(m=>m.geometry.index!.count===6))
    assert.ok(draws.some(m=>m.geometry.index!.count>1000))
    if(quality==='low')assert.ok(draws.every(m=>!m.castShadow))
    let triangles=0
    for(const m of draws){
      assert.ok(m.count>0&&m.count<=m.instanceMatrix.count)
      triangles+=m.geometry.index!.count/3*m.count
    }
    assert.ok(triangles<=ceiling,quality+' rendered '+triangles+' triangles')
    grove.dispose()
  }
})
