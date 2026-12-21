import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Vector3} from 'three'
import {block,city,north} from '../motion/fixtures'
import {Motion,raycast,surfaceHeight,type MotionWorld} from '../../src/motion'
import {DETAIL_SIZE,loadTile} from '../../src/geo'
import {loadTerrain,elevateTile} from '../../src/terrain'
import {applySurveys,loadRoofs} from '../../src/world/roofs'
import {SpatialIndex} from '../../src/world/spatial'
import {PICKS,SYRACUSE,meters} from '../../src/game/places'
import {directionFor,landing} from '../../src/game/patrol'
import {CHAPTERS,TRIALS,stageGate} from '../../src/game/story'

const pin={name:'Test roof',area:'Queens',x:0,z:0}

function launch(world:MotionWorld,base:Vector3,forward:Vector3,level=1){
  const actor=new Motion(world)
  actor.level=level
  actor.teleport(base,forward)
  const input={forward,move:new Vector3(),boost:true}
  for(let i=0;i<60;i++)actor.update(1/60,input)
  input.boost=false
  for(let i=0;i<90;i++)actor.update(1/60,input)
  return actor.pos.clone().sub(base).dot(forward)
}

test('travel preserves open, authored and mission headings',()=>{
  const blocked=city([block(1,-10,-22,20,20,85)])
  const explicit={...pin,dx:0,dz:-1}
  assert.deepEqual(landing(city(),pin,north.clone()).forward,north)
  assert.deepEqual(landing(blocked,explicit,north.clone()).forward,north)
  assert.deepEqual(landing(blocked,pin,north.clone(),TRIALS[0]).forward,north)
  const gate=stageGate(TRIALS[0],1)
  const corner=city([block(1,gate.x-10,gate.z-22,20,20,85)])
  assert.deepEqual(landing(corner,gate,north.clone()).forward,north)
})

test('a park launch avoids solid trunks without moving the map pin',()=>{
  const park=city()
  park.obstacles=()=>[{id:1,kind:'tree',x:0,z:-11,dx:0,dz:1,
    halfLength:.28,halfWidth:.28,base:0,height:13,speed:0}]
  const {base,forward}=landing(park,pin,north.clone())
  assert.deepEqual(base,new Vector3())
  assert.ok(north.dot(forward)>.93)
  assert.ok(launch(park,base,forward)>90)
})

test('a long fence beside an exit leaves the heading alone unless it crosses the path',()=>{
  const plaza=city()
  const fence={id:1,kind:'fixture' as const,x:1,z:-6,dx:0,dz:1,
    halfLength:2.5,halfWidth:.25,base:0,height:4,speed:0}
  plaza.obstacles=()=>[fence]
  assert.deepEqual(landing(plaza,pin,north.clone()).forward,north)
  fence.dx=1;fence.dz=0
  const {base,forward}=landing(plaza,pin,north.clone())
  assert.ok(forward.x<0)
  assert.ok(launch(plaza,base,forward)>90)
})

test('the arrival camera has space to pull back from a wall behind the player',()=>{
  const roof=city([block(1,-.55,1.5,1.5,.25,8)])
  const {base,forward}=landing(roof,pin,north.clone())
  const chest=base.clone();chest.y+=1.2
  const shoulder=new Vector3(-.335*forward.z,1.65,.335*forward.x).addScaledVector(forward,-3.2)
  assert.equal(raycast(roof,chest,shoulder,.27),null)
  assert.ok(forward.dot(north)>.6)
  assert.ok(launch(roof,base,forward)>90)
})

test('rooftop travel opens a clear launch in the shipped Long Island City, Times Square and Syracuse geometry',async t=>{
  t.mock.method(globalThis,'fetch',async(url:string)=>new Response(new Uint8Array(await readFile('public'+url))))
  for(const p of [PICKS[19],PICKS[2],SYRACUSE]){
    const world=new SpatialIndex()
    for(let tx=Math.floor((p.x-160)/DETAIL_SIZE);tx<=Math.floor((p.x+160)/DETAIL_SIZE);tx++){
      for(let tz=Math.floor((p.z-160)/DETAIL_SIZE);tz<=Math.floor((p.z+160)/DETAIL_SIZE);tz++){
        const [tile,roofs]=await Promise.all([loadTile(tx,tz),loadRoofs(Math.floor(tx/4),Math.floor(tz/4)),
          loadTerrain(tx*DETAIL_SIZE,tz*DETAIL_SIZE)])
        world.add(applySurveys(elevateTile(tile),roofs))
      }
    }
    const desired=directionFor(p,CHAPTERS[0])
    const {base,forward}=landing(world,p,desired.clone())
    assert.ok(meters(base,p)<=(p===SYRACUSE?1.51:0),p.name)
    assert.ok(base.y>world.floor(base.x,base.z)+10,p.name)
    assert.equal(base.y,surfaceHeight(world,base.x,base.z))
    const chest=base.clone();chest.y+=1.2
    assert.equal(raycast(world,chest,chest.clone().addScaledVector(forward,-3.2),.25),null)
    assert.equal(raycast(world,chest,chest.clone().addScaledVector(forward,45),.4),null)
    if(p!==SYRACUSE)assert.ok(forward.dot(desired)>.8,p.name)
    assert.ok(launch(world,base,forward)>90,p.name)
    assert.ok(launch(world,base,forward,3)>105,p.name)
  }
})
