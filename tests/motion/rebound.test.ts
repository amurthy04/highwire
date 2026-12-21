import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {Motion,raycast,type MotionInput} from '../../src/motion'
import {findPull,pinPair,samplePull} from '../../src/motion/points'
import {standOff,wallPatch} from '../../src/motion/rebound'
import {city,block,north,still} from './fixtures'

const facade=block(727,-30,-54,60,14,182)
const w=city([facade])
const p=new Vector3(0,38,0),v=new Vector3(.67,-8,-21)
const rates=[24,30,60,120,144]
function down(m:Motion,input:Partial<MotionInput>={},hz=120) {
  m.update(1/hz,{forward:north,move:still,zip:false,...input})
}
function approach(hz:number,prime=false){
  const events:string[]=[]
  const m=new Motion(w,e=>events.push(e.type))
  m.teleport(p,north);m.setVelocity(v)
  down(m,{},hz)
  assert.equal(m.pointTarget?.kind,'wall')
  down(m,{zip:true},hz)
  assert.equal(m.mode,'zip')
  assert.equal(m.anchors.length,2)
  let last=10
  for(let i=0;i<hz*2&&m.mode==='zip';i++){
    assert.ok(!m.grounded&&m.pos.z>=-40+standOff-.0001)
    assert.ok(m.wallArrival!<last)
    last=m.wallArrival!
    down(m,{jump:prime&&m.pointWindow},hz)
  }
  assert.equal(String(m.mode),'plant')
  assert.equal(m.wallArrival,undefined)
  assert.ok(!m.grounded&&!m.clinging&&!m.anchors.length)
  assert.ok(m.pointPrimed===prime&&m.pointPerfect===prime)
  return {m,events}
}

