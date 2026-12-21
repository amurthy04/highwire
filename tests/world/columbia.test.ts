import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Mesh,Vector3} from 'three'
import {loadTile} from '../../src/geo'
import {loadTerrain,terrain} from '../../src/terrain'
import {lowLibrary,lowSurvey} from '../../src/world/landmarks/campus/columbia'
import {campusBuildings} from '../../src/world/landmarks/campus'
import {LOW_STAIR,lowWalkPoints,LOW_GRADE,LOW_PAVING,onLowPlaza} from '../../src/world/landmarks/campus/columbiaWalk'
import {SpatialIndex} from '../../src/world/spatial'
import {raycast,surfaceHeight,Motion} from '../../src/motion'
import {pickAnchors,CHEST} from '../../src/motion/cable'
import {sweep} from '../../src/motion/geometry'
import {makeRoutes} from '../../src/street/network'
import {walkerHeight} from '../../src/street/paths'

async function source(){
  const prev=globalThis.fetch
  try{
    globalThis.fetch=async url=>new Response(new Uint8Array(await readFile('public'+url)))
    await loadTerrain(lowSurvey.x,lowSurvey.z)
    const [near,far]=await Promise.all([loadTile(3,-13),loadTile(0,-4,'distant')])
    return {near,far}
  }finally{globalThis.fetch=prev}
}

test('Low Library replaces just the grouped shells and open plaza in both map levels',async()=>{
  const {near,far}=await source()
  for(const tile of [near,far]){
    const b=campusBuildings(tile).buildings
    assert.equal(tile.buildings.length-b.length,lowSurvey.ids.length)
    assert(!b.some(part=>lowSurvey.ids.includes(part.id)))
    assert.deepEqual(b.map(o=>o.id),tile.buildings.filter(o=>!lowSurvey.ids.includes(o.id)).map(o=>o.id))
    assert(tile.buildings.some(part=>part.parentId===549991514))
  }
})

test('Columbia has a walkable portico, all 26 stair contacts and a curved survey roof',async()=>{
  const {near}=await source()
  const model=lowLibrary()
  const {site}=model
  const spatial=new SpatialIndex()
  const p=(u:number,y:number,v:number)=>{
    const [x,z]=site.point(u,v)
    return new Vector3(x,y+site.y,z)
  }
  const height=(u:number,v:number,ceiling=Infinity)=>{
    const [x,z]=site.point(u,v)
    return surfaceHeight(spatial,x,z,ceiling+site.y)-site.y
  }
  spatial.register(site,site.forms)
  try{
    const {center,begin,end,n,top}=LOW_STAIR
    const routes=makeRoutes(near)
    const stair=routes.find(r=>r.road.id===726177750)!
    let last=Infinity
    for(let k=0;k<n;k++){
      const v=begin+(k+.5)*(end-begin)/n
      const h=height(center,v)
      const [x,z]=site.point(center,v)
      assert(Math.abs(h+site.y-walkerHeight(stair,0,x,z,0))<.001)
      assert(h<last&&(!k||last-h<.19))
      last=h
    }
    for(const [width,lo,hi] of LOW_PAVING){
      for(const u of [-width+.1,0,width-.1]){
        for(const v of [lo+.03,hi-.03]){
          const [x,z]=site.point(u,v)
          assert(onLowPlaza(x,z))
        }
      }
    }
    assert(!onLowPlaza(0,0))
    const court=routes.find(r=>r.road.id===221915369)!
    for(const u of [-30,-10,0,9.8,39]){
      const [x,z]=site.point(u,46.86)
      const level=walkerHeight(court,0,x,z,0)
      assert(Math.abs(level-terrain(x,z)-(Math.abs(u)<=26?LOW_GRADE:.028))<.00001)
    }
    const person=new Motion(spatial)
    const start=p(center,0,end+1)
    start.y=spatial.floor(start.x,start.z)
    const dir=p(center,0,0).sub(p(center,0,1)).normalize()
    person.teleport(start,dir)
    const modes=new Set<string>()
    for(let n=0;n<492;n++){
      person.update(1/60,{move:dir,forward:dir,walk:true})
      modes.add(person.mode)
    }
    assert(!modes.has('wallrun'))
    assert(Math.abs(person.pos.y-site.y-top)<.01)
    assert(person.pos.distanceTo(p(center,top,29.4))<.7)
    assert(!raycast(spatial,p(center,5,35),p(center,5,27.72),.42))
    const brassDoor=raycast(spatial,p(center,5,35),p(center,5,25),.3)
    assert(brassDoor&&Math.abs(brassDoor.distance-7.461)<.006)
    for(let k=0;k<10;k++){
      const u=center+2.86*(k-4.5)
      const hit=raycast(spatial,p(u,6,35),p(u,6,27.5))
      assert(hit&&hit.distance>3.6&&hit.distance<4.1)
    }
    assert.equal(lowSurvey.doittId,551695)
    const {cx,cz}=lowSurvey
    assert(Math.abs(height(cx,cz)-41.2)<.01)
    // The approach from the map pin crosses a shallow hip ridge.
    // Its two panels meet continuously. The maintenance well stays recessed.
    const ridge=sweep(site.forms,p(22.19,21.45,15.03),p(20.53,21.45,13.92),.4,0,1.85)
    assert.ok(ridge&&ridge.normal.y>.95)
    assert.ok(Math.abs(height(0,-22)-19.05)<.001)
    assert.ok(Math.abs(height(0,-28.5)-21)<.001)
    for(let k=0;k<24;k++){
      const a=k*Math.PI/12
      let last=Infinity
      for(let r=.06;r<15.49;r+=.18){
        const h=height(cx+r*Math.cos(a),cz+r*Math.sin(a))
        assert(h<=last+.002&&h>=32.99,'continuous dome at '+r+', '+k)
        last=h
      }
    }
    for(const r of routes.filter(q=>[1504591212,1524911179].includes(q.road.id))){
      assert.deepEqual(r.nodes.flatMap(node=>[node.x,node.z]),lowWalkPoints(r.road))
      for(let k=1;k<r.nodes.length;k++){
        const a=r.nodes[k-1],b=r.nodes[k]
        const before=new Vector3(a.x,site.y+.72,a.z),after=new Vector3(b.x,site.y+.72,b.z)
        assert(!raycast(spatial,before,after,.68))
      }
    }
  }finally{spatial.unregister(site);model.dispose?.();site.dispose()}
})

