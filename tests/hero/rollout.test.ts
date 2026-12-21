import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Line3,Quaternion,Vector3} from 'three'
import {movement,type Clock} from '../../src/hero/movement'
import {SIDES,type Side,resetScratch,suffix} from '../../src/hero/pose'
import {rollout} from '../../src/hero/rollout'
import {Motion} from '../../src/motion'
import {rollingSpeed} from '../../src/motion/rollout'
import {city} from '../motion/fixtures'
import {attribute,model,motion,primitive,suit} from './fixture'
import {probe} from './player'
import {makeProbe} from './skin'

function landing(side:Side,speed:number,impact:number,exit:number,duration:number){
  const c:Clock={time:0,stride:side===1?0:.5,heading:side*1.19,bank:0,previousSide:side}
  const forward=new Vector3(Math.sin(c.heading),0,-Math.cos(c.heading))
  const s=motion({mode:'land',impact,forward,vel:forward.clone().multiplyScalar(exit),
    rollout:{side,speed,exit,duration}})
  function sample(phase:number) {
    resetScratch()
    s.phase=phase
    s.age=c.time=duration*phase
  }
  return {s,c,sample}
}

test('The suit loads the boots, glove, rolling shoulder, back and opposite boot in order',()=>{
  const {rig,update,transform,palette}=makeProbe()
  // Use strongest bone influence to distinguish the two shoulders and
  // the mask from the sleeve as the whole torso turns through vertical.
  const joints=attribute(primitive.attributes.JOINTS_0)
  const bones=model.skins[0].joints.map(j=>model.nodes[j].name)
  const region=bones.map(name=>name.startsWith('spine')?'back':/^head|^neck/.test(name)?'mask':
    /^upperarm|^clavicle/.test(name)?'shoulder'+name.slice(-2):
    /^foot|^toe/.test(name)?'boot'+name.slice(-2):name)
  try{
    for(const side of SIDES){
      const run=side===-1
      const {s,c,sample}=run?landing(side,6,13,10.5,.62):landing(side,35,62,0,.5)
      const lead=suffix(side),other=suffix(side===1?-1:1)
      for(const t of [0,.09,.15,.166,.18,.202,.224,.24,.263,.284,.318,.34,.361,.404,.46,.49,.526,.568,.61,.72,.82,.901,1]){
        sample(t)
        rollout(rig,s,c)
        update()
        const min:Record<string,number>={}
        for(let i=0;i<joints.length;i+=4){
          const group=region[joints[i]]
          min[group]=Math.min(min[group]??Infinity,transform(i/4).y)
        }
        const floor=Math.min(...Object.values(min))
        assert.ok(floor>-.004&&floor<(t>.88?.046:.013),'support at '+t+' was '+floor)
        assert.ok(min.mask>.032,'neck or mask at '+t)
        if(t<.16)assert.ok(Math.max(min['boot'+lead],min['boot'+other])<.004)
        if(t>=.18&&t<=.224){
          for(let j=1;j<=5;j++)assert.ok(Math.abs(min['finger'+j+'-3'+other])<.0016,'pad '+j)
        }
        if(t>.26&&t<.32){
          assert.ok(min['shoulder'+lead]<.006)
          assert.ok(min['shoulder'+other]>.17)
          assert.ok(min['boot'+lead]>.29)
        }
        if(t>.35&&t<.47)assert.ok(min.back<.009)
        if(t>.50&&t<.57)assert.ok(min.pelvis<.006)
        if(t>.6&&t<.83)assert.ok(min['boot'+other]<.006)
        if(t===1){
          assert.ok(min['boot'+lead]<.006)
          assert.ok(run?min['boot'+other]>.32:min['boot'+other]<.006)
        }
      }
    }
  }finally{palette.depth.dispose()}
})

test('The supporting wrist stays on its mark while the hips move through it',()=>{
  const {rig}=suit()
  const up=new Vector3(0,1,0)
  for(const side of SIDES)for(const [speed,duration] of [[6,.62],[12,.61],[40,.46]]){
    const {s,c,sample}=landing(side,speed,32,10.5,duration)
    const local=(p:Vector3)=>p.clone().applyAxisAngle(up,-c.heading).add(s.pos)
    let pin:Vector3|undefined,prev=-Infinity
    for(let k=0;k<=10;k++){
      const t=.175+.005*k
      sample(t)
      if(k)s.pos.addScaledVector(s.forward,.005*duration*rollingSpeed(s.rollout!,t-.0025))
      rollout(rig,s,c)
      const wrist=rig.arms.get(side===1?-1:1)!.end.position
      const contact=local(wrist.clone().applyQuaternion(rig.orientation).add(rig.base))
      const hips=local(rig.base).dot(s.forward)
      pin??=contact
      assert.ok(hips>prev,'body stopped over the palm')
      assert.ok(Math.abs(contact.y-.112)<.001)
      // At very high speed a short skid is preferable to halting the body.
      assert.ok(contact.distanceTo(pin)<(speed>20?.135:.008),'slip at '+speed)
      prev=hips
    }
  }
})

