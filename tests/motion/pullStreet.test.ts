import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {BRIDGES,alongSpan,mainBridge} from '../../src/bridges'
import {Motion,type StreetObstacle,type PointTarget} from '../../src/motion'
import {findPull,pinPair,samplePull,type PullPath} from '../../src/motion/points'
import {blockedPull} from '../../src/motion/pullStreet'
import {findRoll} from '../../src/motion/rollout'
import {streetGap} from '../../src/motion/street'
import {block,city,north,still} from './fixtures'

const face=block(44,-18,-31,36,10,130)
const van:StreetObstacle={kind:'vehicle',id:15,x:0,z:-6,dx:1,dz:0,base:0,height:2.24,
  halfLength:2.8,halfWidth:1.035,speed:0}
const road=(...props:StreetObstacle[])=>{
  const w=city([face])
  w.obstacles=()=>props
  return w
}
const cast=(...props:StreetObstacle[])=>findPull(road(...props),still,still,true,north,-.14,undefined,north,true)
const rates=[24,30,60,120,144]
function gap(path:PullPath,o:StreetObstacle,acceleration=0){
  const p=new Vector3(),n=p.clone()
  let closest=Infinity
  for(let i=0;i<=900;i++){
    const time=i/900*path.duration
    samplePull(path,time,p)
    const travel=(o.speed+.5*acceleration*time)*time
    const d=streetGap(o,p.x-o.dx*travel,p.z-o.dz*travel,n)-.45
    closest=Math.min(closest,Math.max(p.y-o.height,d))
  }
  return closest
}
test('A wall cast reaches above a van, waits for contact, and clears the roof with the full capsule',()=>{
  const open=cast()!,path=cast(van)!
  assert.ok(path.target.kind==='wall'&&path.target.id===open.target.id)
  assert.ok(gap(open,van)<-.1&&gap(path,van)>.12)
  assert.ok(path.target.pos.y>open.target.pos.y)
  assert.ok(samplePull(path,path.flight,new Vector3()).equals(still))
  for(const pin of pinPair(path)){
    const start=new Vector3(pin.side*.214,1.32,-.53)
    const f=(-van.z-van.halfWidth-.53)/(-pin.point.z-.53)
    assert.ok(start.lerp(pin.point,f).y>=van.height+.13)
  }
})

test('A van accelerating through the crossing reserves enough room for the boots',()=>{
  const crossing={...van,x:-9.5,z:-13,height:2.88,speed:12}
  const w=city([block(23,-18,-28,36,10,160)])
  const open=findPull(w,still,still,true,north,-.14,undefined,north,true)!
  w.obstacles=()=>[crossing]
  const path=findPull(w,still,still,true,north,-.14,undefined,north,true)!
  assert.ok(path.arch&&path.target.id===open.target.id)
  assert.ok(gap(open,crossing,2.9)<-.2&&gap(path,crossing,2.9)>.09)
})

test('An approaching highway vehicle below a low target redirects the pull to a safe rail',()=>{
  const low:PointTarget={kind:'fixture',id:20,pos:new Vector3(0,.85,-12),edge:new Vector3(1,0,0),distance:12}
  const rail:PointTarget={...low,kind:'rail',id:21,pos:new Vector3(0,8,-19)}
  const w=city(),n=new Vector3()
  const incoming={...van,z:-29,dx:0,dz:1,speed:30,height:2.88}
  w.perches=()=>[low,rail]
  const open=findPull(w,still,still,true,north,-.14,undefined,north,true)!
  w.obstacles=(x,z,r)=>streetGap(incoming,x,z,n)<=r?[incoming]:[]
  const path=findPull(w,still,still,true,north,-.14,undefined,north,true)!
  assert.ok(open.target===low&&gap(open,incoming)<-.25)
  assert.ok(path.target===rail&&gap(path,incoming)>.2)
  incoming.dz=-1
  assert.equal(findPull(w,still,still,true,north,-.14,undefined,north,true)?.target,low)
})
test('Cars arriving after the shot call for a higher arc, while receding traffic keeps the exact launch',()=>{
  const car={...van,x:-7,z:-6.5,speed:13,height:2.3}
  const open=cast()!,path=cast(car)!
  assert.ok(path.target.pos.equals(open.target.pos))
  assert.ok(gap(open,car)<-.18&&gap(path,car)>.1)
  // Add a crest without increasing the launch impulse at adhesion.
  const tangent=(p:PullPath)=>samplePull(p,p.flight+.00001,new Vector3()).sub(p.entry).multiplyScalar(1e5)
  assert.ok(path.arch&&tangent(path).distanceTo(tangent(open))<.004)
  assert.deepEqual(cast({...car,dx:-1}),open)
  for(const hz of rates){
    const live={...car}
    const m=new Motion(road(live))
    m.teleport(still,north)
    for(let i=0;i<hz*1.5;i++){
      live.x=car.x+car.speed*i/hz
      m.update(1/hz,{forward:north,move:still,zip:!i})
      if(!i)assert.equal(m.mode,'zip')
      if(m.mode==='plant')break
      if(Math.abs(live.x)<car.halfLength&&Math.abs(m.pos.z-car.z)<car.halfWidth)assert.ok(m.pos.y>car.height)
    }
    assert.equal(m.mode,'plant')
  }
})

