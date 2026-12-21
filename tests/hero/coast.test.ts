import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Quaternion,Vector3} from 'three'
import {BodyDynamics} from '../../src/hero/dynamics'
import {movement,type Clock} from '../../src/hero/movement'
import {resetScratch,SIDES} from '../../src/hero/pose'
import {Motion} from '../../src/motion'
import {suit} from './fixture'
import {probe} from './player'

const water={floor:()=>0,water:()=>true,query:()=>[]}
const range=(a:number[])=>Math.max(...a)-Math.min(...a)

test('At cruising speed over water both wings change camber and the boots trail the shoulders',()=>{
  const heading=new Vector3(.938,0,-.346).normalize()
  for(const hz of [24,60,144]){
    const {player,joint}=probe(),s=new Motion(water)
    s.teleport(new Vector3(-4350,23,4500),heading)
    s.setVelocity(heading.clone().multiplyScalar(49))
    const advance=()=>s.update(1/hz,{move:heading,forward:heading,swing:true})
    const shoulder:number[]=[],roll:number[]=[],camber:number[]=[],boots:number[]=[],head:number[]=[]
    try{
      // Clear the deployment, acceleration and low-altitude recovery first.
      for(let k=0;k<7*hz;k++)advance()
      for(let k=0;k<5*hz;k++){
        advance()
        player.update(1/hz,s)
        if(k<hz)continue
        assert.equal(s.mode,'glide')
        assert.ok(Math.abs(s.vel.length()-49)<.001&&Math.abs(s.vel.y)<.001)
        const l=joint('wrist_L'),r=joint('wrist_R')
        const a=joint('upperarm_L').y,b=joint('upperarm_R').y
        assert.ok(l.distanceTo(r)>1.32)
        shoulder.push(a-b)
        roll.push(l.y-r.y)
        camber.push(.5*(l.y-a+r.y-b))
        boots.push(joint('foot_L').y-joint('foot_R').y)
        head.push(joint('head').y-joint('pelvis').y)
      }
      assert.ok(range(roll)>.17&&range(roll)<.46&&range(shoulder)>.062)
      assert.ok(range(camber)>.016&&range(head)>.037&&range(boots)>.092)
      for(let k=1;k<roll.length;k++)assert.ok(Math.abs(roll[k]-roll[k-1])*hz<.79)
      const delay=(boots.indexOf(Math.max(...boots))-shoulder.indexOf(Math.min(...shoulder)))/hz
      assert.ok(delay>.105&&delay<.36,'counterweight follows the shoulder at '+hz+' Hz')
    }finally{player.dispose()}
  }
})

test('On a high release the hands trade places once, the mask spots the descent and the heels float up last',()=>{
  const north=new Vector3(0,0,-1)
  for(const hz of [24,60,144])for(const side of SIDES){
    const {rig}=suit(),response=new BodyDynamics(),s=new Motion(water)
    const c:Clock={time:0,heading:0,stride:0,bank:0,previousSide:side,response,
      lastMove:'swing',lastLineSide:side,lastLineLoad:.56}
    s.teleport(new Vector3(0,85,0),north)
    s.setVelocity(new Vector3(0,46,-13))
    const height=(name:string)=>rig.at(name).position.clone().applyQuaternion(rig.orientation).y
    const tilt=(q:Quaternion)=>-north.clone().applyQuaternion(q).applyQuaternion(rig.orientation).y
    const prior=new Map<string,Quaternion>()
    let hand=0,exchanges=0
    const at=(vertical:number)=>{
      while(s.vel.y>vertical&&c.time<6){
        s.update(1/hz,{move:north,forward:north})
        resetScratch()
        response.advance(s,0,1/hz,c.time===0)
        c.time+=1/hz
        movement(rig,s,c)
        if(s.vel.y>30)continue
        const next=side*(height('wrist_R')-height('wrist_L'))
        if(hand*next<0)exchanges++
        hand=next
        for(const [name,j] of rig.joints){
          const last=prior.get(name)
          if(last){
            assert.ok(last.angleTo(j.local)*hz<4,name+' snapped on the ascent')
            last.copy(j.local)
          }else prior.set(name,j.local.clone())
        }
      }
      assert.ok(s.vel.y<=vertical)
      assert.equal(s.mode,'fall')
      return {hand,knee:side*(height('lowerleg_R')-height('lowerleg_L')),
        heels:.5*(height('foot_L')+height('foot_R')),eyes:tilt(rig.head.rotation),chest:tilt(rig.chest.rotation)}
    }
    const rise=at(29),reach=at(11),look=at(4),apex=at(0),fall=at(-2)
    assert.equal(exchanges,1)
    assert.ok(rise.hand<-.48&&rise.knee>.17&&rise.eyes<-.08)
    assert.ok(reach.hand>.42&&reach.knee<-.05&&reach.eyes>reach.chest+.07)
    assert.ok(look.eyes>fall.eyes+.05&&apex.chest>look.chest+.068)
    assert.ok(apex.heels>reach.heels+.14&&fall.heels>apex.heels+.008)
  }
})
