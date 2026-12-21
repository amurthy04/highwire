import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Vector3} from 'three'
import {loadTile,type Building} from '../../src/geo'
import {Motion} from '../../src/motion/motion'
import {diveArc} from '../../src/motion/arc'
import {pickAnchors} from '../../src/motion/cable'
import {findPull} from '../../src/motion/points'
import {elevateTile,loadTerrain} from '../../src/terrain'
import {loadRoofs,applySurveys} from '../../src/world/roofs'
import {SpatialIndex} from '../../src/world/spatial'
import {START} from '../../src/world/landmarks/perch'
import {prepareCityLandmarks} from '../../src/city/theatre'
import {build} from '../../src/city/kernel'
import {dress,type CachedParcel} from '../../src/city/detail'
import {Batch} from '../../src/city/geometry'
import {roofGear} from '../../src/city/plant'
import {plan} from '../../src/city/style'

const base={tx:0,tz:0,id:1,detail:true,quality:'low' as const}
function office(id:number,x=0):Building {
  return {id,base:0,height:88,kind:'office',roof:'flat',points:[x,0,x+38,0,x+38,30,x,30]}
}

test('Midtown keeps the same perch reticle and dive catch on every graphics setting',async t=>{
  t.mock.method(globalThis,'fetch',async(url:string)=>new Response(readFileSync('public'+url)))
  const [west,east,cell]=await Promise.all([loadTile(0,-1),loadTile(1,-1),loadRoofs(0,-1),loadTerrain(0,-512)])
  const world=new SpatialIndex(),tiles:CachedParcel[][]=[]
  for(const raw of [west,east]) {
    const tile=prepareCityLandmarks(applySurveys(elevateTile(raw),cell),cell)
    world.add(tile)
    const parcels:CachedParcel[]=[]
    const result=build({...base,tx:raw.tx,tz:raw.tz,buildings:tile.buildings,quality:'high'},parcels)
    assert.equal(result.error,undefined)
    tiles.push(parcels)
  }
  const start=new Vector3(START.x,179.87409,START.z),look=new Vector3(START.dx,0,START.dz).normalize()
  // Recorded position, heading and entry velocity just before a second swing.
  const pos=new Vector3(510.05541,171.66275,-324.17855),aim=new Vector3(-.99747,0,.07112).normalize()
  const speed=Math.hypot(-19.59486,17.31585),entry=diveArc(speed,19.72216,pos.y-world.floor(pos.x,pos.z))
  const fixtures=(quality:'low'|'medium'|'high')=>{
    const {batches}=dress({kind:'dress',quality,...START,clear:{...START,radius:4}},tiles)
    const forms=batches.flatMap(b=>b.forms??[]).sort((a,b)=>a.id-b.id)
    world.register(tiles,forms)
    const pull=findPull(world,start,new Vector3(),true,look,-.05796749)
    assert.equal(pull?.target.id,-218479073515668,quality+' skylight')
    const [hook]=pickAnchors(world,pos,aim,speed,1,-167122298297575,false,entry)
    assert.equal(hook?.buildingId,-231055505512847,quality+' mast')
    return forms
  }
  const full=fixtures('high')
  assert.ok(full.length>750)
  assert.deepEqual(fixtures('medium'),full)
  assert.deepEqual(fixtures('low'),full)
})

test('roof equipment keeps the same footprint, height and contact ID across quality and distance',()=>{
  let forms=0
  for(let i=1;i<=32;i++) {
    const b=office(i)
    if(i%2)b.material='brick'
    const s=plan(b)
    const full=new Batch()
    roofGear(full,b,s,true,false)
    for(const low of [false,true]) {
      const near=new Batch(),far=new Batch()
      roofGear(near,b,s,true,low)
      roofGear(far,b,s,false,low)
      assert.deepEqual(near.forms,full.forms)
      assert.deepEqual(far.forms,full.forms)
      assert.ok(far.triangles<=near.triangles && near.triangles<=full.triangles)
    }
    forms+=full.forms.length
  }
  assert.ok(forms>240)
})

test('a taller sibling beyond the detail radius still reserves the penthouse site',()=>{
  const b=office(7),upper={...office(8,34),height:102,parentId:b.id}
  const entries=[b,upper].map(b=>({b,s:plan(b)}))
  const collect=(x:number,parts=entries)=>dress({kind:'dress',x,z:15,quality:'low'},[parts])
    .batches.flatMap(b=>b.forms??[]).filter(f=>f.base===b.height)
  const near=collect(19)
  // With no taller neighbour the lower building would also get a
  // mechanical penthouse and antenna base. Neither may pop in at range.
  assert.equal(collect(19,entries.slice(0,1)).length,8)
  assert.equal(near.length,6)
  assert.ok(near.every(f=>f.height-b.height<2.1))
  assert.deepEqual(collect(-240),near)
})

