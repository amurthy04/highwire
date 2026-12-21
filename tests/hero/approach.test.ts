import {movement} from '../../src/hero/movement'
import {resetScratch} from '../../src/hero/pose'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {BufferGeometry,BufferAttribute,Group,MeshStandardMaterial,SkinnedMesh,Vector3} from 'three'
import {motion,suit,attribute,primitive} from './fixture'
import {Player} from '../../src/hero'
import {lipPrep,landingPrep,runningWall} from '../../src/hero/approach'
import type {MotionWorld} from '../../src/motion/types'

function actor(){
  const {skeleton,root}=suit()
  const parent=new Group()
  const g=new BufferGeometry()
  g.setAttribute('position',new BufferAttribute(attribute(primitive.attributes.POSITION),3))
  const mesh=new SkinnedMesh(g,new MeshStandardMaterial())
  mesh.name='SpiderSuit'
  mesh.bind(skeleton)
  parent.add(root,mesh)
  return new Player(parent)
}

const tower={id:7,points:[-10,-24,10,-24,10,0,-10,0],base:0,height:58}
const city:MotionWorld={floor:()=>12,query:()=>[tower],water:()=>false}

test('Dive opens before street and roof impact without a last-frame inversion',()=>{
  const hero=actor()
  try {
    const frame=hero.root.children[0]
    for(const z of [130,-5]) {
      const top=z>0?12:58
      const dt=1/60
      const s={...motion({mode:'dive',grounded:false,vel:new Vector3(0,-45,-10)}),world:city}
      let maxStep=0
      for(let i=40;i>=0;i--){
        s.pos.set(0,top+45*i*dt,z+10*i*dt)
        const before=frame.quaternion.clone()
        hero.update(dt,s)
        if(i<40)maxStep=Math.max(maxStep,frame.quaternion.angleTo(before))
        const vertical=new Vector3(0,1,0).applyQuaternion(frame.quaternion).y
        if(i===40)assert.ok(vertical<-.8)
        if(i===10)assert.ok(landingPrep(s)>.5)
        if(i<4)assert.ok(vertical>.98)
      }
      assert.ok(maxStep<.25,'rotation per frame '+maxStep)
      s.grounded=true;s.mode='land';s.vel.set(0,0,0);s.impact=45
      for(let i=0;i<6;i++){s.phase=i/14;hero.update(dt,s)}
      assert.ok(frame.position.y<.54)
    }
  } finally {hero.dispose()}
})

test('Anticipate the lip of the touched wall and carry through an interrupted vault',()=>{
  const hero=actor()
  try {
    const s={...motion({mode:'wallrun',grounded:false,vel:new Vector3(0,37,0)}),world:city}
    s.pos.set(0,48,.4)
    assert.equal(lipPrep(s),0)
    for(let i=17;i>0;i--) {
      s.pos.y=tower.height-i*37/60
      hero.update(1/60,s)
    }
    assert.ok(lipPrep(s)>.99)
    s.mode='vault'
    for(let i=0;i<2;i++){s.phase=i/22;hero.update(1/60,s)}
    s.mode='fall'
    const last=hero.wrist(-1,new Vector3())
    for(let i=0;i<8;i++){
      hero.update(1/60,s,{action:'kick',actionPhase:i/28})
      const now=hero.wrist(-1,new Vector3())
      assert.ok(last.distanceTo(now)<.35)
      last.copy(now)
    }
  }finally{hero.dispose()}
})

test('The dive recovers continuously at different gameplay frame rates',async()=>{
  const {Motion}=await import('../../src/motion/motion')
  for(const fps of [30,60,120]){
    const hero=actor(),m=new Motion(city)
    try {
      const dt=1/fps
      const input={forward:new Vector3(0,-.6,-.8),move:new Vector3(0,0,-1),dive:true}
      m.teleport(new Vector3(0,83,140),input.forward)
      m.setVelocity(new Vector3(0,-11,-37))
      hero.update(dt,m)
      const frame=hero.root.children[0]
      let maxSpeed=0,inverted=false,approach=Infinity
      for(let i=0;i<3*fps&&!m.grounded;i++){
        const prior=frame.quaternion.clone()
        m.update(dt,input)
        hero.update(dt,m)
        maxSpeed=Math.max(maxSpeed,prior.angleTo(frame.quaternion)/dt)
        const up=new Vector3(0,1,0).applyQuaternion(frame.quaternion).y
        if(up<-.7)inverted=true
        if(!m.grounded && m.pos.y<15)approach=Math.min(approach,up)
      }
      assert.ok(m.grounded && inverted)
      assert.ok(Number.isFinite(approach) && approach>.92,'vertical up at 3m '+approach)
      assert.ok(maxSpeed<15,'body angular speed '+maxSpeed+' at '+fps)
    } finally {hero.dispose()}
  }
})

test('A descending swing unfolds the leading leg even before the trailing grip joins',()=>{
  const {rig}=suit()
  const line={point:new Vector3(12,38,-59),age:0,side:1 as const,tension:.36,length:65,buildingId:3}
  const s=motion({mode:'swing',grounded:false,vel:new Vector3(0,-20,-30),anchors:[line]})
  let last=new Vector3(),sweep=0
  for(let i=0;i<=100;i++){
    resetScratch()
    s.age=line.age=.15+i/60
    movement(rig,s,{heading:0,stride:0,time:s.age,previousSide:1,bank:0})
    const ankle=rig.legs.get(1)!.end.position
    if(i){
      const step=last.distanceTo(ankle)
      assert.ok(step<.04)
      sweep+=step
    }
    last.copy(ankle)
  }
  assert.ok(sweep>.35,'leading leg travel '+sweep)
})

