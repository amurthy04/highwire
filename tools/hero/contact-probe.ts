import {Vector3} from 'three'
import {motion} from '../../tests/hero/fixture'
import {makeProbe} from '../../tests/hero/skin'
import {resetScratch} from '../../src/hero/pose'
import {movement} from '../../src/hero/movement'
import type {MotionMode} from '../../src/motion/types'
const {rig,zones,groups,transform,minimumHeights,update}=makeProbe()
for(const mode of process.argv.slice(2) as MotionMode[]){
  const s=motion({mode,vel:new Vector3(0,0,-10.5),impact:23})
  console.log('zones',zones.join(' '))
  for(let step=0;step<=(mode==='idle'?0:12);step++){
    const t=step/12
    resetScratch();s.phase=t
    movement(rig,s,{time:t*9.7,stride:t,heading:0,bank:0,previousSide:1})
    update()
    const maxZ=Math.max(...groups[1].map(i=>{const pos=transform(i);return pos.z*.955+pos.x*.296}))
    console.log(mode,t.toFixed(2),minimumHeights().map(y=>y.toFixed(3)).join(' '),'back extremity',maxZ.toFixed(3))
  }
}
