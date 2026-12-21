import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Line3,Quaternion,Vector3} from 'three'
import {Motion} from '../../src/motion'
import {pullRelease} from '../../src/motion/cast'
import {block,city,north,still} from '../motion/fixtures'
import {probe} from './player'

type Source='idle'|'perch'|'fall'|'swing'|'trick'|'dive'
const rates=[24,30,60,120,144]

function cast(source:Source,hz:number,id:number,high=false,fast=false,turn=0,follow=false){
  const floor=source==='idle'||source==='perch'
  const y=floor?0:52
  const distance=fast?76:high?48:56
  const height=high?y+(fast?42:32):fast?y+7:280
  const faces=[block(id,-56,-distance-12,112,12,height)]
  if(source==='swing')faces.push(block(90,-43,-105,25,139,196),block(91,18,-105,25,139,196))
  const m=new Motion(city(faces))
  const bearing=new Vector3(-Math.sin(turn),0,-Math.cos(turn))
  m.teleport(new Vector3(0,y,0),bearing,source==='perch')
  if(!floor)m.setVelocity(bearing.clone().multiplyScalar(fast?55:source==='swing'?28:18)
    .setY(source==='trick'?12:fast?-35:-16))
  const {player,mesh,joint}=probe()
  const fire=source==='trick'?.415:source==='swing'?.396:.321
  const shots=new Set<number>(),bonds=new Set<number>()
  const previous=mesh.skeleton.bones.map(()=>new Quaternion())
  const hands=new Map<number,{position:Vector3,velocity?:Vector3}>()
  let started=false
  try{
    for(let frame=0;frame<hz*3;frame++){
      const t=frame/hz,last=m.mode
      const slices=Math.ceil(120/hz)
      for(let i=0;i<slices;i++)m.update(1/(slices*hz),{forward:north,move:still,zip:t>=fire,
        swing:source==='swing'&&t<fire,trick:source==='trick'&&t<.05,dive:source==='dive'&&t<fire})
      player.update(1/hz,m)
      for(const [j,b] of mesh.skeleton.bones.entries()){
        if(m.mode==='zip')assert.ok(previous[j].angleTo(b.quaternion)<44/hz+.00001,b.name)
        previous[j].copy(b.quaternion)
      }
      if(m.mode!=='zip'){
        if(started)break
        continue
      }
      if(!started)assert.equal(last,source)
      started=true
      for(const line of m.anchors){
        const key=line.side>0?'_R':'_L'
        const wrist=joint('wrist'+key),shoulder=joint('upperarm'+key)
        if(hz>=120&&m.age<.14){
          // Check the hand's path relative to the moving body. A shoulder
          // can respect the joint speed limit yet stop in a single frame.
          const position=wrist.clone().sub(m.pos),prior=hands.get(line.side)
          const velocity=prior?position.clone().sub(prior.position).multiplyScalar(hz):undefined
          if(velocity&&prior?.velocity)
            assert.ok(velocity.distanceTo(prior.velocity)<12,source+' wrist at '+m.age)
          hands.set(line.side,{position,velocity})
        }
        if(line.age<line.windup!)continue
        const socket=player.wrist(line.side,new Vector3())
        if(!shots.has(line.side)){
          shots.add(line.side)
          // The actual cartridge is inset on the forearm. Sight it before
          // the fingers curl and the line transfers into the closed hand.
          const ray=socket.clone().sub(shoulder)
          assert.ok(ray.angleTo(line.point.clone().sub(socket))<.002,source+' at '+hz+' Hz')
          assert.ok(wrist.clone().sub(shoulder).angleTo(line.point.clone().sub(wrist))<.051)
          assert.ok(wrist.distanceTo(shoulder)>.50)
        }
        if(line.age>=line.flight!&&!bonds.has(line.side)){
          bonds.add(line.side)
          assert.ok(wrist.clone().sub(shoulder).angleTo(line.point.clone().sub(wrist))<.08)
        }
        if(follow&&m.phase<=pullRelease(line.age,m.phase,line.flight!)){
          const strand=new Line3(socket,line.point)
          for(const key of ['head','neck03','spine01','pelvis','lowerleg_L','lowerleg_R']){
            const p=joint(key)
            assert.ok(strand.closestPointToPoint(p,true,new Vector3()).distanceTo(p)>.155,key+' at '+m.age)
          }
        }
      }
      if(!follow&&bonds.size===2)break
    }
    assert.equal(shots.size,2)
    assert.equal(bonds.size,2)
  }finally{player.dispose()}
}