test('Low Library supports a run across the dome and web catches on its stepped base',async()=>{
  await source()
  const model=lowLibrary(),{site}=model
  const world=new SpatialIndex()
  world.register(site,site.forms)
  try{
    const {cx,cz}=lowSurvey
    // Cross a measured meridian, the middle of a panel and an oblique seam.
    for(const a of [0,Math.PI/36,2.11]){
      const at=(r:number,h:number)=>{
        const [x,z]=site.point(cx+r*Math.sin(a),cz-r*Math.cos(a))
        return new Vector3(x,site.y+h,z)
      }
      const forward=at(0,0).sub(at(1,0)).normalize()
      // The runner's radius overlaps the 38.85 m course before the feet
      // reach the slope. A hidden vertical edge here triggered repeated vaults.
      const hit=sweep(site.forms,at(9.1,38.54),at(7.6,38.54),.4,0,1.85)
      assert.ok(hit&&hit.normal.y>.5)
      const start=at(11.9,0)
      start.y=surfaceHeight(world,start.x,start.z)
      const runner=new Motion(world)
      runner.teleport(start,forward)
      runner.setVelocity(forward.clone().multiplyScalar(10.5))
      for(let i=0;i<270;i++){
        runner.update(1/120,{move:forward,forward})
        const {x,y,z}=runner.pos
        assert.ok(runner.grounded&&runner.mode==='run')
        assert.ok(Math.abs(y-surfaceHeight(world,x,z))<.01)
      }
      assert.ok(runner.pos.clone().sub(start).dot(forward)>23)
    }
    const [x,z]=site.point(cx,cz-52)
    const origin=new Vector3(x,site.y+22,z)
    const [u,v]=site.point(cx,cz)
    const forward=new Vector3(u-x,0,v-z).normalize()
    const [web]=pickAnchors(world,origin,forward,12,0,null)
    assert.ok(web&&web.point.y>site.y+30.65&&web.point.y<site.y+35.6)
    origin.y+=CHEST
    const hit=raycast(world,origin,web.point)
    assert.ok(hit&&hit.t>.9999&&hit.normal.y===0&&hit.building.id===web.buildingId)
  }finally{world.unregister(site);model.dispose?.();site.dispose()}
})

test('Low Library batches close masonry and bronze with finite attributes and distance culling',async()=>{
  await source()
  const model=lowLibrary(),site=model.site
  const check=()=>{
    let calls=0,triangles=0
    site.root.traverseVisible(object=>{
      if(!(object instanceof Mesh))return
      const g=object.geometry,p=g.getAttribute('position')
      for(const name of ['position','normal','color','uv']){
        const a=g.getAttribute(name)
        if(!a)continue
        assert.equal(a.count,p.count)
        assert(a.array.every(Number.isFinite))
      }
      const index=g.getIndex()
      assert(index&&index.array.every((n:number)=>n<p.count))
      triangles+=index.count/3
      calls++
    })
    return {calls,triangles}
  }
  try{
    const distant=check()
    model.update?.(0,site.root.position)
    const close=check()
    assert(close.triangles>distant.triangles&&close.triangles<95000)
    assert(distant.triangles<47000&&close.calls<14)
    model.update?.(1,new Vector3(0,0,0))
    const far=check()
    assert.equal(far.calls,1)
    assert(far.triangles<1100)
    assert(far.triangles<distant.triangles*.035)
    model.update?.(2,site.root.position.clone().add(new Vector3(480,0,0)))
    assert.deepEqual(check(),distant)
    model.update?.(3,site.root.position)
    assert.deepEqual(check(),close)
    const ids=new Set(site.forms.map(f=>f.id))
    assert.equal(site.forms.length,ids.size)
    assert(site.forms.every(f=>f.base<f.height&&f.points.every(Number.isFinite)))
  }finally{model.dispose?.();site.dispose()}
})
