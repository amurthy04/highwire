import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {StreetGraph} from '../../src/street/paths'
import {makeCell} from '../../src/street/network'
import {Roadside,type IncidentCar,type ExitPlan} from '../../src/street/roadside'

function setup(){
  const graph=new StreetGraph()
  const cell=makeCell({tx:0,tz:0,lod:'detail',size:512,areas:[],trees:[],buildings:[],roads:[
    {id:53,kind:'primary',points:[5,10,5,100],lanes:2,width:6,oneWay:false,tunnel:false,bridge:false},
  ]},1)
  graph.add(cell)
  const route=cell.routes[0]
  const car:IncidentCar={id:25,parked:true,x:5-route.curb+1.095,y:0,z:40,yaw:Math.PI,route,s:30,
    side:route.curb-1.095,rank:0,direction:1,width:1.86,length:4.8,flashTime:0,kind:1}
  const near=new Vector3(5,0,40),far=new Vector3(5,0,14),fwd=new Vector3(0,0,1)
  const notices:string[]=[],exits:ExitPlan[]=[],reactions:boolean[]=[]
  const road=new Roadside(graph,e=>notices.push(e.kind),(_,saved)=>reactions.push(saved),plan=>exits.push(plan))
  return {car,near,far,fwd,notices,reactions,road,exits}
}
test('Smoke requires a real parked vehicle visible ahead at street height',()=>{
  const {car,road,far,fwd,notices}=setup()
  road.update(20,far,fwd,[{...car,parked:false}])
  road.update(20,far,fwd.clone().negate(),[car])
  road.update(20,far.clone().setY(30),fwd,[car])
  road.update(20,far,fwd,[car],false)
  assert.equal(road.current,null)
  road.update(20,far,fwd,[car])
  assert.ok(car.flashTime>0)
  assert.deepEqual(notices,['alert'])
  assert.ok(!road.rescue())
})
test('A driver escapes onto the corresponding sidewalk exactly once',()=>{
  const {car,road,far,near,fwd,notices,reactions,exits}=setup()
  road.update(20,far,fwd,[car])
  road.update(1,near,fwd,[car])
  assert.ok(road.rescue())
  assert.ok(!road.rescue())
  assert.equal(exits.length,1)
  assert.ok(exits[0].x<exits[0].doorX&&exits[0].doorX<car.x)
  assert.deepEqual(notices,['alert','rescued'])
  assert.deepEqual(reactions,[false,true])
  road.update(500,far,fwd,[car])
  assert.equal(road.current,null)
})
test('Time-out and tile eviction can never grant rewards',()=>{
  for(const unload of [false,true]){
    const {road,car,notices,far,near,fwd,exits}=setup()
    road.update(20,far,fwd,[car])
    road.update(unload?1:34,near,fwd,unload?[]:[car])
    assert.equal(road.current,null)
    assert.ok(!road.rescue())
    assert.deepEqual(notices,unload?['alert']:['alert','expired'])
    assert.equal(exits.length,0)
  }
})
test('Fast travel and combat silently disarm the active event',()=>{
  const {road,car,notices,far,near,fwd,exits}=setup()
  road.update(20,far,fwd,[car])
  road.update(.016,near,fwd,[car],false)
  assert.equal(road.current,null)
  assert.ok(!road.rescue())
  assert.deepEqual(notices,['alert'])
  assert.equal(exits.length,0)
})
