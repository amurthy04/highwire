import { Vector3 } from 'three'
import { mkdir, writeFile } from 'node:fs/promises'
import { Motion, raycast, surfaceHeight } from '../../src/motion'
import { roofAt } from '../../src/motion/geometry'
import { midtown } from './midtown'
import { still } from './fixtures'
const world=await midtown()
console.log('Buildings',world.buildings.length,'elevation',world.floor(0,0))
const cases=[
  ['NE_SW',-0.484,0.875],
  ['SW_NE',0.484,-0.875],
  ['NW_SE',0.875,0.484],
] as const
const round=(n:number,d=1)=>Number(n.toFixed(d))
interface Candidate {
  id:number
  dir:string
  pos:Vector3
  aim:Vector3
  offset:number
  distance:number
  clear:number
  visible:number
  score:number
  play?:ReturnType<typeof evaluate>
}
function openness(pos:Vector3, aim:Vector3) {
  let good=0
  for(const d of [6,14,23,34,50,72,96,121,160,200]) {
    const {x,z}=pos.clone().addScaledVector(aim,d)
    const height=surfaceHeight(world,x,z)
    good+=height<pos.y-55 ? 1 : height<pos.y-16 ? 0.6 : height<pos.y ? 0.1 : -0.5
  }
  return good
}
function evaluate(pos:Vector3,aim:Vector3) {
  let attach=0,first=15,walls=0,land=0,sim=0
  let sw=0,maxLateral=0,speed=0,time=0,minHeight=Infinity,maxHeight=-Infinity
  const m=new Motion(world,e=>{
    if (e.type==='attach') { attach++; first=Math.min(first,sim) }
    if (e.type==='wallrun') walls++
    if (e.type==='land') land++
  })
  m.teleport(pos,aim,true)
  const input={move:still,forward:aim,swing:true}
  let slow=0
  for(let i=0;i<60*13;i++){
    sim=i/60
    m.update(1/60,input)
    if (m.mode==='swing')sw++
    if (m.mode==='wallrun')time++
    const delta=m.pos.clone().sub(pos)
    maxLateral=Math.max(maxLateral,Math.abs(delta.x*aim.z-delta.z*aim.x))
    minHeight=Math.min(minHeight,m.pos.y)
    maxHeight=Math.max(maxHeight,m.pos.y)
    speed+=m.vel.length()
    if(sim>1 && m.vel.length()<8)slow++
  }
  const along=m.pos.clone().sub(pos).dot(aim)
  return {attach,first:round(first,2),walls,land,sw:Math.round(sw/7.8),
    up:round(time/60),lateral:round(maxLateral),minY:round(minHeight),
    maxY:round(maxHeight),along:round(along),speed:round(speed/780),slow}
}
const results:Candidate[]=[]
for(const [dir,xx,zz] of cases) {
  const options:Candidate[]=[]
  const base=new Vector3(xx,0,zz).normalize()
  for(const b of world.buildings) {
    const h=b.height
    if(h<85 || h>174)continue
    const p=b.points, end=b.holes?.[0] ? b.holes[0]*2 : p.length
    for(let i=0,j=end-2;i<end;j=i,i+=2) {
      const ex=p[i]-p[j],ez=p[i+1]-p[j+1],len=Math.hypot(ex,ez)
      if(len<2.2)continue
      const normal=new Vector3(ez/len,0,-ex/len)
      if(normal.dot(base)<-0.25)continue
      const n=Math.max(1,Math.ceil(len/4))
      for(let k=0;k<n;k++) {
        const u=(k+0.5)/n
        const pos=new Vector3(p[j]+u*ex,0,p[j+1]+u*ez).addScaledVector(normal,-0.18)
        const radius=pos.length()
        if(radius<400||radius>750||pos.dot(base)>-310)continue
        const offset=pos.x*zz-pos.z*xx
        if(Math.abs(offset)<35 || Math.abs(offset)>340)continue
        if(dir==='NE_SW' && (pos.x<0||pos.z>0)) continue
        if(dir==='SW_NE' && (pos.x>0||pos.z<0)) continue
        if(dir==='NW_SE' && (pos.x>0||pos.z>0)) continue
        pos.y=roofAt(b,pos.x,pos.z)
        if(pos.y<85 || Math.abs(pos.y-h)>0.5 || surfaceHeight(world,pos.x,pos.z,Infinity,0.42)>pos.y+0.04)continue
        const out=pos.clone().addScaledVector(normal,1.6)
        if(surfaceHeight(world,out.x,out.z)>pos.y-14)continue
        const chest=pos.clone().add(new Vector3(0,1.45,0))
        let visible=0
        for(const altitude of [415,313,225,145,100]){
          const target=new Vector3(-3,altitude+world.floor(0,0),-3)
          const hit=raycast(world,chest,target)
          if(!hit || hit.point.distanceTo(target)<90)visible++
          else break
        }
        if(visible<2)continue
        for(const angle of [0,-0.04,0.04,-0.08,0.08,-0.13,0.13,-0.185,0.185]) {
          const aim=new Vector3(xx*Math.cos(angle)-zz*Math.sin(angle),0,xx*Math.sin(angle)+zz*Math.cos(angle)).normalize()
          const lateral=Math.abs(pos.x*aim.z-pos.z*aim.x)
          if(lateral<145 || lateral>238 || aim.dot(normal)<-0.04)continue
          const rear=chest.clone().addScaledVector(aim,-9.5)
          rear.y+=1.5
          if (raycast(world,chest,rear,0.35))continue
          if (raycast(world,chest,chest.clone().addScaledVector(aim,28),0.3))continue
          const clear=openness(pos,aim)
          if(clear<3.5)continue
          options.push({dir,id:b.id,pos,aim,offset:round(lateral),distance:round(radius),
            clear:round(clear),visible,
            score:visible*5+clear*1.3 -Math.abs(radius-540)/120 -Math.abs(lateral-195)/30})
        }
      }
    }
  }
  options.sort((a,b)=>b.score-a.score)
  const batch:Candidate[]=[]
  for(const c of options) {
    if(batch.some(o=>o.pos.distanceTo(c.pos)<4 && o.aim.dot(c.aim)>0.996))continue
    const t=evaluate(c.pos,c.aim)
    c.play=t
    c.score=round(c.score + t.attach*1.8 - t.first*2.4 - t.walls*2 - t.land*3 - t.up*2 + t.sw/5
      -t.lateral*0.04 - t.slow*0.025 + Math.min(6,t.along/85))
    batch.push(c)
    if(batch.length>=130)break
  }
  batch.sort((a,b)=>b.score-a.score)
  const chosen:Candidate[]=[]
  for(const c of batch) {
    if(chosen.some(k=>k.pos.distanceTo(c.pos)<30))continue
    chosen.push(c)
    if(chosen.length>=6)break
  }
  results.push(...batch)
  console.log(dir,'eligible',options.length,'batch',batch.length)
  for(const c of chosen) {
    console.log('id',c.id,'pos',c.pos.toArray().map(x=>round(x,3)).join(', '),'forward',c.aim.toArray().map(x=>round(x,6)).join(', '),'offset',c.offset,'distance',c.distance,'visibility',c.visible,'score',c.score,JSON.stringify(c.play))
  }
}
await mkdir('work/motion',{recursive:true})
await writeFile('work/motion/candidates.json',JSON.stringify(results,null,1))
