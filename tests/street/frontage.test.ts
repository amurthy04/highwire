import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import * as T from 'three'
import {loadTile} from '../../src/geo'
import type {GeoTile,Road} from '../../src/geo/types'
import {terrain,elevateTile,loadTerrain} from '../../src/terrain'
import {apronMesh,dressFrontage,roadFrontage} from '../../src/street/frontage'
import {FrontageLayer} from '../../src/street/frontageLayer'
import {StreetBuilder} from '../../src/street/build'
import {makeCell} from '../../src/street/network'
import {crossingCenters,crossingDrop,RAMP_DROP} from '../../src/street/crossings'
import {pavement,WARNING} from '../../src/street/footway'
import {walkerHeight} from '../../src/street/paths'
import {streets} from '../../src/street/surfaces'
import {BENCH,PLANTER,type Site} from '../../src/street/sites'

function road(id:number,points:number[],rail=false):Road {
  return {id,points,kind:rail?'rail':'residential',width:rail?3.7:6,lanes:2,bridge:false,tunnel:false,oneWay:false}
}
function block():GeoTile {
  return {tx:0,tz:0,size:512,lod:'detail',areas:[],trees:[],
    buildings:[{id:67,base:0,height:28,kind:'commercial',points:[108,100,162,100,162,148,108,148]}],
    roads:[road(1,[86,75,86,160])]}
}
function bake(tile:GeoTile,urban=1){
  roadFrontage(makeCell(tile,urban))
  return apronMesh([tile],0,0,256)
}

// Point-in-triangle coverage checks at ground level, not just bounding boxes.
function* trianglesAt(mesh:Float32Array,x:number,z:number,rail=false) {
  outer: for(let k=0;k<mesh.length;k+=42){
    if((mesh[k+7]<0)!==rail)continue
    for(let j=0;j<3;j++){
      const a=k+j*14,b=k+(j+1)%3*14
      if((mesh[b]-mesh[a])*(z-mesh[a+2])-(mesh[b+2]-mesh[a+2])*(x-mesh[a])>1e-7)continue outer
    }
    yield k
  }
}

function covers(mesh:Float32Array,x:number,z:number,rail=false) {
  return !trianglesAt(mesh,x,z,rail).next().done
}

function soleSurface(mesh:Float32Array,x:number,z:number) {
  const indices=[...trianglesAt(mesh,x,z)]
  assert.equal(indices.length,1,'paving layers at '+x+', '+z)
  return indices[0]
}

test('Commercial paving reaches the sidewalk, respects parks, water and holes, and stops at a mapped trail',()=>{
  const t=block()
  t.areas=[
    {kind:'park',points:[95,106,106,106,106,118,95,118,99,110,99,114,103,114,103,110],holes:[4]},
    {kind:'water',points:[96,128,108,128,108,132,96,132]},
  ]
  t.roads.push({...road(2,[86,139,115,139]),kind:'trail',width:2.4})
  const mesh=bake(t)
  assert.ok(mesh.length>0&&mesh.length%42===0&&mesh.every(Number.isFinite))
  for(const x of [93.22,95,100,104,107.975])assert.ok(covers(mesh,x,121.14))
  assert.ok(!covers(mesh,92,121.14)&&!covers(mesh,86,121.14))
  assert.ok(!covers(mesh,97,108)&&!covers(mesh,100,130)&&!covers(mesh,105,139))
  assert.ok(covers(mesh,101,111))
  for(const i of ['bridge','tunnel'] as const){
    const separate=block()
    separate.roads[0][i]=true
    assert.equal(bake(separate).length,0)
  }
  const lifted=block()
  lifted.buildings[0].base=3
  assert.equal(bake(lifted).length,0)
  assert.equal(bake(block(),.25).length,0)
  const campus=block()
  campus.buildings[0].kind='institutional'
  assert.equal(bake(campus).length,0)
})

