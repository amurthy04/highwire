import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Raycaster,Vector3} from 'three'
import {loadTile,unproject} from '../../src/geo'
import {loadTerrain} from '../../src/terrain'
import {PICKS} from '../../src/game/places'
import {directionFor,landing} from '../../src/game/patrol'
import {Motion,raycast,surfaceHeight} from '../../src/motion'
import {SpatialIndex} from '../../src/world/spatial'
import {campusBuildings} from '../../src/world/landmarks/campus'
import {nassau} from '../../src/world/landmarks/campus/nassau'
import survey from '../../src/world/landmarks/campus/survey.json'

test('Princeton stays pinned to Nassau Hall while roof travel lands on its copper cap',async t=>{
  t.mock.method(globalThis,'fetch',async(url:string)=>new Response(readFileSync('public'+url)))
  const pin=PICKS[8],place=unproject(pin.x,pin.z)
  assert.ok(Math.abs(place.lat-40.3487)<.0001&&Math.abs(place.lon+74.6593)<.0001)
  const [near,far]=await Promise.all([loadTile(-112,86),loadTile(-28,21,'distant'),loadTerrain(pin.x,pin.z)])
  for(const tile of [near,far]){
    const isHall=(b:{id:number})=>survey.nassau.ids.includes(b.id)
    assert.ok(tile.buildings.some(isHall))
    assert.ok(!campusBuildings(tile).buildings.some(isHall))
  }
  const model=nassau(),{site}=model
  t.after(()=>{site.dispose();model.dispose?.()})
  const world=new SpatialIndex()
  world.register(site,site.forms)
  site.root.updateMatrixWorld(true)
  const heading=directionFor(pin,null)
  const {base,perch,forward}=landing(world,pin,heading)
  assert.ok(perch&&forward.dot(heading)>.999)
  const chapel=new Vector3(survey.chapel.x-base.x,0,survey.chapel.z-base.z)
  assert.ok(forward.dot(chapel.normalize())>.95)
  assert.ok(surfaceHeight(world,pin.x,pin.z)>base.y+3)
  const front=base.clone().add(new Vector3(0,.68,0))
  assert.ok(!raycast(world,front,front.clone().addScaledVector(forward,9),.4))
  // Boot and planted hand contacts sampled across both the starting pose
  // and the charged crouch. Each must land on rendered, level copper.
  for(const radius of [1.03,1.12,1.39,1.73,1.91,2.10]){
    const [x,z]=site.point(0,radius)
    const y=surfaceHeight(world,x,z)
    assert.ok(Math.abs(y-base.y)<.001)
    const cast=new Raycaster(new Vector3(x,y+1,z),new Vector3(0,-1,0),0,1.2)
    const hit=cast.intersectObject(site.root,true)[0]
    assert.ok(hit&&Math.abs(hit.point.y-base.y)<.005)
  }
  const m=new Motion(world)
  m.teleport(base,forward,perch)
  const input={forward,move:new Vector3(),boost:true}
  for(let i=0;i<78;i++)m.update(1/60,input)
  assert.equal(m.mode,'charge')
  assert.ok(m.pos.distanceTo(base)<.01)
  for(let i=0;i<12;i++)m.update(1/60,{...input,boost:false})
  assert.ok(m.pos.y>base.y+2&&m.vel.dot(forward)>55)
})
