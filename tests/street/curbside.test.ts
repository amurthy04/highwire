import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import * as T from 'three'
import {loadTile} from '../../src/geo'
import type {GeoTile, Road} from '../../src/geo/types'
import {makeCell} from '../../src/street/network'
import {crossingCenters, crossingDrop, RAMP_DROP} from '../../src/street/crossings'
import {streets} from '../../src/street/surfaces'
import {Fixtures} from '../../src/street/fixtures'
import {hardware} from '../../src/street/hardware'
import {BICYCLE,PLANTER,METER,COLLECTION,RACK,PARKING,sites,siteRadius} from '../../src/street/sites'
import {pavement, AIR, TREE, WARNING} from '../../src/street/footway'
import {planting} from '../../src/street/planting'
import {pack,unpack,encodeSites,decodeSites} from '../../src/street/transfer'

const road=(id:number,points:number[]): Road=>({id,points,kind:'secondary',width:8.4,lanes:3,
    bridge:false,tunnel:false,oneWay:true})
function intersection():GeoTile {
  return {tx:0,tz:0,size:512,lod:'detail',areas:[],buildings:[],trees:[],roads:[
    road(1,[36,180,180,180,350,180]),road(2,[180,36,180,180,180,390])
  ]}
}

test('Curb cuts align with both sides of the crosswalk and its detectable warning panels',()=>{
  const cell=makeCell(intersection(),1)
  const r=cell.routes[0],a=r.nodes[0],b=r.nodes[1]
  const centers=crossingCenters(a,b,r.curb,r.walk)
  assert.equal(centers.length,1)
  const x=a.x+centers[0],z=a.z+r.curb
  assert.ok(Math.abs(crossingDrop(a,b,r.curb,centers[0],x,z)-RAMP_DROP)<1e-6)
  assert.equal(crossingDrop(a,b,r.curb,centers[0],x,z+1.5),0)
  const plates=pavement(cell,[]).filter(p=>p.kind===WARNING)
  assert.equal(plates.length,8)
  assert.ok(plates.some(p=>Math.abs(x-p.x)<1e-4&&Math.abs(z+.404-p.z)<1e-4))
  const geo=streets(cell,'high')
  let atLip=0,flat=0
  for(let i=0;i<geo.length;i+=14){
    assert.ok(Number.isFinite(geo[i+1]))
    if(geo[i+6]!==9)continue
    if(Math.abs(geo[i+1]-.044)<1e-5)atLip++
    if(Math.abs(geo[i+1]-.12)<1e-5)flat++
    assert.ok(geo[i+1]>.0439&&geo[i+1]<.1201)
  }
  assert.ok(atLip>=8&&flat>atLip)
  const low=streets(cell,'low')
  assert.ok(low.length<geo.length)
  for(let i=0;i<low.length;i+=14)if(low[i+6]===9)assert.ok(Math.abs(low[i+1]-.12)<1e-5)
  assert.deepEqual(geo,streets(makeCell(unpack(pack(cell.tile,cell,'high')),cell.urban),'high'))
})

test('Curbs stay clear on rural and elevated roads, and wide urban one-way signs face traffic',()=>{
  for(const situation of ['rural','bridge','tunnel'] as const){
    const tile=intersection()
    if(situation!=='rural')for(const road of tile.roads)road[situation]=true
    const cell=makeCell(tile,situation==='rural'?.03:1)
    assert.equal(sites(cell,[]).length,0)
    assert.equal(pavement(cell,[]).length,0)
  }
  const tile=intersection()
  tile.roads=[road(3,[36,180,460,180])]
  const cell=makeCell(tile,1)
  const placed=sites(cell,[]),parking=placed.filter(p=>p.kind===PARKING)
  assert.ok(parking.length>0)
  for(const p of parking)assert.ok(Math.sin(p.yaw)<-.999)
  assert.ok(placed.some(p=>p.kind>=BICYCLE))
  assert.deepEqual(placed,sites(cell,[]))
  for(const p of placed.filter(p=>p.kind>=BICYCLE)){
    assert.ok(!cell.barriers.blocked(p.x,p.z))
    assert.ok(siteRadius(p.kind)>.2)
  }
})

test('Nearby furniture has finite detailed geometry and simpler distant versions',()=>{
  for(const kind of [BICYCLE,PLANTER,METER,COLLECTION,RACK]){
    const near=hardware(kind,true),far=hardware(kind,false)
    assert.ok(near.index!.count>far.index!.count)
    assert.ok(near.index!.count/3<2000)
    for(const geo of [near,far]){
      for(const data of Object.values(geo.attributes))assert.ok(data.array.every(Number.isFinite))
      geo.computeBoundingBox()
      assert.ok(geo.boundingBox!.max.y>.80)
      assert.ok(geo.boundingBox!.min.y<=.0)
      geo.dispose()
    }
  }
})

test('Theater District hardware and mapped grates survive transfer and unload cleanly',async()=>{
  const previous=globalThis.fetch
  globalThis.fetch=async url=>new Response(await readFile('public'+String(url)))
  let tile:GeoTile
  try {tile=await loadTile(0,-3)}finally{globalThis.fetch=previous}
  const base=makeCell(tile),job=pack(tile,base,'high')
  const cell=makeCell(unpack(job),job.urban),trees=planting(cell)
  const furniture=decodeSites(encodeSites(sites(cell,trees)))
  for(const t of trees)cell.barriers.addObject(t.x,t.z,.16*t.size)
  for(const p of furniture)cell.barriers.addObject(p.x,p.z,siteRadius(p.kind))
  const marks=pavement(cell,trees)
  assert.ok(marks.some(m=>m.kind===AIR))
  const grates=marks.filter(m=>m.kind===TREE)
  assert.ok(grates.length>0)
  for(const grate of grates)assert.ok(trees.some(t=>t.x===grate.x&&t.z===grate.z))
  for(const quality of ['high','medium','low'] as const) {
    const scene=new T.Scene()
    const camera=new T.PerspectiveCamera(59,16/9,.06,4400)
    camera.position.set(41.71,2.03,-1088.46)
    camera.lookAt(40,1.03,-1086)
    camera.updateMatrixWorld()
    const decals=new T.Texture()
    const eq=new Fixtures(scene,quality,decals,{value:0})
    const shadows={add(){}} as Parameters<Fixtures['update']>[2]
    eq.add(cell,furniture,trees)
    eq.update(.23,camera,shadows)
    const visible=scene.children.filter(m=>m.visible) as T.InstancedMesh[]
    assert.ok(visible.some(m=>m.name.startsWith('Plaza planters')))
    assert.ok(visible.some(m=>m.name.startsWith('Locked bicycles')))
    assert.equal(visible.some(m=>m.name.startsWith('Sidewalk covers')),quality!=='low')
    for(const mesh of visible) {
      assert.ok(mesh.count>0&&mesh.count<=mesh.instanceMatrix.count)
      assert.ok(mesh.instanceMatrix.array.every(Number.isFinite))
    }
    eq.remove(cell)
    eq.update(.01,camera,shadows)
    assert.ok(scene.children.every(o=>!o.visible))
    eq.dispose()
    assert.equal(scene.children.length,0)
    decals.dispose()
  }
})