test('A grade crossing carries the rail over the road, sidewalk and forecourt, leaving the open bed alone',()=>{
  const t=block()
  t.roads.push(road(2,[61,123,110,123],true))
  const mesh=bake(t)
  for(const x of [86,90.1,91.875,93.18,97.6,107]){
    assert.ok(covers(mesh,x,123.3,true),'missing running rail at x='+x)
    assert.ok(!covers(mesh,x,123.3))
  }
  assert.ok(!covers(mesh,72,123.3,true))
  assert.ok(covers(mesh,105.4,125.1))
  const cell=makeCell(t,1),sites:Site[]=[]
  dressFrontage(cell,[cell],[],sites)
  assert.ok(sites.every(s=>Math.abs(s.z-123)>2.7))
})

test('Coplanar storefronts keep their own thresholds even when three paving extensions overlap',()=>{
  const t=block()
  const shops=[100,108,116].map((z,i)=>({...t.buildings[0],id:67+i,
    points:[100,z,162,z,162,z+8,100,z+8]}))
  const alone=shops.map(b=>bake({...t,buildings:[b]}))
  for(const buildings of [shops,[...shops].reverse()]){
    const mesh=bake({...t,buildings})
    for(const x of [99.4,95.312])for(const z of [106.2,109.3,114.4,117.4]){
      const expected=alone[Math.floor((z-100)/8)]
      // Match the facade's material seed when drawn on its own.
      assert.equal(mesh[soleSurface(mesh,x,z)+7],expected[soleSurface(expected,x,z)+7])
    }
  }
})

test('A ramp crossing extra survey nodes keeps one plate per side, continuous lips and matching foot height',()=>{
  const t=block()
  t.buildings=[]
  t.roads=[road(1,[100,178,200,178,206.83,178,215,178,293,178]),road(2,[200,90,200,178,200,260])]
  const c=makeCell(t,1),r=c.routes[0]
  const [a,b,d]=r.nodes.slice(1)
  const first=crossingCenters(a,b,r.curb,r.walk,r.nodes,1)
  const second=crossingCenters(b,d,r.curb,r.walk,r.nodes,2)
  assert.equal(first.length,1)
  assert.equal(second.length,1)
  const z=178+r.curb
  assert.ok(Math.abs(crossingDrop(a,b,r.curb,first[0],206.83,z)-RAMP_DROP)<1e-6)
  assert.ok(Math.abs(crossingDrop(b,d,r.curb,second[0],206.83,z)-RAMP_DROP)<1e-6)
  assert.ok(Math.abs(walkerHeight(r,b.s,206.83,z,2)-terrain(206.83,z)-.047)<1e-5)
  assert.equal(pavement(c,[]).filter(s=>s.kind===WARNING).length,8)
  const mesh=streets(c,'high')
  let lips=0
  for(let i=0;i<mesh.length;i+=14){
    if(mesh[i+6]===9&&Math.abs(mesh[i]-206.83)<.001&&Math.abs(mesh[i+2]-z)<.001){
      assert.ok(Math.abs(mesh[i+1]-.044)<.00001)
      lips++
    }
  }
  assert.ok(lips>=2)
  // A bend 80 metres away should not erase this crossing, a tight local miter should.
  const start={...a,ox:0},end={...b,ox:.22,s:a.s+80}
  assert.equal(crossingCenters(start,end,r.curb,r.walk).length,1)
  assert.equal(crossingCenters({...start,ox:.22},end,r.curb,r.walk).length,0)
})

