import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Scene,PerspectiveCamera,Vector3} from 'three'
import {StreetGraph,walkOffset} from '../../src/street/paths'
import {makeCell} from '../../src/street/network'
import {Pedestrians} from '../../src/street/pedestrians'
import type {StreetEvent} from '../../src/street/events'
import type {ContactShadows} from '../../src/street/shadows'

async function setup(wall?:number) {
  const graph=new StreetGraph()
  const cell=makeCell({tx:0,tz:0,lod:'detail',size:512,areas:[],trees:[],buildings:wall?[{
    id:129,base:0,height:7,kind:'office',points:[10,wall,30,wall,30,wall+.022,10,wall+.022],
  }]:[],roads:[
    {id:53,kind:'primary',points:[20,10,20,100],lanes:2,width:6,oneWay:false,tunnel:false,bridge:false},
  ]},1)
  graph.add(cell)
  const events:StreetEvent[]=[]
  const original=globalThis.fetch
  globalThis.fetch=async()=>new Response(readFileSync('public/street/people.hwc'))
  const people=new Pedestrians(new Scene(),graph,'high',e=>events.push(e))
  globalThis.fetch=original
  await people.ready
  // Make one surveyed sidewalk deterministic and leave the actual camera,
  // skinned mesh, route integration, sight checks and selection running.
  graph.slots=()=>{}
  const route=cell.routes[0]
  const offset=walkOffset(route),x=20-offset
  const player=new Vector3(x,.123,40)
  const camera=new PerspectiveCamera(54,16/9,.03,200)
  camera.position.set(x,1.63,37)
  camera.lookAt(x,1.44,42)
  camera.updateMatrixWorld()
  const shadows={add(){}} as unknown as ContactShadows
  const tick=(frames=1)=>{for(let i=0;i<frames;i++)people.update(1/60,player,camera,shadows)}
  const enroll=(id:number,z:number)=>{
    people['spawn'](route,z-10,id)
    const p=people['people'].find(p=>p.id===id)!
    Object.assign(p,{x,z,side:offset,attention:.54,patience:.31,speed:0,cruise:0,hold:.5,cool:4,gesture:'none',yaw:Math.PI})
    return p
  }
  const p=enroll(37,41.48)
  return {p,enroll,player,camera,people,tick,events}
}

test('The projected subject turns before lifting a hand. A closer person behind the camera cannot take focus.',async()=>{
  const {p,enroll,people,camera,tick}=await setup()
  camera.position.z=39.68; camera.updateMatrixWorld()
  enroll(53,39.39)
  tick()
  assert.equal(people.nearby?.id,p.id)
  assert.equal(people.greet()?.id,p.id)
  tick(8)
  assert.equal(p.intensity,0)
  assert.ok(Math.abs(p.yaw-Math.PI)>.02)
  tick(45)
  assert.ok(p.intensity>.98)
  people.dispose()
})

test('A narrow wall blocks greetings from either the player or camera, including the wider fallback search.',async()=>{
  for(const z of [40.641,39.827]){
    const {people,tick}=await setup(z)
    tick()
    assert.equal(people.nearby,null)
    assert.equal(people.greet(),null)
    assert.equal(people.greet(true),null)
    people.dispose()
  }
})

test('A nearby photograph moves along the sidewalk, plants before the single shutter cue and returns to the route.',async()=>{
  const {p,people,tick,events}=await setup()
  tick()
  const before=p.z
  const pose=people.greet(true)?.pose
  assert.ok(pose?.paired)
  assert.equal(before,p.z)
  tick(76)
  assert.ok(Math.abs(p.x-pose.x)+Math.abs(p.z-pose.z)<.001)
  assert.ok(Math.abs(before-p.z)>.32)
  assert.ok(Math.abs(p.look)>.13)
  assert.equal(events.filter(e=>e.kind==='shutter').length,0)
  p.cruise=1.25
  tick(164)
  assert.equal(events.filter(e=>e.kind==='shutter').length,1)
  assert.equal(p.manual,false)
  assert.ok(p.speed>.1)
  people.dispose()
})

test('A distant photographer stays in place. A sudden threat cancels the shutter.',async()=>{
  const {p,people,tick,events}=await setup()
  p.z=45;p.s=35
  tick()
  const pose=people.greet(true)?.pose
  assert.ok(pose&&!pose.paired)
  tick(27)
  assert.equal(p.z,pose.z)
  people.react(p.x,p.y,p.z,1.4)
  assert.equal(p.gesture,'flinch')
  tick(100)
  assert.equal(events.filter(e=>e.kind==='shutter').length,0)
  people.dispose()
})

test('Landing witnesses and returning rescue conversations use different replies',async()=>{
  const {p,people,player,tick}=await setup()
  player.y+=.28
  tick()
  player.y-=.28
  tick(2)
  assert.match(people.greet()!.line,/knees|feet|nowhere/)
  p.grateful=true;p.visits=0
  assert.match(people.greet()!.line,/got me out/)
  assert.match(people.greet()!.line,/ride|hands/)
  people.dispose()
})
