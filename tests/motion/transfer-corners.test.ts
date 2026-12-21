import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {Batch} from '../../src/city/geometry'
import {roofGear} from '../../src/city/plant'
import {plan} from '../../src/city/style'
import type {Building} from '../../src/geo'
import {ChaseCamera} from '../../src/engine/camera'
import type {Control} from '../../src/engine/input'
import {controlsAtPhysicsRate} from '../../src/engine/steps'
import {Motion,raycast,type MotionAnchor,type MotionEvent} from '../../src/motion'
import {CHEST} from '../../src/motion/cable'
import {TRANSFER_OVERLAP,TRANSFER_REACH} from '../../src/motion/transfer'
import {avenue,block,city,north} from './fixtures'
import {midtown} from './midtown'

// A recorded climb past a rooftop mast in Midtown East. Rebuild the
// actual hardware so both turns around its 19 cm shaft remain possible.
async function mastWorld(){
  const world=await midtown(true),hardware=new Batch()
  const roof=world.buildings.find(b=>b.id===2155809239) as Building
  roofGear(hardware,roof,plan(roof),true,true)
  assert.ok(hardware.forms.some(b=>b.id===-50967810167151))
  world.register(hardware,hardware.forms)
  return world
}

function mastPass(world:Awaited<ReturnType<typeof mastWorld>>,turn:number){
  const old:MotionAnchor={
    side:1,point:new Vector3(730.45709,120.86514,-256.72961),length:8.429709,
    bends:[new Vector3(730.63281,121.08989,-256.67518)],buildingId:-50967810167151,
    age:1+2/3,stretch:0,tension:.139042,windup:.114,flight:.210781,
  }
  const events:MotionEvent[]=[]
  const m=new Motion(world,e=>events.push(e)),camera=new ChaseCamera(world)
  m.teleport(new Vector3(727.28676,113.50576,-260.52138),new Vector3(.98336,0,-.18168))
  m.setVelocity(new Vector3(26.14907,20.10234,-5.16909))
  m.mode='swing'
  m.anchors.push(old)
  camera.reset(m)
  camera.yaw=-4.889213
  camera.pitch=.050704
  const input:Control={forward:new Vector3(),move:new Vector3(),yaw:0,pitch:0,zoom:0,
    vertical:0,horizontal:turn,strike:false,snare:false,surge:false,swing:true}
  return {old,m,camera,input,events}
}

test('The old hand yields past a short mast while the new shot lands and carries the chosen turn',async()=>{
  const world=await mastWorld()
  for(const hz of [24,30,60,120,144,240])for(const turn of [-1,0,1]){
    const {old,m,camera,input,events}=mastPass(world,turn)
    let next:MotionAnchor|undefined,overlap=0,peak=0
    for(let k=0;k<hz&&!m.switchWindow;k++){
      input.switchWeb=k===0
      controlsAtPhysicsRate(1/hz,input,dt=>{
        const before=m.vel.clone()
        camera.steer(dt,m,input)
        m.update(dt,input)
        assert.ok(m.vel.distanceTo(before)<128*dt)
        assert.ok(m.vel.length()>25&&m.vel.length()<33.5)
        assert.equal(m.switchMiss,0)
        next??=m.anchors[1]
        assert.ok(next)
        peak=Math.max(peak,old.tension)
        if(next.age<next.flight!)assert.equal(next.tension,0)
        else if(m.anchors[0]===old)overlap+=dt
        if(m.switchWindow)return false
      })
      camera.update(1/hz,m)
    }
    assert.ok(m.switchWindow&&next?.carried&&m.anchors[0]===next)
    assert.ok(old.carried&&peak>.5&&next.tension>.08)
    assert.ok(Math.abs(overlap-TRANSFER_OVERLAP)<.01)
    assert.ok(turn?turn*m.vel.z>18:m.vel.x>20)
    assert.deepEqual(events.map(e=>[e.type,e.side]),[['attach',-1],['release',1]])
  }
})

test('Manual physics, reel and payout retain control of the old line during the reach',async()=>{
  const world=await mastWorld()
  for(const mode of ['manual','reel','feed']){
    const one=mastPass(world,-1),both=mastPass(world,-1)
    for(let k=0;k<24;k++){
      for(const pass of [one,both]){
        const {m,camera,input}=pass
        m.manualSwing=mode==='manual'
        input.glide=mode==='reel'
        input.vertical=mode==='feed'?-1:0
        input.switchWeb=pass===both&&k===0
        camera.steer(1/120,m,input)
        m.update(1/120,input)
      }
      assert.equal(both.m.anchors.length,2)
      assert.ok(one.m.vel.distanceTo(both.m.vel)<1e-7)
      assert.equal(one.old.length,both.old.length)
    }
    assert.ok(both.old.carried)
  }
})