test('A late road tile adds and retracts the facing furniture and steering exclusions without leaking geometry',()=>{
  const parcel=block(),roadTile=block()
  parcel.buildings[0].points=parcel.buildings[0].points.map((v,i)=>v-(i%2?0:100))
  parcel.roads=[]
  roadTile.tx=-1
  roadTile.buildings=[]
  roadTile.roads=[road(1,[-14,75,-14,160])]
  const owner=makeCell(parcel,1),other=makeCell(roadTile,1)
  const scene=new T.Scene(),material=new T.MeshLambertMaterial()
  const layer=new FrontageLayer(scene,material,'high'),builder=new StreetBuilder('high')
  const pos=new T.Vector3(1,1.6,124)
  const update=()=>{for(let i=0;i<6;i++)layer.update(pos)}
  let props:Site[]=[]
  layer.change(parcel,true)
  builder.submit(parcel,owner,(_s,_trees,objects)=>{props=objects})
  update()
  const count=props.length
  assert.equal(scene.children.length,0)
  for(let pass=0;pass<2;pass++){
    layer.change(roadTile,true)
    builder.submit(roadTile,other,()=>{})
    update()
    assert.ok(scene.children.length>0)
    assert.ok(props.length>count)
    const p=props[count]
    assert.ok(owner.barriers.objectNear(p.x,p.z,.35))
    let removed=0
    const meshes:number=scene.children.length
    for(const child of scene.children as T.Mesh[])
      child.geometry.addEventListener('dispose',()=>removed++)
    layer.change(roadTile,false)
    builder.release(roadTile)
    update()
    assert.equal(props.length,count)
    assert.ok(!owner.barriers.objectNear(p.x,p.z,.35))
    assert.equal(scene.children.length,0)
    assert.equal(removed,meshes)
  }
  layer.dispose()
  builder.dispose()
  material.dispose()
})

test('The Jersey City seam has a continuous graded approach on real terrain and clear planted seating',async()=>{
  const previous=globalThis.fetch
  globalThis.fetch=async url=>new Response(await readFile('public'+String(url)))
  let tiles:GeoTile[]
  const x=-4096.80257,z=3455.03378
  try {
    await loadTerrain(x,z)
    tiles=await Promise.all([-9,-8].map(async tx=>elevateTile(await loadTile(tx,6))))
  }finally{globalThis.fetch=previous}
  const cells=tiles.map(t=>makeCell(t))
  for(const c of cells)roadFrontage(c)
  const mesh=apronMesh(tiles,-4224,3328,256)
  assert.ok(mesh.length>0&&mesh.every(Number.isFinite))
  for(let i=0;i<mesh.length;i+=14){
    assert.ok(Math.abs(Math.hypot(mesh[i+3],mesh[i+4],mesh[i+5])-1)<1e-5&&mesh[i+4]>0)
    const y=mesh[i+1]-terrain(mesh[i],mesh[i+2])
    if(mesh[i+7]<0)assert.ok(y>.041&&y<.126)
    else assert.ok(Math.abs(y-(.115-.00069*mesh[i+10]))<.0015)
  }
  for(const n of [3.5,4.6,5.5,6.2])assert.ok(covers(mesh,x+n,z-12))
  assert.ok(covers(mesh,x+2,z+2.5,true))
  const props:Site[]=[]
  dressFrontage(cells[1],cells,[],props)
  const plaza=props.filter(s=>Math.hypot(s.x-x,s.z-z)<20)
  assert.ok(plaza.some(s=>s.kind===PLANTER))
  assert.ok(plaza.some(s=>s.kind===BENCH))
  for(const s of plaza){
    assert.ok(covers(mesh,s.x,s.z))
    assert.ok(!cells.some(c=>c.barriers.blocked(s.x,s.z)))
  }
})

test('Murray Hill shop mats and neighboring slabs have one visible surface each',async()=>{
  const previous=globalThis.fetch
  globalThis.fetch=async url=>new Response(await readFile('public'+String(url)))
  let tiles:GeoTile[]
  try {
    await loadTerrain(474,-240)
    tiles=await Promise.all([0,1].map(async tx=>elevateTile(await loadTile(tx,-1))))
  }finally{globalThis.fetch=previous}
  for(const tile of tiles)roadFrontage(makeCell(tile))
  const mesh=apronMesh(tiles,384,-256,128)
  // The two shop fronts are nearly collinear. Previously the visible mat
  // and the next shop's paving differed by only two micrometres in height.
  for(const [x,z,width] of [[474.3373,-240.0961,7.717],[476.7878,-240.7354,7.717],
      [473.3105,-240.7866,15.099],[472.7982,-240.8427,15.099]]){
    assert.ok(Math.abs(mesh[soleSurface(mesh,x,z)+9]-width)<.001)
  }
})