test('Cars on the Brooklyn Bridge affect pulls, running and rolls only on their own deck',()=>{
  const {x,z}=alongSpan(BRIDGES[0],0)
  const y=mainBridge(x,z)
  assert.ok(y>36)
  const deck={...block(11,x-16,z-26,32,48,y,y-2.3),anchorable:false}
  const wall=block(12,x-18,z-31,36,10,200)
  const vehicle={...van,x,z:z-5.5,base:y,height:y+van.height}
  const w=city([deck,wall])
  w.obstacles=()=>[vehicle]
  for(const above of [true,false]){
    const p=new Vector3(x,above?y:0,z)
    const v=north.clone().multiplyScalar(10.5)
    assert.equal(blockedPull(w,p,p.clone().addScaledVector(north,11)),above)
    assert.equal(!!findRoll(w,p,v,21,9,1),!above)
    const path=findPull(w,p,still,true,north,-.14,undefined,north,true)!
    assert.equal(path?.target.id,wall.id)
    assert.ok(above?gap(path,vehicle)>.1:path.target.pos.y<6)
    const m=new Motion(w)
    m.teleport(p,north)
    for(let i=0;i<90;i++)m.update(1/60,{forward:north,move:north})
    if(above)assert.ok(m.pos.z>vehicle.z+vehicle.halfWidth+.4&&m.pos.z<vehicle.z+2)
    else assert.ok(m.pos.z<vehicle.z-2)
  }
  // Water below an otherwise open bridge must not stop an on-deck roll.
  w.water=()=>true
  w.obstacles=()=>[]
  assert.ok(findRoll(w,new Vector3(x,y,z),north.clone().multiplyScalar(10.5),21,9,1))
})
test('Blocked poles and trunks cannot be cast through. A clear lamp still wins over the wall',()=>{
  const pole={...van,x:0,height:8,kind:'post' as const,halfLength:.16,halfWidth:.16}
  for(const kind of ['post','tree'] as const)assert.equal(cast({...pole,kind}),undefined)
  const w=road({...pole,x:3.38,z:-17})
  const lamp:PointTarget={kind:'rail',id:pole.id,pos:new Vector3(0,9.26,-17),edge:new Vector3(1,0,0),distance:17}
  w.perches=()=>[lamp]
  const path=findPull(w,still,still,true,north,0,undefined,north,true)!
  assert.equal(path?.target,lamp)
})
test('A new street obstruction cancels a pull before the ordinary collision solver takes over',()=>{
  const late={...van,x:55,height:3.15}
  for(const hz of rates){
    late.x=55
    const m=new Motion(road(late))
    m.teleport(still,north)
    const n=new Vector3()
    for(let i=0;i<hz*.6;i++){
      if(i/hz>.15)late.x=0
      m.update(1/hz,{forward:north,move:still,zip:!i})
      if(!i)assert.equal(m.mode,'zip')
      if(m.pos.y<late.height-.02)assert.ok(streetGap(late,m.pos.x,m.pos.z,n)>.398)
    }
    assert.ok(!m.anchors.length&&m.mode!=='zip'&&m.mode!=='plant')
  }
})