test('The winch curls into the loaded line and opens over approaching roofs',()=>{
  const hero=actor()
  try {
    const s={...motion({mode:'swing',grounded:false,pos:new Vector3(0,96,130),
      vel:new Vector3(0,-14,-28),anchors:[{
        point:new Vector3(18,146,112),length:55,buildingId:7,side:1,tension:.88,age:.9
      }]}),world:city,reelSpeed:0,invertReel:false}
    const frame=hero.root.children[0]
    const vertical=()=>new Vector3(0,1,0).applyQuaternion(frame.quaternion).y
    const grip=new Vector3(),last=new Vector3()
    hero.update(1/60,s)
    assert.ok(vertical()>.75)
    hero.wrist(1,last)
    s.reelSpeed=11
    for(let i=0;i<111;i++){
      hero.update(1/60,s)
      assert.ok(vertical()>.7,'ordinary reel should keep the shoulders above the hips')
    }
    s.invertReel=true
    hero.wrist(1,last)
    for(let i=0;i<48;i++) {
      const before=frame.quaternion.clone()
      hero.update(1/60,s)
      hero.wrist(1,grip)
      assert.ok(before.angleTo(frame.quaternion)<.2)
      assert.ok(grip.distanceTo(last)<.23,'grip jump '+grip.distanceTo(last))
      last.copy(grip)
    }
    assert.ok(vertical()<-.65)
    s.pos.set(0,19,130)
    s.anchors[0].point.y=69
    for(let i=0;i<30;i++)hero.update(1/60,s)
    assert.ok(vertical()>.75)
    s.pos.y=96
    s.anchors[0].point.y=146
    for(let i=0;i<40;i++)hero.update(1/60,s)
    assert.ok(vertical()<-.65)
    s.anchors=[]
    for(let i=0;i<32;i++){
      s.mode=i===0?'fall':'glide'
      const before=frame.quaternion.clone()
      hero.update(1/60,s)
      assert.ok(before.angleTo(frame.quaternion)<.24)
    }
  }finally{hero.dispose()}
})

test('The second travel update can acquire a guard without waiting for a simulation step',()=>{
  const hero=actor()
  try {
    const s=motion({age:0,vel:new Vector3(),grounded:true})
    const frame=hero.root.children[0]
    hero.update(.035,s,null)
    assert.ok(frame.position.y>.93)
    const left=hero.wrist(-1,new Vector3()),right=hero.wrist(1,new Vector3())
    assert.ok(right.z-left.z>.115)
    hero.update(.016,s,{action:null,actionPhase:0},undefined,new Vector3(1,3,-8))
    assert.ok(frame.position.y<.85)
    assert.ok(hero.wrist(-1,left).y>hero.wrist(1,right).y+.15)
  } finally {hero.dispose()}
})

test('An inverted release rolls off the line without snapping vertical or inheriting the tilt twice',()=>{
  for(const hz of [24,30,60,120])for(const axis of ['left','right','back','forward'] as const){
    const hero=actor()
    const frame=hero.root.children[0],dt=1/hz
    const line={point:new Vector3(18,146,112),length:60,buildingId:7,side:1 as const,tension:.88,age:.9}
    const s=motion({mode:'swing',grounded:false,pos:new Vector3(0,89,130),vel:new Vector3(0,-14,-28),
      reelSpeed:11,anchors:[line]})
    const up=()=>new Vector3(0,1,0).applyQuaternion(frame.quaternion).y
    try{
      for(let i=0;i<Math.round(hz*1.26);i++){
        s.invertReel=i>hz*.5;line.age+=dt;hero.update(dt,s)
      }
      assert.ok(up()<-.52)
      s.mode='trick';s.trickAxis=axis;s.invertReel=false;s.anchors=[]
      const roll=axis==='left'||axis==='right'
      s.trickForm=roll?'roll':'tuck'
      for(let k=0;k<2;k++){
        const duration=roll?.58:axis==='back'?.675:.641
        let speed=0
        for(let i=0;i<Math.ceil(hz*duration);i++){
          const before=frame.quaternion.clone()
          s.phase=i*dt/duration
          hero.update(dt,s)
          if(i*dt<.1) {
            speed=Math.max(speed,before.angleTo(frame.quaternion)*hz)
            if(k)assert.ok(up()>.84,'previous inversion returned in next trick')
          }
        }
        assert.ok(speed<12.5,'first tenth of a second '+speed+' rad/s at '+hz+' Hz')
        assert.ok(up()>.98,'rotation unfinished at chain boundary')
      }
    }finally{hero.dispose()}
  }
})

test('The last glancing landing stride finds the wall before the horizontal run resumes',()=>{
  const v=new Vector3(19,0,-3.63)
  const s={...motion({mode:'land',grounded:true,vel:v,forward:v.clone().normalize(),
    pos:new Vector3(-1.5,12,.78)}),world:city}
  const hold=runningWall(s)
  assert.ok(hold)
  assert.ok(Math.abs(hold.seconds-.38/3.63)<.0001)
  assert.ok(hold.normal.z>.9999)
  s.pos.z=1.56
  assert.equal(runningWall(s),undefined)
  s.pos.z=.78
  s.vel.z=3
  assert.equal(runningWall(s),undefined)
})