test('A wall pull uses two visible anchors on a continuous patch with no residual speed through the glass',()=>{
  const path=findPull(w,p,v,false,north,0,undefined,north,true)!
  const t=path.target
  assert.equal(t.kind,'wall')
  assert.ok(t.normal!.z>.999)
  const [left,right]=pinPair(path)
  assert.ok(Math.abs(left.point.distanceTo(right.point)-.42)<1e-6)
  for(const line of [left,right]){
    assert.equal(raycast(w,p,line.point),null)
    const hit=raycast(w,line.point,line.point.clone().addScaledVector(north,.05))
    assert.equal(hit?.building.id,t.id)
  }
  const q=new Vector3()
  const h=.0001
  assert.ok(samplePull(path,path.duration-h,q).distanceTo(t.pos)/h<.04)
  const leftV=samplePull(path,path.flight-h,new Vector3()).sub(path.entry).multiplyScalar(-1/h)
  const rightV=samplePull(path,path.flight+h,new Vector3()).sub(path.entry).multiplyScalar(1/h)
  assert.ok(leftV.distanceTo(rightV)<.05)
  for(let i=0;i<=360;i++){
    samplePull(path,path.duration*i/360,q)
    assert.ok(q.z>=-40+standOff-.00001)
  }
})
test('Wall aiming cannot displace an ordinary ledge, climb a narrow pillar, sneak behind glass or hook the sky',()=>{
  const small=block(13,-6,-28,12,5,39)
  assert.equal(findPull(city([small,facade]),p,still,true,north,0,undefined,north,true)?.target.id,13)
  assert.equal(findPull(city(),p,still,false,north,0,undefined,north,true),undefined)
  for(const obstruction of [
    block(14,-.22,-30,.44,6,190),
    {...block(15,-7,-30,14,7,45),anchorable:false},
    block(16,-15,-20,30,4,40,38.87),
    {...block(17,-6,-19,12,4,121),pointKind:'fixture' as const}
  ]) {
    const near=[obstruction,facade]
    assert.equal(wallPatch(city(near),near,p,north,0,v,false),undefined)
  }
})
test('A buffered wall launch compresses, pushes away, carries speed up or sideways and releases the stance',()=>{
  for(const hz of rates)for(const x of [-1,0,1]){
    const {m,events}=approach(hz,true)
    const move=new Vector3(x,0,-1).normalize()
    const start=m.pos.clone()
    for(let i=0;i<hz*.18&&m.mode==='plant';i++)down(m,{move},hz)
    assert.equal(m.mode,'spring')
    assert.ok(m.wallExit&&m.wallExit.z>8&&m.wallExit.y>18)
    if(x)assert.ok(m.wallExit.x*x>15)
    assert.ok(m.pos.distanceTo(start)<.134)
    assert.ok(!m.anchors.length&&!m.grounded)
    for(let i=0;i<Math.ceil(.135*hz);i++)down(m,{move},hz)
    assert.ok(m.pos.y-start.y>2.1&&m.pos.z-start.z>1)
    assert.ok(m.vel.length()>47)
    for(let i=0;i<Math.ceil(.42*hz);i++)down(m,{},hz)
    assert.equal(String(m.mode),'fall')
    assert.ok(!m.wallExit)
    assert.deepEqual(events,['zip','plant','spring'])
  }
})
test('Waiting on a vertical plant stays fixed, with immediate handoff to a climb, grip, drop or charge',()=>{
  for(const hz of rates)for(const key of ['run','glide','dive','boost','jump']){
    const {m}=approach(hz)
    const start=m.pos.clone()
    for(let i=0;i<hz*.82;i++)down(m,{},hz)
    assert.ok(m.pos.equals(start)&&m.mode==='plant'&&!m.pointWindow)
    for(let i=0;i<.1*hz;i++)down(m,{move:key==='run'||key==='glide'?north:still,[key]:true},hz)
    if(key==='run'||key==='glide'){
      assert.equal(m.mode,'wallrun')
      assert.equal(m.clinging,key==='glide')
      assert.ok(m.pos.y>start.y)
    }else assert.equal(m.mode,key==='jump'?'spring':key==='dive'?'dive':'charge')
    assert.ok(m.pos.z>=-39.601)
  }
})
test('The building must still support the body at the catch and throughout a wall hold',()=>{
  for(const when of ['approach','touch','wait','kick']){
    let active=w
    const m=new Motion({...w,query:(x,z,r)=>active.query(x,z,r)})
    m.teleport(p,north);m.setVelocity(v)
    down(m,{zip:true})
    for(let i=0;i<240&&m.mode==='zip';i++){
      if(when==='approach'&&m.age>.28||when==='touch'&&m.wallArrival!<=1/120)break
      down(m)
    }
    assert.equal(m.mode,['wait','kick'].includes(when)?'plant':'zip')
    active=when==='touch'||when==='kick'?city([block(facade.id,-30,-54,60,13.55,182)]):city()
    const y=m.pos.y
    for(let i=0;i<22;i++)down(m,{jump:when==='kick'})
    assert.equal(m.mode,'fall')
    assert.ok(!m.anchors.length&&!m.pointPrimed&&!m.wallExit&&!m.grounded)
    if(when==='kick'||when==='wait')assert.ok(m.pos.y<y)
  }
})

test('An off-centre camera in a recessed tower still gives a buffered flip enough room to open',async()=>{
  const {reboundVelocity}=await import('../../src/motion/rebound')
  const {trickChoice}=await import('../../src/motion/tricks')
  const {sweep}=await import('../../src/motion/geometry')
  const normal=new Vector3(0,0,1),up=new Vector3(0,1,0)
  const origin=new Vector3(0,126,.407)
  for(const side of [-1,1]){
    // One end of the setback is sealed, with a projecting wing 16 m
    // ahead. The clear exit is on the other side of the neutral stick.
    const blocks=[
      block(10,-60,-16,120,16,260),
      block(11,side<0?-13:2,0,11,40,270),
      block(12,side<0?-8:-4,16,12,18,260)]
    const bay=city(blocks)
    const aim=new Vector3(side*.89,0,-.45).normalize()
    for(const height of [80,126,176])for(const speed of [43,60,73]){
      origin.y=height
      const trick=trickChoice({forward:aim,move:still},0)
      const exit=reboundVelocity(bay,origin,normal,aim,aim,speed,-.138,new Vector3(),trick)
      assert.ok(exit.x*side<0&&exit.z>0)
      assert.ok(Math.abs(exit.length()-speed)<1e-5)
      const start=origin.clone(),end=new Vector3()
      for(let i=1;i<=80;i++){
        const t=i/60
        end.copy(origin).addScaledVector(exit,t).addScaledVector(up,-4.905*t*t)
        assert.equal(sweep(blocks,start,end,t>.24?.765:.395,0,2.1),null)
        start.copy(end)
      }
    }
  }
})