test('The fastest roll stays inside shoulder, knee, digit and frame rates on either diagonal',()=>{
  const {rig}=suit(),identity=new Quaternion()
  for(const side of SIDES)for(const exit of [0,1.82,6,10.5]){
    const {s,c,sample}=landing(side,38,42,exit,.46)
    const previous=new Map<string,Quaternion>()
    const steps=120,dt=.46/steps
    let angle=0
    for(let j=0;j<=steps;j++){
      const t=j/steps
      sample(t)
      rollout(rig,s,c)
      const last=previous.get('frame')
      if(last){
        const step=last.angleTo(rig.orientation)
        assert.ok(step<=26*dt)
        angle+=step
      }
      previous.set('frame',rig.orientation.clone())
      for(const [name,bone] of rig.joints){
        const prev=previous.get(name)
        if(prev)assert.ok(prev.angleTo(bone.local)<=34*dt,name+' at '+t)
        if(/^(spine|neck)/.test(name))assert.ok(bone.local.angleTo(identity)<.54)
        previous.set(name,bone.local.clone())
      }
      if(t>.21&&t<.79){
        for(const i of SIDES){
          const leg=rig.legs.get(i)!,arm=rig.arms.get(i)!
          assert.ok(rig.head.position.distanceTo(leg.lower.position)>.216)
          const thigh=new Line3(leg.upper.position,leg.lower.position)
          const elbow=arm.lower.position
          assert.ok(thigh.closestPointToPoint(elbow,true,new Vector3()).distanceTo(elbow)>.14)
        }
      }
    }
    assert.ok(angle>6.1&&angle<6.6)
    if(exit===10.5){
      // Right and left recover on opposite halves of the existing stride.
      const {rig:run}=suit()
      movement(run,{...s,mode:'run',phase:0,rollout:undefined},c)
      for(const [name,bone] of rig.joints)assert.ok(bone.local.angleTo(run.at(name).local)<.14,name)
    }
  }
})

test('Impact deepens compression and steering leads the rise without moving the planted boot',()=>{
  const {rig}=suit()
  const {s,c,sample}=landing(1,16,13,10.5,.53)
  sample(.105)
  rollout(rig,s,c)
  const soft=rig.base.y
  sample(.105)
  s.impact=55
  rollout(rig,s,c)
  assert.ok(soft-rig.base.y>.04)

  const rise=(turn:number)=>{
    sample(.742)
    s.vel.copy(s.forward).applyAxisAngle(new Vector3(0,1,0),-turn).multiplyScalar(9)
    rollout(rig,s,c)
    const gaze=new Vector3(0,0,-1).applyQuaternion(rig.head.rotation).applyQuaternion(rig.orientation)
    const boot=rig.legs.get(-1)!.end.position.clone().applyQuaternion(rig.orientation).add(rig.base)
    return {gaze,boot}
  }
  const left=rise(-.54),right=rise(.54)
  assert.ok(right.gaze.x-left.gaze.x>.4)
  assert.ok(left.boot.distanceTo(right.boot)<.001)
})

test('A live drop rolls over the shoulder and recovers to running or a two-foot stop',()=>{
  for(const fps of [30,60,120])for(const coast of [false,true]){
    const {player,mesh,joint,sample}=probe(),skin=sample()
    const m=new Motion(city()),forward=new Vector3(.8,0,-.6)
    const move=coast?new Vector3():forward
    m.teleport(new Vector3(4,16,-6),forward)
    m.setVelocity(forward.clone().multiplyScalar(coast?31:15).setY(coast?-41:-23))
    let side:Side|undefined,inverted=false,stood=false
    try{
      for(let k=0;k<fps*2;k++){
        m.update(1/fps,{forward,move,dive:coast})
        player.update(1/fps,m)
        if(m.rollout){
          side??=m.rollout.side
          assert.equal(m.rollout.side,side)
          const up=new Vector3(0,1,0).applyQuaternion(mesh.getWorldQuaternion(new Quaternion()).invert())
          skin.update()
          const gap=skin.supportAlong(up)+mesh.getWorldPosition(new Vector3()).y-m.pos.y
          assert.ok(Math.abs(gap)<.005,'support plane at '+m.phase)
          if(m.phase>.251&&m.phase<.335){
            const shoulder=joint('upperarm'+suffix(side))
            assert.ok(shoulder.y-m.pos.y<.133)
            assert.ok(joint('head').y>shoulder.y+.021)
            assert.ok(joint('pelvis').y>shoulder.y+.39)
            inverted=true
          }
        }else if(side){
          const lead=joint('foot'+suffix(side)).y-m.pos.y
          const free=joint('foot'+suffix(side>0?-1:1)).y-m.pos.y
          assert.equal(m.mode,coast?'idle':'run')
          assert.ok(lead<.157&&(coast?free<.16:free>.36))
          stood=true
          break
        }
      }
      assert.ok(inverted&&stood)
    }finally{skin.depth.dispose();player.dispose()}
  }
})
