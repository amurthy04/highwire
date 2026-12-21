import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Line3,Quaternion,Vector3} from 'three'
import {movement,type Clock} from '../../src/hero/movement'
import {gripContact,resetScratch,SIDES,suffix,type Side} from '../../src/hero/pose'
import {Motion} from '../../src/motion'
import {castTime} from '../../src/motion/cast'
import {TRANSFER_REACH,TRANSFER_OVERLAP} from '../../src/motion/transfer'
import {avenue,north} from '../motion/fixtures'
import {motion,suit} from './fixture'
import {probe} from './player'

const rates=[24,30,60,120,144]

test('The free wrist sights its own facade before launch while the first glove holds the old web',()=>{
  // An early request comes from a trailing arm. The late request starts
  // with both hands stacked and the first hook already passing overhead.
  const sides=new Set<number>()
  for(const hz of rates)for(const late of [false,true]){
    const m=new Motion(avenue(late?48:36,late?210:149,22))
    m.teleport(late?new Vector3(2,96,0):new Vector3(0,37,0),north)
    m.setVelocity(late?new Vector3(0,-42,-45):new Vector3(0,-9,-30))
    const {player,joint}=probe()
    const dt=1/hz,steps=Math.ceil(120/hz),start=Math.ceil((late?1.7:.1)*hz)
    const last=new Map<string,Vector3>()
    let casting:Side|undefined,paid=0,both=0,finish=0,ready=false
    const palm=(i:Side)=>joint('finger3-1'+suffix(i)).lerp(joint('finger3-2'+suffix(i)),gripContact)
    const check=(key:string,value:Vector3,limit:number)=>{
      const prev=last.get(key),local=value.clone().sub(m.pos)
      if(prev&&casting)assert.ok(local.distanceTo(prev)<limit*dt,key+' jumped at '+hz+' Hz')
      last.set(key,local)
    }
    try{
      for(let k=0;k<=start+1.32*hz;k++){
        for(let n=0;n<steps;n++)m.update(dt/steps,{move:north,forward:north,swing:true,switchWeb:k===start})
        player.update(dt,m)
        const [old,next]=m.anchors
        for(const i of SIDES){
          check('foot'+i,joint('foot'+suffix(i)),8.1)
          check('hand'+i,joint('wrist'+suffix(i)),10.5)
          check('origin'+i,player.wrist(i,new Vector3()),13)
        }
        if(!next){
          if(!casting)continue
          assert.equal(old.side,casting)
          assert.ok(player.wrist(casting,new Vector3()).distanceTo(palm(casting))<1e-5)
          if(!finish)assert.ok(player.poseTiming.handover!<.12)
          finish+=dt
          if(finish>.32)break
          continue
        }
        casting=next.side
        sides.add(casting)
        assert.equal(player.poseTiming.handover,0,'neither hand stacks during the switch')
        const anchor=player.wrist(old.side,new Vector3())
        if(old.age>old.flight!+.11)assert.ok(anchor.distanceTo(palm(old.side))<1e-5)
        const socket=player.wrist(casting,new Vector3())
        const hand=suffix(casting)
        const shoulder=joint('upperarm'+hand),wrist=joint('wrist'+hand)
        const arm=wrist.clone().sub(shoulder),forearm=wrist.clone().sub(joint('lowerarm'+hand))
        const ray=next.point.clone().sub(socket)
        if(next.age>=next.windup!-.018&&next.age<=next.flight!){
          // The emitter is inset from the wrist axis. Both it and the
          // elbow need to be up before the first visible strand.
          assert.ok(socket.clone().sub(shoulder).angleTo(ray)<.002)
          assert.ok(arm.angleTo(ray)<.05&&forearm.angleTo(ray)<.23&&arm.length()>.51)
          assert.ok(wrist.y>shoulder.y+.18)
          const curl=(digit:number)=>{
            const key='finger'+digit+'-',mid=joint(key+'2'+hand)
            return joint(key+'1'+hand).sub(mid).angleTo(mid.sub(joint(key+'3'+hand)))
          }
          assert.ok(curl(3)>1.14&&curl(4)>1.14&&curl(2)<.12&&curl(5)<.12)
          if(next.age<next.windup!)ready=true
          else paid+=dt
        }
        if(next.age>=next.flight!+.105){
          assert.ok(socket.distanceTo(palm(casting))<1e-5)
          assert.ok(forearm.angleTo(ray)<.01)
          assert.ok(anchor.distanceTo(socket)>.54)
          both+=dt
        }
        if(next.age>=next.windup!){
          const mask=joint('head')
          for(const [hand,pin] of [[socket,next.point],[anchor,old.point]]){
            const strand=new Line3(hand,pin)
            assert.ok(strand.closestPointToPoint(mask,true,new Vector3()).distanceTo(mask)>.20)
          }
          const support=joint('wrist'+suffix(old.side)).sub(joint('lowerarm'+suffix(old.side)))
          assert.ok(support.angleTo(old.point.clone().sub(anchor))<.012)
        }
      }
      assert.ok((ready||hz<60)&&paid>.073&&both>.061&&finish>.30,JSON.stringify({hz,ready,paid,both,finish}))
    }finally{player.dispose()}
  }
  assert.equal(sides.size,2)
})

