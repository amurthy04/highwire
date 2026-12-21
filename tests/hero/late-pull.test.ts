import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {Motion} from '../../src/motion'
import {block,city,still} from '../motion/fixtures'
import {probe} from './player'
import {InversionSignal} from '../../src/ui/guidance'

// A fast approach over the Financial District. The body accelerates
// upwards before the winch has even taken up all of the slack.
test('An assisted rising web completes a late pull and confirms the actual turn of the body',()=>{
  const forward=new Vector3(.26704,0,.96368).normalize()
  for(const hz of [24,30,60,120,144])for(const action of ['invert','release','pay','ordinary']){
    const m=new Motion(city()),signal=new InversionSignal()
    const {player,joint}=probe()
    try{
      m.teleport(new Vector3(-2487.28405,46.93019,4173.52627),new Vector3(.11168,0,.99374))
      m.setVelocity(new Vector3(9.13937,26.40914,53.36065))
      const line={buildingId:2139160620,point:new Vector3(-2495.16204,144.5099,4190.34597),
        side:-1 as const,age:1.3,windup:.114,flight:.28088,length:103.35915,tension:.0285,stretch:0}
      m.anchors.push(line)
      const dt=1/hz
      let exit=0,upside=0,young=false,loaded=false
      for(let i=0;i<2*hz;i++){
        const t=i*dt,cut=t>=.96
        m.update(dt,{forward,move:action==='pay'&&cut?forward.clone().negate():still,
          glide:true,swing:!cut||action!=='release',trick:t>=.4&&t<.5&&action!=='ordinary'})
        player.update(dt,m)
        if(m.anchors[0]!==line){exit=t;break}
        const text=signal.update(m,player.inversion,dt,'keyboard',player.inverted)
        const height=joint('head').y-joint('pelvis').y
        if(text.includes('Inverted pull')){
          assert.ok(height<-.05,'the HUD must wait for the mask to pass the pelvis')
          upside+=dt
        }else if(player.inversion>.32&&height>.05)young=true
        if(player.inversion>.96)loaded=true
        assert.ok(m.vel.dot(forward)>22,'no travel reversal')
      }
      if(action==='invert'){
        assert.ok(loaded&&young,'rise from an unfinished reach into the full pose')
        assert.ok(upside>.28&&upside<.46,'one visible inverted pull')
        assert.ok(exit>1.26&&exit<1.44)
      }else if(action==='ordinary'){
        assert.equal(upside,0)
        assert.ok(exit>.83&&exit<.94,'holding the winch alone preserves the normal tangent')
      }else assert.ok(exit>=.96-1e-6&&exit<=.96+dt,'releasing or paying out stops the extra hold')
    }finally{player.dispose()}
  }
})

test('A short Midtown swing has time to finish a loaded turn, but no late invitation',()=>{
  // A rider tapped T after reeling for .4 s. The ordinary release was
  // only .29 s away and the old forecast kept asking for another .72 s.
  const forward=new Vector3(-.47376,0,.88065).normalize()
  const right=new Vector3(forward.z,0,-forward.x)
  for(const hz of [24,30,60,120,144])for(const action of ['invert','ordinary','wall','steer','release']){
    const world=city(action==='wall'?[block(1,464,-247,11,3,86)]:[])
    const m=new Motion(world),{player}=probe()
    try{
      m.teleport(new Vector3(481.75822,48.99972,-270.07573),forward)
      m.setVelocity(new Vector3(-9.77326,-3.20134,17.86727))
      const line={point:new Vector3(475.545,79.24404,-267.44233),side:1 as const,
        length:29.7011,age:1.40833,stretch:.034367,tension:.40078,
        buildingId:2155811949,windup:.171,flight:.25345,carried:true}
      m.anchors.push(line)
      let exit=0,upside=0,invited=false
      for(let i=0;i<hz*1.3;i++){
        const t=i/hz,cut=t>=.72
        m.update(1/hz,{forward,move:action==='steer'&&cut?right:still,swing:true,
          glide:!cut||action!=='release',trick:action!=='ordinary'&&t>=.4&&t<.51})
        player.update(1/hz,m)
        if(m.anchors[0]!==line){exit=t;break}
        if(m.canInvert)invited=true
        if(t>.31)assert.ok(!m.canInvert,'too little time to respond to a new prompt')
        if(player.inverted)upside+=1/hz
        assert.ok(m.vel.dot(forward)>12,'keep travelling forward')
      }
      assert.ok(invited)
      assert.equal(m.trickChain,0)
      if(action==='invert'){
        assert.ok(upside>.18&&exit>.87&&exit<.97)
      }else if(action==='ordinary'){
        assert.ok(exit>.62&&exit<.71)
        assert.equal(upside,0)
      }else assert.ok(exit>=.69&&exit<=.72+1/hz,'a wall, turn or release takes priority')
    }finally{player.dispose()}
  }
})
