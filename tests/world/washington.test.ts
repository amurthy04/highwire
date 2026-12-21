import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Mesh,Vector3} from 'three'
import {Motion,raycast,surfaceHeight} from '../../src/motion'
import {loadTile} from '../../src/geo'
import {loadTerrain,elevateTile,terrain} from '../../src/terrain'
import {SpatialIndex} from '../../src/world/spatial'
import {applySurveys,loadRoofs} from '../../src/world/roofs'
import {washingtonBuildings,washingtonSite} from '../../src/world/landmarks/campus/washington'
import {makeCell} from '../../src/street/network'
import {planting} from '../../src/street/planting'
import {PICKS} from '../../src/game/places'
import {streetArrival} from '../../src/game/arrival'
import {washingtonSurvey} from '../../tools/campus/washingtonSurvey'

async function disk<T>(run:()=>Promise<T>){
  const fetch=globalThis.fetch
  try{
    globalThis.fetch=async input=>new Response(new Uint8Array(await readFile('public'+String(input))))
    return await run()
  }finally{globalThis.fetch=fetch}
}
async function withPark(run:(data:Awaited<ReturnType<typeof makePark>>)=>void){
  const park=await disk(makePark)
  try{run(park)}
  finally{park.model.dispose?.();park.model.site.dispose()}
}
async function makePark(){
  const {x,z}=washingtonSite
  await loadTerrain(x,z)
  const raw=elevateTile(await loadTile(-2,3))
  const full=washingtonBuildings(applySurveys(raw,await loadRoofs(-1,0)))
  const model=washingtonSite.build()
  const site=model.site
  const point=(u:number,y:number,v:number)=>{
    const [x,z]=site.point(u,v)
    return new Vector3(x,site.y+y,z)
  }
  const grid=new SpatialIndex()
  grid.add(full);grid.register(model,site.forms)
  return {grid,site,model,point,raw}
}
test('Washington Square replaces only its solid OTI extrusion and preserves the measured axes',async()=>{
  await disk(async()=>{
    const {arch,fountain,trailRings}=await washingtonSurvey()
    assert.equal(arch.doittId,442932)
    assert.equal(arch.x,washingtonSite.x);assert.equal(arch.z,washingtonSite.z)
    assert.equal(arch.cityGmlHeight,20.75)
    assert.ok(Math.abs(arch.angle-32.7685)<.001)
    assert.ok(Math.abs(fountain.localX+.04834)<.001)
    assert.ok(Math.abs(fountain.localZ-55.00988)<.001)
    assert.ok(fountain.maxResidual<.05&&fountain.minDistance>11.24&&fountain.radius<12)
    assert.ok(trailRings.every(t=>t.maxResidual<.07))
    for(const raw of [await loadTile(-2,3),await loadTile(-1,0,'distant')]){
      const full=washingtonBuildings(raw)
      assert.ok(raw.buildings.some(b=>b.id===arch.sourceId))
      assert.equal(raw.buildings.length-full.buildings.length,1)
      assert.ok(!full.buildings.some(b=>b.id===arch.sourceId))
      assert.equal(full.areas,raw.areas)
      assert.equal(full.roads,raw.roads)
    }
  })
})
test('The NYU footpath faces a traversable barrel vault with solid piers and a walkable roof',async()=>{
  await withPark(({raw,site,grid,point})=>{
    const cell=makeCell(raw)
    assert.ok(planting(cell).every(t=>Math.hypot(t.x+991.846,t.z-1953.042)>28.7))
    const {base,forward}=streetArrival(grid,PICKS[11],new Vector3(0,0,1),[cell])
    const gate=point(0,0,0)
    assert.ok(forward.dot(gate.sub(base).setY(0).normalize())>.999)
    assert.ok(!grid.water(base.x,base.z))
    const transit=(x:number,y:number,r=.21)=>raycast(grid,point(x,y,-7),point(x,y,7),r)
    for(const [x,y] of [[0,1.4],[0,13.84],[2,13.045],[-3,12.04],[3.8,6.78]])assert.equal(transit(x,y),null)
    for(const [x,y] of [[0,14.4],[3.53,13.4],[-6.8,1.25],[6.8,1.25],[0,20.73]])assert.ok(transit(x,y))
    assert.ok(Math.abs(surfaceHeight(grid,site.x,site.z)-site.y-(77*.3048-.39))<.001)
    const start=point(0,0,-7),end=point(0,0,7)
    const walk=end.clone().sub(start).normalize()
    start.y=grid.floor(start.x,start.z)
    const player=new Motion(grid)
    player.teleport(start,walk)
    for(let i=0;i<180&&player.pos.clone().sub(start).dot(walk)<14;i++){
      player.update(1/60,{move:walk,forward:walk})
      assert.notEqual(player.mode,'wallrun')
    }
    assert.ok(player.pos.clone().sub(start).dot(walk)>=14)
  })
})
test('The fountain retains open water and the four approach paths around a terrain-matched rim',async()=>{
  await withPark(({grid,point})=>{
    const p=(a:number,d:number,h=1.5)=>point(-.04834+d*Math.cos(a),h,55.00988+d*Math.sin(a))
    const pool=p(0,0)
    assert.ok(grid.water(pool.x,pool.z))
    assert.ok(Math.abs(surfaceHeight(grid,pool.x,pool.z)-grid.floor(pool.x,pool.z))<.001)
    for(let i=0;i<24;i++){
      const a=i*Math.PI/12,at=p(a,11.72)
      const top=surfaceHeight(grid,at.x,at.z)
      assert.ok(Math.abs(top-terrain(at.x,at.z)-.505)<.02)
      if(i%6===0)assert.equal(raycast(grid,p(a,13),p(a,31),.4),null)
    }
  })
})
test('Washington Square is batched and its water animation is limited to nearby views',async()=>{
  await withPark(({model,point,site})=>{
    const draw=(distance:number,t=0)=>{
      model.update?.(t,point(0,5,distance))
      let count=0,triangles=0,particles=0
      site.root.traverseVisible(obj=>{
        if(!(obj instanceof Mesh))return
        count++
        const geo=obj.geometry,positions=geo.getAttribute('position')
        for(const attr of Object.values(geo.attributes) as {array:Float32Array}[])assert.ok(attr.array.every(Number.isFinite))
        if(geo.isInstancedBufferGeometry){
          particles+=geo.instanceCount
          assert.equal(obj.material.uniforms.clock.value,t)
        }else{
          // A previously unbounded row of dentils extended beyond the cap.
          for(let i=0;i<positions.count;i++)if(positions.getY(i)>9)assert.ok(Math.abs(positions.getX(i))<9.8)
        }
        triangles+=geo.index.count/3*(geo.instanceCount??1)
      })
      return {count,triangles,particles}
    }
    const far=draw(540),near=draw(39,1.7)
    assert.equal(far.particles,0)
    assert.ok(far.triangles<14000)
    assert.ok(near.count<=5&&near.triangles<58000&&near.particles>2000)
    assert.deepEqual(draw(39,3.5),near)
    assert.deepEqual(draw(540),far)
    assert.equal(new Set(site.forms.map(f=>f.id)).size,site.forms.length)
  })
})
test('Approaching NYU spreads detail across frames and matches a direct map arrival',async()=>{
  await withPark(({model,point})=>{
    const direct=washingtonSite.build()
    const crossing=washingtonSite.build()
    const describe=(subject:typeof model)=>{
      const rows:number[][]=[]
      subject.site.root.traverseVisible(mesh=>{
        if(!(mesh instanceof Mesh))return
        const b=mesh.geometry.getAttribute('position')
        rows.push([b.count,b.getX(2),b.getY(3),mesh.geometry.index.count,mesh.geometry.instanceCount??1])
      })
      return rows
    }
    try{
      const far=point(0,7,467),near=point(0,7,11)
      direct.update?.(0,near)
      model.update?.(0,far)
      crossing.update?.(0,far)
      assert.ok(!model.site.root.children.some(m=>m instanceof Mesh&&m.geometry.isInstancedBufferGeometry))
      for(let i=1;i<36;i++)model.update?.(i/60,far)
      assert.ok(model.site.root.children.some(m=>m instanceof Mesh&&m.geometry.isInstancedBufferGeometry))
      assert.ok(describe(model).length<describe(direct).length)
      model.update?.(.64,near)
      assert.deepEqual(describe(model),describe(direct))
      assert.deepEqual(crossing.site.forms,model.site.forms)
    } finally{
      direct.dispose?.();direct.site.dispose()
      crossing.dispose?.();crossing.site.dispose()
    }
  })
})
