import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Quaternion,Triangle,Vector3} from 'three'
import {BodyDynamics} from '../../src/hero/dynamics'
import {movement,type Clock} from '../../src/hero/movement'
import {resetScratch,SIDES,suffix} from '../../src/hero/pose'
import {Wings} from '../../src/hero/wings'
import {Motion} from '../../src/motion'
import {motion,suit} from './fixture'
import {probe} from './player'

test('An unanchored glide sweeps both wings and extends the legs as speed builds',()=>{
  const world={floor:()=>0,query:()=>[],water:()=>false}
  const north=new Vector3(0,0,-1)
  for(const hz of [24,60,144]){
    const {joint,player}=probe(),s=new Motion(world)
    s.teleport(new Vector3(0,48,0),north)
    s.setVelocity(new Vector3(0,-3,-20))
    const shape=()=>{
      let sweep=0,knee=0
      for(const side of SIDES){
        const bone=(name:string)=>joint(name+suffix(side))
        sweep+=.5*(bone('wrist').z-bone('upperarm').z)
        const shin=bone('foot').sub(bone('lowerleg'))
        knee+=.5*shin.angleTo(bone('lowerleg').sub(bone('upperleg')))
      }
      return {sweep,knee,head:joint('head').y-joint('pelvis').y,
        width:joint('foot_R').distanceTo(joint('foot_L')),span:joint('wrist_R').distanceTo(joint('wrist_L'))}
    }
    const speeds=[110,133,157,176],poses:ReturnType<typeof shape>[]=[]
    try{
      for(let k=0;k<4*hz&&poses.length<speeds.length;k++){
        s.update(1/hz,{move:north,forward:north,swing:true})
        player.update(1/hz,s)
        if(s.mode==='glide'&&s.vel.length()*3.6>=speeds[poses.length])poses.push(shape())
      }
      assert.equal(poses.length,4)
      for(let k=1;k<poses.length;k++){
        assert.ok(poses[k].sweep>poses[k-1].sweep+.018)
        assert.ok(poses[k].width<poses[k-1].width-.04)
        assert.ok(poses[k].span>1.31)
      }
      assert.ok(poses[0].knee>poses[3].knee+.36)
      assert.ok(poses[0].head>poses[3].head+.04)
      assert.ok(poses[3].sweep>poses[0].sweep+.16)
    }finally{player.dispose()}
  }
})

test('Taking manual control after a rescue releases the chest before the boots',()=>{
  for(const hz of [24,60,144]){
    const {rig}=suit(),response=new BodyDynamics()
    const c:Clock={time:1,stride:0,bank:0,heading:0,previousSide:1,response}
    const s=motion({mode:'glide',age:1,grounded:false,vel:new Vector3(0,-6,-54),flare:1})
    const prior=new Map<string,Quaternion>()
    const samples:{wrist:number;heel:number}[]=[]
    for(let k=0;k<=hz/2;k++){
      resetScratch()
      s.age=c.time=1+k/hz
      if(k)s.flare=0
      response.advance(s,0,1/hz,k===0)
      movement(rig,s,c)
      for(const [name,j] of rig.joints){
        const last=prior.get(name)
        if(last){
          assert.ok(last.angleTo(j.local)*hz<6,name+' snapped at '+hz+' Hz')
          last.copy(j.local)
        }else prior.set(name,j.local.clone())
      }
      if(k===0||k===Math.round(.1*hz)||k===hz/2)samples.push({
        wrist:rig.arms.get(1)!.end.position.y,heel:rig.legs.get(1)!.end.position.x
      })
    }
    const [open,middle,fast]=samples
    assert.ok(open.wrist-fast.wrist>.2&&open.heel-fast.heel>.15)
    const arm=(open.wrist-middle.wrist)/(open.wrist-fast.wrist)
    const leg=(open.heel-middle.heel)/(open.heel-fast.heel)
    assert.ok(arm>leg+.15&&arm<.75)
  }
})

test('Steady flight corrects for changing air without cycling in a frozen scene',()=>{
  const {rig}=suit(),c:Clock={time:2,stride:0,bank:0,heading:0,previousSide:1}
  const s=motion({mode:'glide',grounded:false,vel:new Vector3(0,-3,-50)})
  const sample=()=>{
    resetScratch()
    movement(rig,s,c)
    return [rig.arms.get(1)!.end.position.z,rig.legs.get(1)!.end.position.z,rig.chest.rotation.y]
  }
  const start=sample()
  c.time=s.age=17
  assert.deepEqual(sample(),start)
  let last=start
  const range=start.map(()=>0)
  for(let k=1;k<=240;k++){
    s.pos.addScaledVector(s.vel,1/120)
    c.time=s.age=17+k/120
    const next=sample()
    next.forEach((value,i)=>{
      assert.ok(Math.abs(value-last[i])<.003)
      range[i]=Math.max(range[i],Math.abs(value-start[i]))
    })
    last=next
  }
  assert.ok(range[0]>.009&&range[1]>.021&&range[2]>.009)
})

test('Slow soaring and fast banks keep the silk open, eyes level and palms down',()=>{
  const {rig,root}=suit(),response=new BodyDynamics(),wings=new Wings()
  const tri=new Triangle(),normal=new Vector3(),neutral=new Quaternion()
  const s=motion({mode:'glide',grounded:false})
  try{
    for(const speed of [8,16,30,48,64,77])for(const side of SIDES){
      resetScratch()
      s.vel.set(0,-3,-speed)
      s.roll=.68*side
      response.advance(s,0,1/60,true)
      response.look=response.lag=response.twist=side
      movement(rig,s,{time:2,stride:0,heading:0,previousSide:side,bank:s.roll,response})
      const head=rig.orientation.clone().multiply(rig.head.rotation)
      assert.ok(Math.abs(new Vector3(0,1,0).applyQuaternion(head).x)<.23)
      assert.ok(side*new Vector3(0,0,-1).applyQuaternion(head).x>.15)
      for(const i of SIDES){
        const hand=rig.hands.get(i)!
        assert.ok(hand.dorsal.clone().applyQuaternion(hand.wrist.rotation).z>.8)
        assert.ok(rig.legs.get(i)!.end.local.angleTo(neutral)<.98)
      }
      rig.apply(1)
      root.updateMatrixWorld(true)
      wings.update(rig,true,.4,2,s.vel.length(),s.roll)
      const {index,attributes}=wings.mesh.geometry,areas=[0,0]
      for(let k=0;k<index!.count;k+=3){
        tri.a.fromBufferAttribute(attributes.position,index!.getX(k))
        tri.b.fromBufferAttribute(attributes.position,index!.getX(k+1))
        tri.c.fromBufferAttribute(attributes.position,index!.getX(k+2))
        assert.ok(tri.getNormal(normal).z>=0,'inverted silk at '+speed+' m/s')
        areas[k<index!.count/2?0:1]+=tri.getArea()
      }
      assert.ok(Math.min(...areas)>.12)
    }
  }finally{wings.dispose()}
})
