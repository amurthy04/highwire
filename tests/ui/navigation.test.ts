import assert from 'node:assert/strict'
import {test} from 'node:test'
import {PerspectiveCamera,Vector3} from 'three'
import {Arena} from '../../src/combat/arena'
import {Patrol} from '../../src/game/patrol'
import {fresh} from '../../src/game/records'
import {CHAPTERS} from '../../src/game/story'
import {Motion} from '../../src/motion'
import type {PursuitView} from '../../src/street/pursuit'
import {attackDirection,deferDiscovery,followTarget,missionBearing,zipCaption,zipSight,zipSurface} from '../../src/ui/hud'
import {rescueAdvice,rescueLabel,ZipSignal,zipBearing} from '../../src/ui/guidance'

function scene(){
  const world={floor:()=>0,query:()=>[],water:()=>false}
  const actor=new Motion(world),arena=new Arena(actor,world)
  const patrol=new Patrol(fresh(),actor,arena,world,{
    banner(){},cue(){},report(){},result(){},save(){}
  })
  const camera=new PerspectiveCamera(62,880/495,.1,3000)
  const {x,z}=CHAPTERS[0]
  actor.pos.set(x,145.95,z+40)
  patrol.arrive(CHAPTERS[0])
  const [first,second]=arena.enemies
  const bearing=(reverse=false,w=880,h=495)=>{
    camera.aspect=w/h
    camera.updateProjectionMatrix()
    camera.position.copy(actor.pos).add(new Vector3(0,1.05,reverse?-5:5))
    camera.rotation.y=reverse?Math.PI:0
    camera.updateMatrixWorld()
    return missionBearing(patrol,world,camera,w,h)
  }
  return {patrol,state:arena.state,first,second,p:actor.pos,bearing}
}

test('a landmark clears the mask on a wall plant and returns after the rebound',()=>{
  const h=495,cam=new PerspectiveCamera(62,880/h,.1,3000)
  // The Empire State wall plant projected the upper body at (350, 131)
  // with 141 pixels per metre. The normal landmark row cut through it.
  const pos=new Vector3((350-440)/141,(h*.5-131)/141-1.6,-h*.5*cam.projectionMatrix.elements[5]/141)
  const row={top:94,bottom:146,radius:113}
  for(const mode of ['zip','plant','spring','wallrun'] as const){
    assert.ok(deferDiscovery({pos,mode},cam,h,row))
    assert.equal(deferDiscovery({pos,mode},cam,h,{...row,top:14,bottom:66}),false)
  }
  assert.ok(deferDiscovery({pos,mode:'fall',braced:true},cam,h,row))
  assert.equal(deferDiscovery({pos,mode:'fall'},cam,h,row),false)
  pos.x+=2
  assert.equal(deferDiscovery({pos,mode:'plant'},cam,h,row),false)
})

test('the Park Avenue marker measures the actual sentry from street and roof',()=>{
  const {p,first,bearing}=scene()
  // Recorded positions where the ground map showed 38 m and 31 m.
  p.set(445.92,23.49,-172.07)
  first.position.set(429.70,144.09,-206.68)
  assert.equal(bearing()?.label,'Above · 126 m')
  p.set(427.82,43.56,-173.84)
  first.position.set(425.24,146.89,-204.47)
  assert.equal(bearing()?.label,'Above · 107 m')
})

test('a near-vertical pass preserves elevation with no false turn-around cue',()=>{
  const {state,first,p,bearing}=scene()
  state.active=first.engaged=true
  state.target=first
  for(const rise of [-80,80])for(const across of [-2,0,2]){
    p.copy(first.position)
    p.y-=rise+1.05
    p.z+=across
    const mark=bearing(false,320,568)!
    assert.equal(mark.behind,false)
    assert.ok(Math.abs(mark.x-160)<1)
    assert.equal(mark.y<284,rise>0)
    assert.equal(mark.label,(rise>0?'Above':'Below')+' · '+(across?81:80)+' m')
  }
})

test('the diamond hands off to an in-frame lock and returns for the moving target',()=>{
  const {state,first,second,p,bearing}=scene()
  assert.equal(bearing()?.label,'40 m')
  state.active=first.engaged=true
  state.target=first
  first.distance=40
  assert.equal(bearing(),undefined)
  assert.equal(bearing(true)?.label,'Behind · 40 m')
  second.position.copy(p).add(new Vector3(0,31.05,40))
  state.target=second
  assert.equal(bearing()?.label,'Behind ↑ · 50 m')
  state.target=null
  first.hp=0
  second.engaged=true
  assert.equal(bearing()?.label,'Behind ↑ · 50 m')
  state.finisher={enemy:second,phase:.4}
  assert.equal(bearing(),undefined)
})