test('The ribs turn through the cast before the opposite knee opens and the new leg drives through',()=>{
  const {rig:p}=suit()
  for(const side of SIDES)for(const hz of rates){
    const other:Side=side===1?-1:1
    const old={side:other,point:new Vector3(other*35,54,16),length:66,age:1.59,buildingId:1,tension:.74}
    const next={side,point:new Vector3(side*15,61,-57),length:85,age:0,buildingId:2,tension:0,
      windup:TRANSFER_REACH,flight:TRANSFER_REACH+castTime(85)}
    const s=motion({mode:'swing',grounded:false,anchors:[old,next]})
    const c:Clock={time:0,stride:0,heading:0,bank:.21*side,previousSide:other}
    const prior=new Map<string,Quaternion>()
    const chest=new Quaternion(),hips=new Quaternion()
    const at=(key:string,i:Side)=>p.at(key+suffix(i)).position.clone().applyQuaternion(p.orientation)
    let reach=false,kick=false
    for(let k=0;k/hz<next.flight+TRANSFER_OVERLAP;k++){
      const t=k/hz
      resetScratch()
      s.pos.set(0,12*t-5*t*t,-29*t)
      s.vel.set(0,12-10*t,-29)
      s.age=old.age=1.59+t
      c.time=next.age=t
      next.tension=.76*Math.max(0,(t-next.flight)/TRANSFER_OVERLAP)
      movement(p,s,c)
      for(const [key,j] of p.joints){
        if(k)assert.ok(prior.get(key)!.angleTo(j.local)<20.4/hz,key+' at '+t)
        prior.set(key,j.local.clone())
      }
      const stance=at('foot',side).sub(at('foot',other))
      const knee=at('lowerleg',side).y-at('lowerleg',other).y
      assert.ok(stance.length()>.39)
      // A large bend hidden in depth reads as a straight leg. Measure
      // the silhouette from a slightly elevated camera behind the suit.
      const view=new Vector3(0,.27,1).normalize()
      let silhouette=0
      for(const i of SIDES){
        const leg=p.legs.get(i)!,arm=p.arms.get(i)!
        const bend=leg.lower.position.clone().sub(leg.upper.position)
          .angleTo(leg.end.position.clone().sub(leg.lower.position))
        const forearm=arm.end.position.clone().sub(arm.lower.position)
        const glove=p.hands.get(i)!.forward.clone().applyQuaternion(arm.end.rotation)
        assert.ok(bend>.52&&bend<2&&leg.end.local.angleTo(new Quaternion())<1)
        assert.ok(forearm.angleTo(glove)<.68)
        const point=(key:string)=>at(key,i).projectOnPlane(view)
        const chord=new Line3(point('upperleg'),point('foot')),front=point('lowerleg')
        silhouette=Math.max(silhouette,chord.closestPointToPoint(front,true,new Vector3()).distanceTo(front))
      }
      if(t>=next.windup)assert.ok(silhouette>.19,'both knees straight in projection at '+t)
      if(t<.117){
        chest.multiplyQuaternions(p.orientation,p.chest.rotation)
        hips.multiplyQuaternions(p.orientation,p.pelvis.rotation)
      }else if(!reach&&t>=next.windup){
        const turn=chest.angleTo(p.orientation.clone().multiply(p.chest.rotation))
        const follow=hips.angleTo(p.orientation.clone().multiply(p.pelvis.rotation))
        assert.ok(turn>.78&&follow>.16&&turn>follow+.37)
        assert.ok(knee<-.21&&stance.z>.58)
        assert.equal(c.lastLineSide,other)
        reach=true
      }else if(t>=next.flight+.158){
        assert.ok(knee>.19&&stance.z<-.37)
        assert.equal(c.lastLineSide,side)
        kick=true
      }
    }
    assert.ok(reach&&kick)
  }
})

test('Losing either support retains the other grip, including a shot still on its way to the building',()=>{
  for(const hz of rates)for(const cut of [.125,.339,.512]){
    const {player,joint}=probe()
    const old={side:-1 as const,point:new Vector3(-22,47,-8),length:56,age:1.6,buildingId:16,tension:.8,flight:.24}
    const next={side:1 as const,point:new Vector3(18,59,-71),length:94,age:0,buildingId:11,tension:0,
      flight:TRANSFER_REACH+castTime(94),windup:TRANSFER_REACH}
    const kept=cut===.339?next:old
    const s=motion({mode:'swing',grounded:false,vel:new Vector3(0,-8,-35)})
    const last=new Map<string,Vector3>()
    let caught=0
    try{
      for(let k=-5;k<hz*(cut+.34);k++){
        const t=k/hz
        s.pos.copy(s.vel).multiplyScalar(t)
        s.anchors=t<0?[old]:t<cut?[old,next]:[kept]
        next.age=t
        s.age=old.age=1.6+t
        next.tension=Math.min(.74,Math.max(0,(t-next.flight)*4))
        player.update(1/hz,s,null,.41*t)
        for(const i of SIDES){
          const hand=suffix(i)
          for(const part of ['foot','wrist','lowerarm']){
            const point=joint(part+hand).sub(s.pos)
            if(last.has(part+hand))assert.ok(point.distanceTo(last.get(part+hand)!)<11/hz,part+' jumped at '+t)
            last.set(part+hand,point)
          }
        }
        if(t<cut)continue
        const origin=player.wrist(kept.side,new Vector3()),key=suffix(kept.side)
        if(kept.age<kept.flight){
          const aim=kept.point.clone().sub(origin)
          assert.ok(origin.sub(joint('upperarm'+key)).angleTo(aim)<.002)
        }
        if(kept.age>=kept.flight+.105){
          const palm=joint('finger3-1'+key).lerp(joint('finger3-2'+key),gripContact)
          assert.ok(palm.distanceTo(origin)<1e-5)
          caught+=1/hz
        }
      }
      assert.ok(caught>.065)
    }finally{player.dispose()}
  }
})