test('At close range a short leg drive clears an obscured shot without tugging before adhesion',()=>{
  const parked={...van,z:-3}
  const path=cast(parked)!
  assert.ok(path.hop&&path.hop<11)
  assert.ok(gap(path,parked)>.08)
  assert.equal(path.target.id,face.id)
  const dt=.00001
  const velocity=(t:number)=>samplePull(path,t+dt,new Vector3()).sub(samplePull(path,t,new Vector3())).divideScalar(dt)
  assert.ok(velocity(0).length()<.01)
  assert.ok(velocity(.078).distanceTo(velocity(.078-dt))<.01)
  assert.ok(velocity(path.flight).distanceTo(velocity(path.flight-dt))<.01)
  assert.ok(Math.abs(velocity(path.flight*.91).z)<1e-6)
  for(const hz of rates){
    const m=new Motion(road(parked))
    m.teleport(still,north)
    for(let i=0;i<hz*1.5;i++){
      m.update(1/hz,{forward:north,move:still,zip:!i})
      if(!i)assert.ok(m.mode==='zip'&&m.pointHop===path.hop&&!m.pointGrounded)
      if(m.mode==='plant')break
    }
    assert.ok(m.mode==='plant'&&!m.pointHop)
  }
  // An awning over the player makes that same jump impossible.
  const low=city([face,{...block(45,-2,-.4,4,1,3.42,2.13),anchorable:false}])
  low.obstacles=()=>[parked]
  assert.equal(findPull(low,still,still,true,north,-.14,undefined,north,true),undefined)
})
test('Both launch paths preserve the lamp head when a van is close or the shooter is high above traffic',()=>{
  const w=city()
  w.obstacles=()=>[{...van,z:-3}]
  const lamp:PointTarget={kind:'rail',id:19,pos:new Vector3(0,6.72,-28),edge:new Vector3(1,0,0),distance:28}
  w.perches=()=>[lamp]
  const screened=findPull(w,still,still,true,north,0,undefined,north,true)
  assert.ok(screened?.hop&&screened.target===lamp)
  const elevated=lamp.pos.clone().setY(47)
  const high=city()
  high.perches=()=>[{...lamp,pos:elevated}]
  const p=new Vector3(0,40,0),v=new Vector3(0,-2,-21)
  const open=findPull(high,p,v,false,north,0)
  assert.ok(open)
  high.obstacles=()=>{throw Error('street query above flight corridor')}
  assert.deepEqual(findPull(high,p,v,false,north,0),open)
})

test('Traffic can cut behind a flying tip, so both paid strands must stay above the moving roof',()=>{
  const cases=[
    {angle:.526,x:-4.38,z:-8.6,height:2.81,speed:11.85,range:61.2},
    {angle:.165,x:-11,z:-7.34,height:3.2,speed:27.58,range:69.57},
  ]
  for(const {angle,x,z,height,speed,range} of cases){
    const crossing={...van,x,z,height,speed,dx:Math.cos(angle),dz:Math.sin(angle)}
    const w=city([block(23,-18,-range-10,36,10,160)])
    w.obstacles=()=>[crossing]
    const path=findPull(w,still,still,true,north,-.14,undefined,north,true)!
    assert.equal(path.target.id,23)
    const a=new Vector3(),p=a.clone(),normal=p.clone()
    let min=Infinity
    for(const pin of pinPair(path)){
      const windup=pin.windup!
      for(let t=windup;t<path.flight+.16;t+=.003){
        samplePull(path,t,a)
        a.x+=pin.side*.214
        a.y+=1.32
        a.z-=.53
        const paid=Math.min(1,(t-windup)/(path.flight-windup))
        for(let i=0;i<=160;i++){
          p.lerpVectors(a,pin.point,paid*i/160)
          const d=streetGap(crossing,p.x-t*crossing.speed*crossing.dx,p.z-t*crossing.speed*crossing.dz,normal)
          min=Math.min(min,Math.max(d,p.y-crossing.height))
        }
      }
    }
    assert.ok(min>.1)
  }
})

test('A runner redirects the last stride into lift before the bumper without losing the requested wall',()=>{
  const speed=new Vector3(0,0,-10.5)
  const marked={...van,z:-3.4}
  const path=findPull(road(marked),still,speed,true,north,0,undefined,north,true)!
  assert.ok(path.hop&&path.step?.brake&&path.step.brake<1)
  const dt=.00001
  const velocity=(t:number)=>samplePull(path,t+dt,new Vector3()).sub(samplePull(path,t,new Vector3())).divideScalar(dt)
  assert.ok(velocity(0).distanceTo(speed)<.01)
  assert.ok(velocity(path.flight-dt).distanceTo(velocity(path.flight))<.01)
  assert.ok(velocity(path.flight*.6).z<0&&velocity(path.flight*.6).z>speed.z)
  const obstacle={...van,z:-14}
  const w=city([block(111,-18,-48,36,10,150)])
  w.obstacles=()=>[obstacle]
  const n=new Vector3()
  for(const hz of rates)for(const gap of [.451,.6,1.5,3.5]){
    const m=new Motion(w)
    m.teleport(still,north)
    let tapped=false
    for(let i=0;i<hz*3;i++){
      const press=!tapped&&streetGap(obstacle,m.pos.x,m.pos.z,n)<=gap
      m.update(1/hz,{forward:north,move:north,walk:press,zip:press})
      tapped||=press
      if(m.pos.y<obstacle.height-.01)assert.ok(streetGap(obstacle,m.pos.x,m.pos.z,n)>.4)
      if(m.mode==='plant')break
    }
    assert.ok(tapped&&m.mode==='plant'&&m.pointTarget?.id===111)
  }
})