test('map pins and race gates keep their horizontal arrival radius at any height',()=>{
  const {patrol,p,bearing}=scene()
  const pin={...CHAPTERS[0]}
  patrol.track(pin)
  p.y=380
  assert.equal(bearing()?.label,'40 m')
  const start=patrol.race(0)
  p.set(start.x,380,start.z+80)
  assert.equal(bearing()?.label,'80 m')
  patrol.free()
  assert.equal(bearing(),undefined)
})

test('passing a target puts the turn cue below the player on every route',()=>{
  const {patrol,p,first,bearing}=scene()
  for(const [w,h] of [[880,495],[320,568],[568,320],[1440,900]]){
    const mark=bearing(true,w,h)!
    assert.equal(mark.behind,true)
    assert.equal(mark.x,w*.5)
    assert.ok(mark.y>h*.65&&mark.y<=h-85)
    first.position.x=p.x-14
    assert.ok(bearing(true,w,h)!.x>mark.x)
    first.position.x=p.x+14
    assert.ok(bearing(true,w,h)!.x<mark.x)
    first.position.x=p.x
  }
  patrol.track({...CHAPTERS[0]})
  assert.ok(bearing(true)!.y>350)
  const gate=patrol.race(0)
  p.set(gate.x,200,gate.z+80)
  assert.ok(bearing(true)!.y>350)
})

test('look at objective follows a nearer driver, preserves the route, and respects a pin or a race',()=>{
  const {patrol,p,first}=scene()
  const incident={x:p.x+18,y:p.y,z:p.z,remaining:28}
  const street={pursuit:null,incident}
  const objective=patrol.objective
  assert.equal(followTarget(patrol,street),incident)
  assert.equal(patrol.objective,objective)
  incident.x=p.x+70
  assert.equal(followTarget(patrol,street),first.position)
  patrol.free()
  assert.equal(followTarget(patrol,street),incident)
  incident.remaining=0
  assert.equal(followTarget(patrol,street),null)
  incident.remaining=18
  patrol.track({...CHAPTERS[1]})
  assert.equal(followTarget(patrol,street),patrol.book.tracked)
  const gate=patrol.race(0)
  assert.equal(followTarget(patrol,street),gate)
})

test('a moving van remains the follow target through braking and clears on either result',()=>{
  const {patrol}=scene()
  patrol.free()
  const van:PursuitView={x:42,y:4,z:-3,phase:'chase',range:42,reach:40,inReach:false,limit:24,
    remaining:18,catches:1,required:3,speed:14,window:.7,ready:false,next:1,perfect:0,lastPerfect:false}
  const street={pursuit:van,incident:null}
  assert.equal(followTarget(patrol,street),van)
  van.x+=12
  van.phase='braking'
  assert.equal(followTarget(patrol,street)?.x,54)
  for(const phase of ['saved','lost'] as const){
    van.phase=phase
    assert.equal(followTarget(patrol,street),null)
  }
})

test('the early rescue advice ends at the same instant as the live driver prompt changes',()=>{
  for(const [range,above,grounded] of [[8,0,true],[6.01,0,true],[6,0,true],[5,2.36,true],[5,2.35,true],[5,0,false]] as const){
    const ready=rescueLabel(range,above,grounded,18,'keyboard').includes('Rescue driver')
    assert.equal(!rescueAdvice(range,above,grounded),ready)
  }
})

test('zip bearings wait for a stable support and point toward the offscreen surface',()=>{
  const signal=new ZipSignal()
  for(let id=0;id<8;id++)assert.equal(signal.update(id,.1),false)
  assert.equal(signal.update(7,.14),true)
  assert.equal(signal.update(undefined,.1),false)
  assert.equal(signal.update(7,.1),false)
  const below=zipBearing(453,547,880,495)
  assert.equal(below.arrow,'↓')
  assert.ok(below.x>440&&below.x<470&&below.y<430&&below.y>380)
  assert.equal(zipBearing(440,-47,880,495).arrow,'↑')
  assert.equal(zipBearing(604,230,568,320).arrow,'→')
  const left=zipBearing(-50,228,568,320)
  assert.equal(left.arrow,'←')
  assert.ok(left.y<150)
})