test('A switch reaches a recessed Midtown facade and a tap can wait through a wrapped corner',async()=>{
  const world=await midtown(true)
  for(const corner of [false,true])for(const hz of [24,30,60,120,144,240]){
    // Two approaches recorded in Midtown East. The second web on the
    // turning approach must wait for the body to clear the near corner.
    const old:MotionAnchor=corner?{
      side:-1,point:new Vector3(579.208132,80.419270,-581.601275),length:10.680176,
      age:.38333,stretch:0,tension:.481632,buildingId:2155807243,
      bends:[new Vector3(543.886926,138.770566,-561.435717)]
    }:{
      side:-1,point:new Vector3(575.612331,90.037007,-581.064697),length:64.788627,
      age:1.10833,stretch:0,tension:.015003,buildingId:2155809103
    }
    const events:MotionEvent[]=[]
    const m=new Motion(world,e=>events.push(e)),camera=new ChaseCamera(world)
    m.teleport(corner?new Vector3(584.380334,70.257448,-584.623969):new Vector3(581.596712,37.244052,-547.412223),
      corner?new Vector3(-.950878,0,.309564):new Vector3(.571940,0,-.820296))
    m.setVelocity(corner?new Vector3(-16.276431,5.149907,5.815670):new Vector3(21.765943,9.676162,-31.220899))
    m.mode='swing'
    m.anchors.push(old)
    camera.reset(m)
    camera.yaw=corner?-1.868591:.608712
    const f:Control={forward:new Vector3(),move:new Vector3(),yaw:0,pitch:0,zoom:0,
      vertical:corner?0:-1,horizontal:corner?-1:0,strike:false,snare:false,surge:false,swing:true}
    let time=0,next:MotionAnchor|undefined
    for(let k=0;k<Math.round(hz*(corner?1.4:.9));k++){
      f.switchWeb=k===0
      f.glide=corner&&k/hz>=.8
      controlsAtPhysicsRate(1/hz,f,dt=>{
        const start=m.pos.clone(),v=m.vel.clone()
        camera.steer(dt,m,f)
        m.update(dt,f)
        assert.ok(m.vel.distanceTo(v)<146*dt)
        assert.equal(m.switchMiss,0)
        assert.equal(m.mode,'swing')
        if(!next&&m.anchors[1]){
          next=m.anchors[1]
          assert.ok(Math.abs(time-(corner?TRANSFER_REACH:0))<dt)
          assert.equal(next.windup,TRANSFER_REACH)
          assert.equal(next.side,1)
          assert.equal(next.buildingId,corner?2155806951:2155808714)
          start.y+=CHEST
          const hit=raycast(world,start,next.point)
          assert.ok(hit&&hit.t>1-1e-5&&hit.building.id===next.buildingId)
        }
        if(!next){
          assert.ok(corner&&m.switchPending&&m.anchors[0]===old)
          assert.equal(events.length,0)
        }else if(next.age<next.flight!){
          assert.equal(next.tension,0)
          assert.equal(m.switchWindow,0)
        }
        if(m.switchWindow)assert.ok(next?.carried&&m.anchors[0]===next)
        time+=dt
      })
      camera.update(1/hz,m)
    }
    assert.ok(next?.carried&&m.switchWindow>0&&!m.switchPending)
    assert.deepEqual(events.map(e=>[e.type,e.side]),[['attach',1],['release',-1]])
  }
})

test('Straight wall obstructions explain the miss immediately and a released corner tap never fires',()=>{
  const world=city([block(1,-16,-20,32,10,150),block(2,-48,-2,32,8,160)])
  for(const turn of [false,true]){
    const events:MotionEvent[]=[]
    const m=new Motion(world,e=>events.push(e))
    m.teleport(new Vector3(0,61,0),north)
    m.setVelocity(new Vector3(0,0,-32))
    const point=new Vector3(-16,100,0)
    m.mode='swing'
    m.anchors.push({point,side:-1,length:Math.hypot(16,100-61-CHEST),age:.6,tension:.4,buildingId:2})
    const move=turn?new Vector3(.6,0,-.8):north
    m.update(1/120,{forward:north,move,swing:true,switchWeb:true})
    assert.equal(m.switchPending,turn)
    assert.equal(m.switchBlocked,!turn)
    assert.equal(m.switchMiss>0,!turn)
    for(let i=0;i<120;i++)m.update(1/120,{forward:north,move})
    assert.ok(!m.switchPending&&!m.switchBlocked&&!m.switchWindow&&!m.switchMiss)
    assert.ok(!events.some(e=>e.type==='attach'))
  }
})

test('An early tap near roof level reaches the closer section of the opposite wall',()=>{
  const world=avenue(22,95,16)
  for(const hz of [24,60,144])for(const speed of [29,42]){
    const m=new Motion(world)
    m.manualSwing=true
    m.teleport(new Vector3(0,72,0),north)
    m.setVelocity(new Vector3(0,-8,-speed))
    const press=Math.round(.07*hz),turn=new Vector3(speed===29?-.55:.55,0,-1).normalize()
    let original:MotionAnchor|undefined
    for(let k=0;k<hz;k++){
      m.update(1/hz,{forward:north,move:k<press?north:turn,swing:true,switchWeb:k===press})
      original??=m.anchors[0]
      if(k===press)assert.ok(m.switchPending&&m.anchors.length===1)
      assert.equal(m.switchMiss,0)
    }
    const next=m.anchors[0]
    assert.ok(original&&next.carried&&next.side!==original.side)
    assert.ok(m.switchWindow>0&&!m.switchPending)
    assert.equal(next.point.x,next.side*11)
  }
})