test('shop signs, projecting blades and suburban porch roofs stay solid beyond the trim radius',()=>{
  const shop:Building={id:17,base:0,height:22,kind:'commercial',material:'brick',roof:'flat',
    points:[0,0,24,0,24,20,0,20]}
  const home:Building={id:9,base:0,height:9,kind:'residential',material:'wood',roof:'gabled',
    points:[14000,0,14010,0,14010,15,14000,15]}
  for(const b of [shop,home]) {
    const s=plan(b)
    const collect=(quality:'low'|'medium'|'high',distance:number)=>{
      const {batches}=dress({kind:'dress',x:s.cx+distance,z:s.cz,quality},[[{b,s}]])
      return batches.flatMap(batch=>batch.forms??[]).filter(f=>f.base<b.height-2)
    }
    const full=collect('high',0)
    assert.equal(full.length,b===shop?4:3)
    for(const quality of ['low','medium','high'] as const) {
      assert.deepEqual(collect(quality,0),full)
      assert.deepEqual(collect(quality,210),full)
    }
  }
})

test('Theater District HVAC is solid and visible throughout a fast approach',async t=>{
  t.mock.method(globalThis,'fetch',async(url:string)=>new Response(readFileSync('public'+url)))
  const [tile,cell]=await Promise.all([loadTile(-2,-2),loadRoofs(-1,-1),loadTerrain(-1024,-1024)])
  const buildings=applySurveys(elevateTile(tile),cell).buildings
  const b=buildings.find(b=>b.id===2139040328)!
  const parcels:CachedParcel[]=[]
  const result=build({...base,tx:-2,tz:-2,buildings},parcels)
  assert.equal(result.error,undefined)
  const approach=[[-549,-423],[-573,-503],[-603,-581],[-614,-625],[-624,-661]]
  const samples=approach.map(([x,z])=>{
    const {batches}=dress({kind:'dress',x,z,quality:'low'},[parcels])
    assert.ok(batches.reduce((n,b)=>n+b.triangles.length/3,0)<18200)
    const fixtures=batches.flatMap(t=>t.forms??[]).filter(f=>
      f.base>=b.height && f.base<b.height+4 && Math.hypot(f.points[0]+619,f.points[1]+647)<13)
    assert.equal(fixtures.length,6)
    const deck=fixtures.find(f=>f.height-f.base>3)!
    const batch=batches.find(t=>t.forms?.includes(deck))!
    // The steel cap is a horizontal renderable face at the landing level.
    let caps=0
    for(let k=0;k<batch.position.length;k+=3) {
      const p=batch.position
      if(batch.normal[k+1]===127 && Math.abs(p[k+1]-deck.height)<.001 &&
         Math.hypot(p[k]+619,p[k+2]+647)<13)caps++
    }
    assert.ok(caps>=4)
    return fixtures
  })
  for(const sample of samples)assert.deepEqual(sample,samples[0])
})

test('a live point pull lands at the selected spot after replacing the rooftop meshes in flight',async t=>{
  t.mock.method(globalThis,'fetch',async(url:string)=>new Response(readFileSync('public'+url)))
  const [raw,cell]=await Promise.all([loadTile(-2,-2),loadRoofs(-1,-1),loadTerrain(-1024,-1024)])
  const tile=applySurveys(elevateTile(raw),cell)
  const world=new SpatialIndex()
  world.add(tile)
  const parcels:CachedParcel[]=[]
  build({...base,tx:-2,tz:-2,quality:'high',buildings:tile.buildings},parcels)
  // The same 114 km/h approach must select and land on the same pin.
  const forward=new Vector3(-.236,-.182,-.955).normalize(),move=new Vector3()
  let selected:Vector3|undefined
  for(const quality of ['low','medium','high'] as const) {
    function refresh(x:number,z:number){
      const {batches}=dress({kind:'dress',quality,x,z},[parcels])
      world.register(parcels,batches.flatMap(b=>b.forms??[]))
    }
    refresh(-573,-503)
    const m=new Motion(world)
    m.teleport(new Vector3(-614.08,91.16,-624.8),forward)
    m.setVelocity(new Vector3(-7.39,-7.71,-29.92))
    m.update(1/120,{move,forward,zip:true})
    assert.equal(m.mode,'zip')
    const contact=m.pointTarget!.pos.clone()
    selected??=contact
    assert.deepEqual(contact,selected)
    for(let i=0;i<260;i++) {
      if(i===3)refresh(-603,-581)
      if(i===90)refresh(-624,-661)
      if(i===170)refresh(-628,-745)
      m.update(1/120,{move,forward})
    }
    assert.equal(m.mode,'plant')
    assert.ok(m.pos.distanceTo(contact)<.001)
  }
})

test('a raised roof band keeps its drip edge close to the structural wall',()=>{
  const b={...office(17),kind:'other' as const,material:'brick' as const,height:85}
  const s=plan(b)
  for(const quality of ['low','medium','high'] as const){
    const {batches}=dress({kind:'dress',quality,x:19,z:15},[[{b,s}]])
    let outer=0
    for(const {position:p} of batches)for(let k=0;k<p.length;k+=3){
      if(p[k+1]<b.height-.75)continue
      outer=Math.max(outer,-p[k],p[k]-38,-p[k+2],p[k+2]-30)
    }
    assert.ok(outer>0 && outer<.08)
  }
})