test('a zip behind the diving suit keeps its exact aim and identifies the surface clear of the rider',()=>{
  // Recreate the three reticle positions recorded over the head, trailing
  // leg and knee at 880 by 495, with the lens over the right shoulder.
  const w=880,h=495,lens=new PerspectiveCamera(66,w/h,.1,2000)
  const rider={mode:'dive',pos:new Vector3(-.335,-1.2,-4.5),vel:new Vector3(0,-30,-7)} as const
  for(const [x,y] of [[428,284],[425,241],[418,245]]){
    const pin=new Vector3(2*x/w-1,1-2*y/h,.9).unproject(lens).setLength(90)
    const point={kind:'ledge',pos:pin.clone().add(new Vector3(.68,0,0)),pin,id:51,distance:150,edge:new Vector3(1,0,0)} as const
    const q=zipSight(rider,point,lens,w,h)
    assert.ok(Math.hypot(q.x-x,q.y-y)<1e-8&&q.cover>.9)
    const right=zipCaption(q,w,132,()=>true)!
    assert.equal(right.side,1)
    assert.ok(right.offset+q.dx>=q.reach-.001)
    const left=zipCaption(q,w,132,mid=>mid<x)!
    assert.equal(left.side,-1)
    assert.ok(left.offset-q.dx>=q.reach-.001)
    assert.equal(zipCaption(q,w,132,()=>false),undefined)
    const active=zipSight({...rider,mode:'zip'},point,lens,w,h)
    assert.equal(active.cover,0)
    assert.ok(active.radius>q.radius&&active.x===q.x&&active.y===q.y)
    const clear=zipSight({...rider,pos:new Vector3(2,-1.2,-4.5)},point,lens,w,h)
    assert.ok(!clear.cover&&clear.x===q.x&&clear.y===q.y)
  }
})

test('a quick crossing does not flash a label, and the next surface always gets its live range',()=>{
  for(const hz of [24,30,60,120,144]){
    const signal=new ZipSignal()
    signal.update(1,1/hz)
    for(let i=0;i<Math.floor(.1*hz);i++)assert.equal(signal.describe(.4,1/hz),false)
    assert.equal(signal.describe(2,1/hz),false)
    for(let i=0;i<Math.ceil(.14*hz);i++)signal.describe(.52,1/hz)
    assert.equal(signal.describe(.52,1/hz),true)
    signal.update(2,1/hz)
    assert.equal(signal.describe(1.4,1/hz),true)
    assert.equal(signal.describe(2,1/hz),false)
  }
  const ledge={kind:'ledge',pos:new Vector3(0,1.32,-81),pin:new Vector3(0,1.32,-80),id:1,distance:112,edge:new Vector3(1,0,0)} as const
  assert.equal(zipSurface(new Vector3(),ledge),'Ledge · 80 m')
  assert.equal(zipSurface(new Vector3(0,0,-8),ledge),'Ledge · 72 m')
  const wall={...ledge,kind:'wall',pin:undefined} as const
  assert.equal(zipSurface(new Vector3(),wall),'Wall · 81 m')
  assert.equal(zipSurface(new Vector3(),wall,true),'Wall')
})

test('the active lock and source of an incoming shot can be different enemies',()=>{
  const {patrol,state,p,first,second}=scene()
  state.active=first.engaged=second.engaged=true
  state.target=second
  state.warning={enemy:first,threat:'bolt',seconds:.2}
  const street={pursuit:null,incident:{x:p.x,y:p.y,z:p.z+8,remaining:12}}
  assert.equal(followTarget(patrol,street),second.position)
  second.hp=0
  assert.equal(followTarget(patrol,street),first.position)
})

test('attack directions are camera-relative and only appear for offscreen sources',()=>{
  const camera=new PerspectiveCamera(60,16/9,.1,1000)
  const direction=(x:number,y:number,z:number,radius=.52)=>attackDirection({position:new Vector3(x,y,z),radius},camera)
  assert.equal(direction(19,0,-20),'')
  assert.equal(direction(22,0,-20),'right')
  assert.equal(direction(22,0,-20,1.31),'')
  assert.equal(direction(0,2,-2,1.31),'')
  assert.equal(direction(-22,0,-20),'left')
  assert.equal(direction(0,14,-20),'above')
  assert.equal(direction(0,-14,-20),'below')
  assert.equal(direction(0,0,20),'behind')
  camera.rotation.y=Math.PI
  camera.updateMatrixWorld()
  assert.equal(direction(0,0,20),'')
  assert.equal(direction(22,0,20),'left')
  camera.aspect=320/568
  camera.updateProjectionMatrix()
  assert.equal(direction(-10,0,20),'right')
})
