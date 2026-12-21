import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Line3,Vector3} from 'three'
import {movement} from '../../src/hero/movement'
import {resetScratch,SIDES,suffix} from '../../src/hero/pose'
import {recoveryArc} from '../../src/hero/recovery'
import {city} from '../motion/fixtures'
import {motion,suit} from './fixture'
import {probe} from './player'

const rates=[24,30,60,120,144]

// Check the drawn pose after interpolation and the joint speed limit.
function clearance({mesh,joint}:ReturnType<typeof probe>,hz:number){
  const checks=SIDES.map(side=>{
    const point=(name:string)=>joint(name+suffix(side))
    const shoulder=mesh.skeleton.getBoneByName('upperarm'+suffix(side))!
    const prior=shoulder.quaternion.clone()
    return ()=>{
      const knee=point('lowerleg'),wrist=point('wrist')
      const thigh=new Line3(point('upperleg'),knee),shin=new Line3(knee,point('foot'))
      const out=new Vector3()
      const gap=(p:Vector3)=>Math.min(thigh.closestPointToPoint(p,true,out).distanceTo(p),
        shin.closestPointToPoint(p,true,out).distanceTo(p))
      assert.ok(prior.angleTo(shoulder.quaternion)*hz<20.401,'shoulder snapped at '+hz+' Hz')
      prior.copy(shoulder.quaternion)
      assert.ok(wrist.distanceTo(knee)>.13,'wrist met knee at '+hz+' Hz')
      const elbow=point('lowerarm')
      for(let n=0;n<=6;n++)assert.ok(gap(elbow.clone().lerp(wrist,n/6))>.12,'forearm met leg')
      for(let i=1;i<=5;i++)for(let j=1;j<=3;j++)
        assert.ok(gap(point('finger'+i+'-'+j))>.102,'finger met leg at '+hz+' Hz')
    }
  })
  return ()=>checks.forEach(check=>check())
}

test('A wall slide can gain or lose hand support while the boots absorb the landing',()=>{
  for(const hz of rates)for(const side of SIDES)for(const mode of ['release','catch','hold']){
    const actor=probe(),dt=1/hz
    const normal=new Vector3(0,0,1)
    const s={...motion({mode:'fall',grounded:false,braced:true,braceGap:.407,wallNormal:normal,
      pos:new Vector3(0,.24,.407),forward:new Vector3(-side,0,0),vel:new Vector3(-8.6*side,-39,0)}),world:city()}
    try{
      actor.player.update(dt,s)
      const check=clearance(actor,hz)
      s.grounded=true
      s.braced=false
      s.mode='land'
      s.pos.y=s.vel.y=0
      for(let i=1;i<=Math.ceil(.36*hz);i++){
        s.age=i*dt
        s.phase=Math.min(1,s.age/.36)
        const slide=mode==='release'?i===1:mode==='catch'?s.age>.05:true
        s.skid=slide?{normal,side,gap:.405,contact:1,speed:8.6}:undefined
        s.impact=slide?38.8:.16
        actor.player.update(dt,s)
        check()
      }
    }finally{actor.player.dispose()}
  }
})

test('The low glove rises outside the tucked knee when a vault finds a second wall',()=>{
  for(const hz of rates){
    const actor=probe(),dt=1/hz
    const s=motion({mode:'vault',grounded:false,phase:.208,vel:new Vector3(-1.4,16.2,.5)})
    try{
      actor.player.update(dt,s)
      const check=clearance(actor,hz)
      s.mode='wallrun'
      s.phase=0
      s.vel.set(.75,18.54,0)
      for(let i=1;i<=Math.ceil(.22*hz);i++){
        s.age=i*dt
        actor.player.update(dt,s)
        check()
      }
    }finally{actor.player.dispose()}
  }
})

test('An unobstructed step onto a wall keeps the original shoulder path',()=>{
  const {rig}=suit()
  const clock={time:0,stride:.2,heading:0,bank:0,previousSide:1 as const}
  resetScratch()
  movement(rig,motion({mode:'run'}),clock)
  rig.apply(1)
  rig.snapshot()
  movement(rig,motion({mode:'wallrun',grounded:false}),clock)
  for(const t of [.125,.25,.5,.75,.875,1]){
    rig.apply(t,Infinity,t,20.4,recoveryArc)
    for(const {upper} of rig.arms.values()){
      const expected=upper.from.clone().slerp(upper.local,t)
      assert.ok(upper.node.quaternion.angleTo(expected)<1e-6)
    }
  }
})
