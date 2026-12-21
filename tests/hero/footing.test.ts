import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {Motion} from '../../src/motion'
import {Footing} from '../../src/hero/footing'
import {movement} from '../../src/hero/movement'
import {resetScratch} from '../../src/hero/pose'
import {motion} from './fixture'
import {makeProbe} from './skin'
import {city,north} from '../motion/fixtures'
import {ChaseCamera} from '../../src/engine/camera'

const rates=[24,30,60,120,144]
test('A single street riser never kicks a walking player into flight or pops the camera',()=>{
  for(const hz of rates)for(const dir of [-1,1])for(const walk of [true,false]){
    const world=city()
    world.floor=(_x,z)=>dir*z>0?.138:0
    const m=new Motion(world), c=new ChaseCamera(world)
    m.teleport(new Vector3(0,world.floor(0,1),1),north)
    c.resize(1280,720)
    c.reset(m)
    const neutral=city()
    neutral.floor=()=>world.floor(0,1)
    const flat=new Motion(neutral),baseline=new ChaseCamera(neutral)
    flat.teleport(m.pos,north)
    baseline.resize(1280,720)
    baseline.reset(flat)
    let frames=0
    for(let k=0;k<hz*1.05;k++){
      const z=m.pos.z
      m.update(1/hz,{forward:north,move:north,walk})
      c.update(1/hz,m)
      flat.update(1/hz,{forward:north,move:north,walk})
      baseline.update(1/hz,flat)
      if(z>0&&m.pos.z<=0){
        const offset=Math.abs(c.lens.position.y-baseline.lens.position.y)
        assert.ok(offset<.138*(1-Math.exp(-15/hz))+.001,'camera step '+offset+' at '+hz+' Hz')
        frames++
      }
      assert.ok(m.grounded&&m.mode!=='land'&&m.mode!=='fall',hz+' Hz '+m.mode+' at '+m.pos.z)
      assert.equal(m.pos.y,world.floor(m.pos.x,m.pos.z))
    }
    assert.equal(frames,1)
  }
})

test('Left and right boots find separate support while standing across a kerb',()=>{
  const {rig,update,groups,transform}=makeProbe(),world=city()
  for(const dir of [-1,1])for(const yaw of [0,-1.51,.42,2.61]){
    const s=Object.assign(motion({vel:new Vector3()}),{world})
    const footing=new Footing(),cs=Math.cos(yaw),sn=Math.sin(yaw)
    world.floor=(x,z)=>(x*cs+z*sn)*dir>0?.138:0
    for(let t=0;t<4;t+=.31){
      resetScratch()
      movement(rig,s,{time:t,heading:yaw,stride:0,bank:0,previousSide:1,footing:footing.update(s,yaw,.31,t===0)})
      update()
      for(const g of groups.slice(0,2)){
        const gap=g.reduce((h,i)=>{
          const {x,y,z}=transform(i)
          return Math.min(h,y-world.floor(cs*x-sn*z,sn*x+cs*z))
        },Infinity)
        assert.ok(Math.abs(gap)<.004,'gap '+gap)
      }
    }
  }
})
test('The pelvis rides across a riser smoothly, with no effect on roof poses',()=>{
  const world=city()
  for(const dir of [-1,1])for(const hz of rates)for(const speed of [1.82,10.5]){
    const s=Object.assign(motion({mode:'run',vel:new Vector3(0,0,-speed)}),{world})
    const footing=new Footing()
    world.floor=(_x,z)=>z*dir>0?.138:0
    let prev:number|undefined
    for(let k=0;k<hz*1.2;k++){
      const z=1.05-k*speed/hz
      s.pos.set(0,world.floor(0,z),z)
      const frame=footing.update(s,0,1/hz,k===0)!
      const pelvis=frame.lift+s.pos.y
      if(prev!=null)assert.ok(Math.abs(pelvis-prev)*hz<2.05)
      prev=pelvis
    }
    assert.ok(Math.abs(footing.lift)<.002)
    s.pos.y+=8
    assert.equal(footing.update(s,0,1/hz,false),undefined)
  }
})
