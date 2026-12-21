import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Quaternion,Vector3} from 'three'
import {flightAnkles} from '../../src/hero/ankle'
import {BodyDynamics} from '../../src/hero/dynamics'
import {movement,type Clock} from '../../src/hero/movement'
import {SIDES,resetScratch,suffix,type Pose} from '../../src/hero/pose'
import {motion,suit} from './fixture'

const neutral=new Quaternion()
function checkBoots(p:Pose){
  for(const i of SIDES){
    const boot=p.legs.get(i)!.end
    const across=new Vector3(1,0,0).applyQuaternion(boot.local)
    const forward=new Vector3(0,0,-1).applyQuaternion(boot.local)
    assert.ok(boot.local.angleTo(neutral)<.98,'boot folded behind the shin')
    assert.ok(across.x>Math.cos(.34),'excessive rotation across the ankle')
    assert.ok(forward.y<Math.sin(.42)&&forward.y> -Math.sin(.94),'toe flexion')
    const toe=p.at('toe'+suffix(i))
    const expected=toe.node.position.clone().applyQuaternion(boot.rotation).add(boot.position)
    assert.ok(toe.position.distanceTo(expected)<1e-6)
  }
}

test('A rising swing and a power pull keep the boots aligned with the moving calves',()=>{
  const {rig}=suit()
  for(const side of SIDES)for(const pull of [false,true]){
    const line={point:new Vector3(13*side,42,0),age:0,length:43,tension:.91,side,buildingId:1}
    const s=motion({mode:'swing',grounded:false,anchors:[line]})
    const c:Clock={time:0,stride:0,bank:0,heading:0,previousSide:side,response:new BodyDynamics()}
    const old=new Quaternion()
    let travel=0
    for(let k=0;k<=282;k++){
      resetScratch()
      const t=c.time=line.age=s.age=k/120,angle=t-.97
      s.pos.set(0,41*(1-Math.cos(angle)),-41*Math.sin(angle))
      s.vel.set(0,41*Math.sin(angle),-41*Math.cos(angle))
      c.bank=s.roll=.32*side*Math.sin(2.3*t)
      if(pull){
        c.pullIntent=Math.min(1,t*2)
        c.curl=Math.max(0,Math.min(1,(t-.6)/.54,(1.98-t)/.53))
        c.reelKick=Math.max(0,Math.min(1,(t-1)/.48))
      }
      c.response!.advance(s,0,1/120,k===0)
      movement(rig,s,c)
      checkBoots(rig)
      const ankle=rig.legs.get(side)!.end.local
      if(k){
        const step=old.angleTo(ankle)
        assert.ok(step<.14,'boot snapped at '+t)
        travel+=step
      }
      old.copy(ankle)
    }
    assert.ok(travel>.6,'boot should flex through the kick')
  }
})

test('A pike points the toes past the ankles with the two shins nearly horizontal',()=>{
  const {rig}=suit()
  const s=motion({mode:'trick',grounded:false,trickForm:'pike',trickAxis:'forward',trickChain:2})
  for(let k=0;k<=120;k++){
    resetScratch()
    s.phase=k/120
    movement(rig,s,{time:k/120,stride:0,bank:0,heading:0,previousSide:1})
    checkBoots(rig)
    if(k>=36&&k<=72)for(const i of SIDES){
      const foot=rig.legs.get(i)!.end
      assert.ok(rig.at('toe'+suffix(i)).position.z<foot.position.z-.12)
    }
  }
})

test('The boot stays continuous on both sides of an ambiguous half turn',()=>{
  const {rig}=suit()
  const boot=rig.legs.get(1)!.end
  const axis=new Vector3(-.71,.27,.66).normalize()
  const previous=new Quaternion()
  for(let k=-40;k<=40;k++){
    resetScratch()
    boot.bend(new Quaternion().setFromAxisAngle(axis,Math.PI+k*.015))
    flightAnkles(rig)
    if(k> -40)assert.ok(boot.local.angleTo(previous)<.04)
    previous.copy(boot.local)
  }
})
