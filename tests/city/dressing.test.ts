import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import {PerspectiveCamera,Scene,Texture,TextureLoader,Vector3} from 'three'
import {City,prepareCityLandmarks} from '../../src/city'
import {ProbeStream} from '../../src/city/irradiance'
import {RoofSurvey} from '../../src/city/rooftops/survey'
import {loadTile} from '../../src/geo'
import {Motion} from '../../src/motion'
import {diveArc} from '../../src/motion/arc'
import {pickAnchors} from '../../src/motion/cable'
import {elevateTile,loadTerrain} from '../../src/terrain'
import {surveyedTowers} from '../../src/world/landmarks/manhattan'
import {applySurveys,loadRoofs} from '../../src/world/roofs'
import {SpatialIndex} from '../../src/world/spatial'

test('Midtown web targets stay ahead of a fast player while the architecture queue is busy',async t=>{
  t.mock.method(globalThis,'fetch',async(url:string)=>new Response(readFileSync('public'+url)))
  t.mock.method(TextureLoader.prototype,'load',(_:string,done:(map:Texture)=>void)=>{
    const texture=new Texture()
    done(texture)
    return texture
  })
  t.mock.method(ProbeStream.prototype,'focus',async()=>{})
  t.mock.method(RoofSurvey.prototype,'focus',async()=>{})
  // Run the shipping worker in FIFO order, controlling only when a job
  // finishes. No sleeps or dependence on the host's CPU speed.
  type Message={data:unknown}
  let client:ManualWorker
  const worker={onmessage:undefined! as (message:Message)=>void,
    postMessage:(data:unknown)=>client.onmessage({data})}
  class ManualWorker {
    onmessage!:(message:Message)=>void
    queue:Message[]=[]
    constructor(_:URL,options:WorkerOptions){if(options.name==='Highwire architecture')client=this}
    postMessage(data:unknown){this.queue.push({data:structuredClone(data)})}
    finish(){
      const job=this.queue.shift()
      assert.ok(job)
      worker.onmessage(job)
    }
    terminate(){}
  }
  for(const [key,value] of [['self',worker],['Worker',ManualWorker]] as const){
    const original=Object.getOwnPropertyDescriptor(globalThis,key)
    Object.defineProperty(globalThis,key,{value,configurable:true})
    t.after(()=>original?Object.defineProperty(globalThis,key,original):Reflect.deleteProperty(globalThis,key))
  }
  await import('../../src/city/worker')
  const [raw,cell]=await Promise.all([loadTile(0,-2),loadRoofs(0,-1),loadTerrain(0,-1024)])
  const tile=prepareCityLandmarks(surveyedTowers(applySurveys(elevateTile(raw),cell)),cell)
  const city=new City(new Scene(),'high'),world=new SpatialIndex()
  t.after(()=>city.dispose())
  world.add(tile)
  city.onProps=(owner,forms)=>forms?world.register(owner,forms):world.unregister(owner)
  const camera=new PerspectiveCamera(),position=camera.position.set(362.507,140,-538.491)
  city.add(tile)
  city.focus(position)
  const settle=()=>{
    for(let i=0;i<80&&city.pending;i++)client.finish()
    assert.equal(city.pending,0)
  }
  settle()
  // Recorded approach just before the Z press. With the first batch
  // still in place the bare roof is reachable, but its condenser is not.
  const p=new Vector3(186.51254,181.4288,-720.81546)
  const pull=()=>{
    const m=new Motion(world)
    m.teleport(p,new Vector3(-.73752,0,-.675325))
    m.setVelocity(new Vector3(-23.79763,-2.68118,-21.70531))
    const forward=new Vector3(-.734018,-.142157,-.664085).normalize()
    m.update(1/120,{move:new Vector3(),forward,zip:true})
    assert.equal(m.mode,'zip')
    return m.pointTarget!
  }
  assert.equal(pull().kind,'ledge')
  for(let i=1;i<=24;i++)city.add({...tile,tx:i,buildings:[]})
  let tick=0
  function flyTo(end:Vector3){
    const start=position.clone(),steps=Math.ceil(start.distanceTo(end)*60/68)
    for(let i=1;i<=steps;i++){
      position.lerpVectors(start,end,i/steps)
      city.update(1/60,position,camera)
      if(++tick%12===0&&client.queue.length)client.finish()
    }
  }
  flyTo(p)
  assert.ok(city.pending)
  const mark=pull()
  assert.equal(mark.id,-170395043912120)
  assert.ok(mark.pos.distanceTo(new Vector3(140.924,187.758,-841.62))<.001)
  settle()
  assert.deepEqual(pull().pos,mark.pos)

  // The condenser on the second roof is 214 m from the dive. Its
  // supporting building is already loaded 78 m before the shot.
  const q=new Vector3(206.13472,198.62462,-762.3538)
  const aim=new Vector3(.4397553,0,-.89811763).normalize()
  const entry=diveArc(68,90,q.y-world.floor(q.x,q.z))
  const catchLine=()=>pickAnchors(world,q,aim,68,1,null,false,entry)[0]
  position.copy(q).addScaledVector(new Vector3(.19,0,-.98),-78)
  city.focus(position)
  settle()
  assert.equal(catchLine()?.buildingId,2155808675)
  flyTo(q)
  const line=catchLine()
  assert.equal(line?.buildingId,-27493247835917)
  settle()
  assert.deepEqual(catchLine(),line)
})