test('Both twin shots sight their own pin on the first visible frame across five source poses',()=>{
  for(const [index,hz] of rates.entries()){
    for(const source of ['idle','perch','fall','swing','trick'] as const)
      cast(source,hz,729+index%2,index%2===1)
  }
})

test('Both hands brake smoothly into the catch and the strands clear the turning body',()=>{
  // The right shoulder used to reverse its arc as the incoming swing
  // passed the half-turn boundary during the cast transition.
  cast('swing',120,729,false,true,0,true)
  cast('dive',144,730,true,true,0,true)
  cast('dive',30,729,false,true,1.56,true)
  cast('fall',60,730,false,true,2.95,true)
  cast('perch',24,729,true,false,2.95,true)
})

test('Jumping to shoot over a van loads both soles before driving one knee past the other',()=>{
  for(const [index,hz] of rates.entries()){
    const id=44+index%2
    const world=city([block(id,-18,-31,36,10,130)])
    world.obstacles=()=>[{kind:'vehicle',id:15,x:0,z:-3,dx:1,dz:0,base:0,height:2.24,
      halfLength:2.8,halfWidth:1.035,speed:0}]
    const m=new Motion(world)
    m.teleport(still,north)
    const {player,mesh,sample,joint}=probe(),skin=sample()
    let low=2,knee=0,grounded=false
    const axis=new Vector3(),q=new Quaternion()
    try{
      for(let k=0;k<hz*.78;k++){
        m.update(1/hz,{forward:north,move:still,zip:k/hz>=.5})
        player.update(1/hz,m)
        if(m.mode!=='zip')continue
        assert.ok(m.pointHop)
        low=Math.min(low,joint('pelvis').y)
        const split=joint('lowerleg_R').y-joint('lowerleg_L').y
        knee=Math.max(knee,id%2?-split:split)
        if(m.age<.074){
          skin.update()
          axis.set(0,1,0).applyQuaternion(mesh.getWorldQuaternion(q).invert())
          const sole=skin.supportAlong(axis)+mesh.getWorldPosition(new Vector3()).y
          assert.ok(sole>-.002)
          if(m.age<=.042){
            assert.ok(sole<.008)
            grounded=true
          }
        }
      }
      assert.ok(grounded&&low<.90&&low>.81)
      assert.ok(knee>.317)
    }finally{skin.depth.dispose();player.dispose()}
  }
})

test('A point-blank turn keeps both elbows and the rising knee behind a van until they clear its roof',()=>{
  for(const [hz,height,bearing] of [[120,1.45,1.52],[24,2.24,2.86],[144,3.14,2.86]]){
    const world=city([block(111,-18,-31,36,10,150)])
    world.obstacles=()=>[{kind:'vehicle',id:45,x:0,z:-1.485,dx:1,dz:0,base:0,height,
      halfLength:2.8,halfWidth:1.035,speed:0}]
    const m=new Motion(world)
    m.teleport(still,new Vector3(Math.sin(bearing),0,-Math.cos(bearing)))
    const {player,mesh,sample,joint}=probe(),skin=sample()
    const shots=new Set<number>()
    try{
      for(let i=-15;i<hz*.56;i++){
        m.update(1/hz,{forward:north,move:still,zip:i===0})
        player.update(1/hz,m)
        if(i<0)continue
        assert.ok(m.pointHop)
        skin.update()
        const inv=mesh.getWorldQuaternion(new Quaternion()).invert()
        const up=new Vector3(0,1,0).applyQuaternion(inv)
        const axis=new Vector3(0,0,1).applyQuaternion(inv)
        const origin=mesh.getWorldPosition(new Vector3())
        const shell=skin.supportAlong(axis,up,-origin.y,height-origin.y)
        assert.ok(origin.z+shell+.45>.014,'van overlap at '+m.age)
        for(const line of m.anchors){
          if(line.age<line.windup!||shots.has(line.side))continue
          shots.add(line.side)
          const socket=player.wrist(line.side,new Vector3())
          const arm=socket.clone().sub(joint(line.side===1?'upperarm_R':'upperarm_L'))
          assert.ok(arm.angleTo(line.point.clone().sub(socket))<.002)
          assert.ok(socket.y>height)
        }
      }
      assert.equal(shots.size,2)
    }finally{skin.depth.dispose();player.dispose()}
  }
})
