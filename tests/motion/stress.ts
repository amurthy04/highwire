import { Vector3 } from 'three'
import { Motion, raycast, surfaceHeight } from '../../src/motion'
import { baseOf } from '../../src/motion/roof'
import { roofAt } from '../../src/motion/geometry'
import { midtown } from './midtown'
import { still } from './fixtures'
import { CHEST } from '../../src/motion/cable'
const world=await midtown(true)
let seed=12322
function random() {
  seed=Math.imul(1664525,seed)+1013904223|0
  return (seed>>>0)/4294967296
}
const n=Number(process.argv[2]??60),seconds=Number(process.argv[3]??28)
const mode=process.argv[4]??'straight'
const episodes:{run:number;yaw:number;spawn:number[];why:string;value:number;hist:string[][]}[]=[]
let ticks=0,hitRoof=0,hitRim=0,blocked=0,cableSteps=0,clips=0,stuck=0,stalled=0,maxDy=0
let fsecs=0,totalMS=0,worstMS=0
const counts:Record<string,number>={}
let impulse:Record<string,number>={}
for(let run=0;run<n;run++){
  const x=random()*1200-400,z=random()*1200-400,high=surfaceHeight(world,x,z)
  const yaw=0.508+Math.floor(random()*4)*Math.PI/2+(random()-.5)*0.12
  let bearing=yaw
  const fwd=new Vector3(Math.sin(yaw),0,-Math.cos(yaw))
  const m=new Motion(world)
  const spawn=new Vector3(x,high,z)
  m.teleport(spawn,fwd,high>world.floor(x,z)+5)
  m.level=1+Math.floor(random()*4)
  let move=random()<.5?fwd:still
  let swing=true,glide=false,dive=false,boost=false,jump=false,evade=false,trick=false
  const hist:string[][]=[]
  let progress=0,restFrames=0
  let last=m.pos.clone()
  const save=(why:string,value:number)=>{
    if(!['step','roof','stall','stuck'].includes(why))return
    if(episodes.some(e=>e.run===run && e.why===why))return
    episodes.push({run,yaw,spawn:spawn.toArray(),why,value,hist:hist.slice(-8)})
  }
  for(let frame=0;frame<seconds*120;frame++) {
    const t=frame/120
    if(mode==='random' && !(frame%55)){
      bearing+=(random()-.5)*1.6
      fwd.set(Math.sin(bearing),0,-Math.cos(bearing))
      move=random()<.6?fwd:still
      swing=random()<.7;glide=random()<.22;dive=random()<.14;boost=random()<.13
      jump=random()<.16;evade=random()<.12;trick=random()<.23
    }
    if(mode==='follow') {
      fwd.lerp(m.forward,.022).normalize()
    }
    const pre=m.pos.clone(),vel=m.vel.clone(),old=m.mode
    const now=performance.now()
    m.update(1/120,{forward:fwd,move,swing,glide,dive,boost,jump,evade,trick})
    const ms=performance.now()-now
    totalMS+=ms;worstMS=Math.max(ms,worstMS)
    ticks++
    counts[m.mode]=(counts[m.mode]??0)+1
    if(!Number.isFinite(m.pos.length()+m.vel.length()+m.roll))throw new Error('non-finite')
    const step=pre.distanceTo(m.pos)
    const delta=vel.distanceTo(m.vel)
    impulse[m.mode]=Math.max(impulse[m.mode]??0,delta)
    hist.push([`t${t.toFixed(3)}`,old,'→',m.mode,
      ...m.pos.toArray().map(v=>v.toFixed(2)),
      'v',...m.vel.toArray().map(v=>v.toFixed(2)),
      's',step.toFixed(2)])
    if(hist.length>12)hist.shift()
    if(step>Math.max(vel.length(),m.vel.length())/120+0.52) {
      maxDy=Math.max(maxDy,step)
      clips++
      save('step',step)
    }
    if (m.vel.length()<1.8)restFrames++
    else restFrames=0
    if(restFrames>120) {
      stalled++
      save('stall',restFrames)
    }
    if(frame%180===0) {
      if(last.distanceTo(m.pos)<1 && frame>0){
        stuck++
        save('stuck',last.distanceTo(m.pos))
      }
      last.copy(m.pos)
    }
    const near=world.query(m.pos.x,m.pos.z,.4)
    for(const b of near) {
      if(b.height<=m.pos.y+.01||baseOf(b)>m.pos.y+1.84)continue
      const top=roofAt(b,m.pos.x,m.pos.z)
      const rim=roofAt(b,m.pos.x,m.pos.z,.398)
      if(top>m.pos.y+.01) {
        hitRoof++
        save('roof',top-m.pos.y)
      } else if(rim>m.pos.y+.05){
        hitRim++
        save('rim',rim-m.pos.y)
      }
    }
    if(m.anchors.length && frame%4===0) {
      const c=m.pos.clone();c.y+=CHEST
      const a=m.anchors[0]
      cableSteps++
      const visibility=raycast(world,c,a.point)
      if(visibility && visibility.t<0.985) {
        blocked++
        save('occlusion',1-visibility.t)
      }
    }
    if(Math.abs(m.pos.x-256)>1230||Math.abs(m.pos.z-256)>1230)break
  }
  progress=spawn.distanceTo(m.pos)
  if(progress/seconds<12) {
    fsecs++
    save('slow average',progress/seconds)
  }
}
console.log({n,mode,seconds,ticks,hitRoof,hitRim,blocked,cableSteps,clips,maxDy,stuck,stalled,fsecs,totalMS,worstMS,counts,impulse})
for(const e of episodes)console.log(JSON.stringify(e))
