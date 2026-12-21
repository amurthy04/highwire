import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {Motion,type MotionInput,type WallKick} from '../../src/motion'
import {planWallKick,supportsKick} from '../../src/motion/wallKick'
import {trickChoice} from '../../src/motion/tricks'
import {city,block,north,still} from './fixtures'
const facade=block(728,-32,-34,64,24,120)
const w=city([facade]),n=new Vector3(0,0,1),rates=[24,30,60,120,144]
function rider(velocity=new Vector3(0,0,-29),height=30){
  const events:string[]=[]
  const m=new Motion(w,e=>events.push(e.type))
  m.teleport(new Vector3(0,height,0),north)
  m.setVelocity(velocity)
  return {m,events}
}
function tick(m:Motion,hz:number,input:Partial<MotionInput>={}){
  m.update(1/hz,{forward:north,move:still,...input})
}
test('A clean tap before a fast wall catch drives one loaded boot and one complete backflip',()=>{
  for(const hz of rates){
    const {m,events}=rider()
    let contact:WallKick|undefined,previous=0,press=false,coast=false
    for(let i=0;i<1.57*hz;i++){
      tick(m,hz,{trick:i===Math.round(.19*hz)})
      assert.ok(m.pos.z>=-9.6-.0001)
      const k=m.wallKick
      if(!k)continue
      assert.ok(!m.grounded&&!m.anchors.length)
      assert.ok(!contact||contact===k)
      contact=k
      assert.ok(supportsKick(w,k))
      if(k.age<k.load){
        press=true
        assert.equal(m.mode,'wallrun')
        assert.ok(m.vel.z<.001)
        assert.equal(m.wallExit,undefined)
      }else{
        assert.equal(m.mode,'trick')
        assert.equal(m.trickName,'Wall backflip')
        assert.equal(m.wallExit,k.exit)
        if(k.age<k.load+k.drive){
          assert.ok(m.phase<.001)
          assert.ok(m.vel.z>=previous)
          previous=m.vel.z
        }
        if(m.phase>.5&&m.phase<.74){
          coast=true
          assert.ok(m.pos.z> -5&&m.vel.y>5)
          assert.ok(m.forward.dot(n)<-.99)
        }
      }
    }
    assert.ok(contact&&press&&coast)
    assert.deepEqual(events,['wallrun','kick','trick'])
    assert.equal(m.wallKick,undefined)
    assert.ok(m.vel.z>17&&m.pos.y>35)
  }
})
test('The same trick controls on a wall run choose the support foot, takeoff direction and spin',()=>{
  for(const hz of rates)for(const [v,h,form,label] of [
    [0,-1,'star','Left wall aerial'],[0,1,'star','Right wall aerial'],
    [1,-1,'twist','Left wall corkscrew'],[-1,1,'twist','Right wall corkscrew'],
    [-1,0,'layout','Wall layout'],[1,0,'tuck','Wall backflip']
  ] as const){
    const {m,events}=rider(new Vector3(0,4,-20),4)
    let choice=false
    for(let i=0;i<1.93*hz;i++){
      tick(m,hz,{move:north,vertical:v,horizontal:h,trick:i===Math.round(.69*hz)})
      if(m.mode!=='trick')continue
      const k=m.wallKick!
      assert.equal(m.trickForm,form)
      assert.equal(m.trickName,label)
      assert.equal(m.trickSpin,h)
      if(h){
        assert.equal(k.side,-h)
        assert.ok(h*k.exit.x>8)
      }
      assert.ok(k.exit.y>=k.incoming.y)
      choice=true
    }
    assert.ok(choice)
    assert.equal(events.filter(e=>e==='trick').length,1)
    assert.ok(m.pos.z>-.7)
  }
})
test('T from a passive brace, a moving grip and a stationary wall plant also works without Space',()=>{
  for(const source of ['brace','grip','plant']){
    const {m,events}=rider(new Vector3(0,-.3,source==='plant'?0:-19),31)
    const hz=120
    for(let i=0;i<142;i++)tick(m,hz,{zip:source==='plant'&&i===0,glide:source==='grip'})
    if(source==='brace')assert.ok(m.braced&&!m.grounded)
    if(source==='grip')assert.ok(m.clinging)
    if(source==='plant')assert.equal(m.mode,'plant')
    for(let i=0;i<163;i++)tick(m,hz,{trick:i===0,glide:source==='grip',zip:false})
    assert.equal(events.filter(e=>e==='trick').length,1)
    assert.equal(events.filter(e=>e==='kick'||e==='spring').length,1)
    assert.ok(m.pos.z>0&&!m.clinging&&!m.braced)
    assert.equal(m.trickName,'Wall backflip')
  }
})
test('A held chain or stale input cannot grant an unrequested kick',()=>{
  for(const stale of [true,false]){
    const {m,events}=rider(new Vector3(0,1,-18))
    for(let i=0;i<185;i++)tick(m,120,{trick:stale?i===0:true,move:north})
    assert.ok(!m.wallKick)
    assert.ok(!events.includes('kick')&&events.includes('wallrun'))
  }
})
test('A thin post, missing wall or blocked flip cannot serve as a wall kick',()=>{
  const p=new Vector3(0,15,-9.5999)
  const choice=trickChoice({forward:north,move:still},0)
  assert.ok(planWallKick(w,p,n,still,20,choice))
  const post=block(12,-.08,-13,.16,3,40)
  const opposite=block(19,-22,-8.1,44,3,80)
  for(const world of [city(),city([post]),city([facade,opposite])]){
    assert.equal(planWallKick(world,p,n,still,20,choice),undefined)
  }
  const fresh=planWallKick(w,p,n,still,20,choice)!
  assert.equal(supportsKick(city(),fresh),false)
})
test('T can fire directly from a roof plant, but an old press far before contact does not',()=>{
  const roof=city([block(101,-15,-64,30,16,27),block(900,-9,-4,18,12,31)])
  for(const early of [false,true]){
    const m=new Motion(roof),events:string[]=[]
    m.teleport(new Vector3(0,31,0),north,true)
    let tap=false
    for(let i=0;i<375;i++){
      const trick=!tap&&(early?i===6:m.mode==='plant'&&m.age>.33)
      tap ||=trick
      tick(m,120,{zip:i===1,trick})
      if(m.mode!==events.at(-1))events.push(m.mode)
    }
    assert.ok(tap)
    assert.equal(events.includes('trick'),!early)
    assert.equal(events.includes('spring'),!early)
  }
})
test('An unloaded catch brakes within reach, preserves travel along the glass and cannot add a bounce',()=>{
  for(const hz of [60,120,144])for(const speed of [14,30,54])for(const tangent of [0,17]){
    const {m}=rider(new Vector3(tangent,-.1,-speed),45)
    let loaded=false,arrival=false,peak=0
    for(let i=0;i<hz;i++){
      const prior=m.vel.clone(),z=m.pos.z
      tick(m,hz)
      assert.ok(m.pos.z>=-9.6000001)
      assert.ok(m.vel.z<=.00001)
      const change=m.vel.z-prior.z
      if(z> -8.695+speed/hz)assert.ok(change<.135,'braked before reaching the glass')
      if(-m.vel.z<speed*.85&&m.vel.z<-.2)loaded=true
      peak=Math.max(peak,change)
      if(m.pos.z< -9.5997&&Math.abs(m.vel.z)<.001){
        assert.ok(Math.abs(m.vel.x-tangent)<.7,'tangent lost')
        assert.ok(m.braced)
        arrival=true;break
      }
    }
    assert.ok(loaded&&arrival, [hz,speed,tangent,loaded,arrival,m.pos.z,m.vel.z,peak].join(' '))
    assert.ok(peak<speed*(hz===60?.61:.38),hz+' Hz, '+speed+' approach, peak '+peak)
  }
})
test('Release a disappearing wall before the toe can deliver an impulse',()=>{
  let solid=true
  const world={...w,query:(x:number,z:number,r:number)=>solid?w.query(x,z,r):[]}
  const events:string[]=[]
  const m=new Motion(world,e=>events.push(e.type))
  m.teleport(new Vector3(0,25,0),north)
  m.setVelocity(new Vector3(0,-.2,-30))
  for(let i=0;i<142;i++){
    tick(m,120,{trick:i===24})
    if(m.wallKick)solid=false
  }
  assert.equal(solid,false)
  assert.ok(!events.includes('kick')&&!events.includes('trick')&&!m.wallKick)
  assert.ok(m.vel.length()<15&&m.mode==='fall')
})
