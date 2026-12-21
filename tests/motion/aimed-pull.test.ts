import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import {Vector3} from 'three'
import {dress} from '../../src/city/detail'
import {plan} from '../../src/city/style'
import {prepareCityLandmarks} from '../../src/city/theatre'
import {loadTile} from '../../src/geo'
import {Motion,type MotionBuilding,type PointTarget} from '../../src/motion'
import {findPull} from '../../src/motion/points'
import {makeCell} from '../../src/street/network'
import {planting} from '../../src/street/planting'
import {sites} from '../../src/street/sites'
import {FixtureTargets} from '../../src/street/targets'
import {elevateTile,loadTerrain} from '../../src/terrain'
import {applySurveys,loadRoofs} from '../../src/world/roofs'
import {SpatialIndex} from '../../src/world/spatial'
import {block,city,north,still} from './fixtures'

test('A dive in Murray Hill keeps the marked setback through the Z press and lands on its roof',async t=>{
  t.mock.method(globalThis,'fetch',async(url:string)=>new Response(readFileSync('public'+url)))
  const [tile,cell]=await Promise.all([loadTile(0,0),loadRoofs(0,0),loadTerrain(0,0)])
  const raw=elevateTile(tile),full=prepareCityLandmarks(applySurveys(raw,cell),cell)
  const world=new SpatialIndex()
  world.add(full)
  const p=new Vector3(281.34257,86.43517,183.24507),v=new Vector3(-13.81839,-18.68108,26.55599)
  const look=new Vector3(-.4623,0,.88672).normalize(),facing=new Vector3(-.46125,0,.88727).normalize()
  const mark=new Vector3(271.83455,82.6844,201.44016),pitch=-.640209
  // Signals and roof hardware behind the facade outrank the lip on pitch.
  const roads=makeCell(raw),poles=sites(roads,planting(roads)),lights=new FixtureTargets()
  lights.add(raw,poles)
  for(const pole of poles)lights.show(pole)
  world.perches=(x,z,r)=>lights.perches(x,z,r)
  const parcels=full.buildings.map(b=>({b,s:plan(b)}))
    .filter(({s})=>Math.hypot(s.cx-p.x,s.cz-p.z)<170)
  const gear=dress({kind:'dress',quality:'low',x:p.x,z:p.z},[parcels])
  for(const batch of gear.batches)if(batch.forms)world.register(batch,batch.forms)

  const direct=findPull(world,p,v,false,look,pitch,undefined,facing,true)!
  assert.equal(direct?.target.kind,'ledge')
  assert.equal(direct.target.id,2155872994)
  assert.ok(direct.target.pos.distanceTo(mark)<.01&&direct.heading.dot(look)>.999)
  // Looking farther down deliberately selects the wall under the same rim.
  const low=findPull(world,p,v,false,look,-.76,direct.target,facing,true)!
  assert.equal(low.target.kind,'wall')
  assert.equal(low.target.id,direct.target.id)
  assert.ok(low.target.pos.y<mark.y-12)

  const view=(y:number)=>look.clone().multiplyScalar(Math.sqrt(1-y*y)).setY(y)
  for(const hz of [24,30,60,120,144]){
    const m=new Motion(world),ticks=Math.round(.2*hz)
    m.teleport(new Vector3(284.20184,89.6352,177.74484),new Vector3(-.46,0,.88792))
    m.setVelocity(new Vector3(-14.75797,-13.00932,28.42714))
    for(let i=0;i<ticks;i++){
      const forward=view(-.60769+(pitch+.60769)*i/ticks)
      m.update(1/hz,{forward,move:look,dive:true,zip:false})
      assert.ok(m.pointTarget&&m.pointTarget.pos.distanceTo(mark)<.02)
    }
    assert.equal(m.mode,'dive')
    const before=m.pointTarget!.pin!,forward=view(pitch)
    m.update(1/hz,{forward,move:still,zip:true})
    assert.equal(m.mode,'zip')
    assert.equal(m.pointTarget?.kind,'ledge')
    assert.ok(m.pointTarget!.pin!.distanceTo(before)<.01)
    for(let i=0;i<hz&&m.mode==='zip';i++)m.update(1/hz,{forward,move:still,zip:false})
    assert.equal(String(m.mode),'plant')
    assert.ok(m.grounded&&m.pos.distanceTo(mark)<.01)
  }
})

test('A marked corner yields to a clear lower roof if the shot, landing or approach changes',()=>{
  const p=new Vector3(0,86.4,0),v=new Vector3(0,-18.68,-30)
  const corner=block(19,2.5,-31,12,11,82.7),lower=block(19,-12,-25,14,9,80.7)
  const aim=new Vector3(.16,0,-1).normalize()
  const prior=findPull(city([corner]),p,v,false,aim,-.24)!.target
  // Fill the ordinary shortlist with screened pins along the street.
  const rails:PointTarget[]=Array.from({length:30},(_,i)=>({kind:'rail',id:100+i,
    pos:new Vector3(.02*i-.3,22,-65-i*1.25),edge:new Vector3(1,0,0),distance:0}))
  function pick(bodies:MotionBuilding[],last?:PointTarget,velocity=v){
    const world=city([lower,...bodies])
    world.perches=()=>rails
    return findPull(world,p,velocity,false,north,-.64,last,north,true)!.target
  }
  const centre=pick([corner])
  assert.equal(centre.pos.y,lower.height)
  assert.ok(pick([corner],prior).pos.equals(prior.pos))
  for(const change of [
    [],
    [{...corner,height:corner.height+.5}],
    [block(corner.id,2.5,-32,12,11,corner.height)],
    [corner,{...block(27,1.25,-11,.53,.45,89,84),anchorable:false}],
    [corner,{...block(28,.6,-10,.15,.15,89,80),anchorable:false}],
  ])assert.ok(pick(change,prior).pos.equals(centre.pos))
  assert.ok(pick([corner],prior,v.clone().setX(-40)).pos.equals(centre.pos))
})
