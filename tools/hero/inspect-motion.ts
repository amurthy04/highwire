import { Vector3, Quaternion } from 'three'
import { motion, suit } from '../../tests/hero/fixture'
import { movement } from '../../src/hero/movement'
import { action } from '../../src/hero/action'
import { resetScratch, PI } from '../../src/hero/pose'
import type { MotionMode } from '../../src/motion/types'
import type { HeroCombat } from '../../src/hero/types'

const {rig:p}=suit()
const samples=240
function test(mode:MotionMode,overlay:HeroCombat['action']=null,hand:-1|1=1) {
  const prior=new Map<string,Quaternion>()
  const max=new Map<string,{step:number,t:number}>()
  for(let k=0;k<=samples;k++){
    const t=k/samples
    resetScratch()
    const state=motion({mode,age:t*1.6,phase:t,vel:new Vector3(0,25*Math.sin((t-.5)*PI),-32),roll:.34*Math.sin(PI*t*2)})
    if(mode==='swing')state.anchors=[{point:new Vector3(hand*11,31,-44+t*64),side:hand,age:t*1.6,buildingId:1,length:40,tension:Math.min(1,2*t)}]
    const clock={time:t*7,stride:t,heading:0,bank:state.roll,previousSide:hand}
    if(overlay)action(p,state,clock,{action:overlay,actionPhase:t})
    else movement(p,state,clock)
    for(const [key,j] of p.joints){
      const q=prior.get(key)
      if(q){
        const step=q.angleTo(j.local)*180/PI
        if(step>(max.get(key)?.step??0))max.set(key,{step,t})
        q.copy(j.local)
      }else prior.set(key,j.local.clone())
    }
  }
  const issues=[...max].sort((a,b)=>b[1].step-a[1].step).slice(0,5)
  console.log((overlay??mode).padEnd(10),issues.map(([s,{step,t}])=>s+' '+step.toFixed(1)+'°@'+t.toFixed(3)).join('   '))
}
for(const mode of ['perch','idle','run','jump','fall','swing','glide','charge','burst','dive','wallrun','evade','trick','land','vault','skim'] as MotionMode[])test(mode)
for(const kind of ['punchL','punchR','kick','uppercut','slam','snare','surge','dodge','hurt','down','block','wave','selfie'] as HeroCombat['action'][])test('idle',kind)
