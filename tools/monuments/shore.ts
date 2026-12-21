import { readFile } from 'node:fs/promises'
import { loadTile } from '../../src/geo'
import { loadTerrain,terrain } from '../../src/terrain'
import { origin } from '../../src/world/landmarks/harbor/plan'
import type { Harbor } from '../../src/world/landmarks/harbor/plan'
import type { Stage,Point } from './stage'

/** Extract the actual island seawalls, dropping artificial tile boundaries.
 * Sample the same elevation surface that positions the water in the runtime. */
export async function shore(stage:Stage,name:Harbor) {
  if(!stage.near)return
  const restore=globalThis.fetch
  globalThis.fetch=async path=>new Response(await readFile('public'+path))
  try{
    const o=origin[name],angle=o.angle*Math.PI/180
    await loadTerrain(o.x,o.z)
    const y=terrain(o.x,o.z)
    const c=Math.cos(angle),s=Math.sin(angle)
    const wall=stage.layer('ramparts'),alloy=stage.layer('alloy'),light=stage.layer('light')
    const liberty=name==='liberty'
    const cells=liberty?[[-11,12],[-10,12]]:[[-10,10],[-9,10],[-10,11],[-9,11]]
    let count=0
    for(const [tx,tz]of cells) {
      const tile=await loadTile(tx,tz)
      for(const area of tile.areas){
        if(area.kind!=='water')continue
        const p=area.points
        for(let i=0,j=p.length-2;i<p.length;j=i,i+=2){
          const x0=p[j],x1=p[i],z0=p[j+1],z1=p[i+1]
          if((x0===x1&&x0%tile.size===0)||(z0===z1&&z0%tile.size===0))continue
          if(!liberty&&(Math.min(x0,x1)< -4900||Math.max(x0,x1)> -4300))continue
          const len=Math.hypot(x0-x1,z0-z1)
          if(len<.21||len>245)continue
          const n=Math.ceil(len/11)
          const at=(t:number,h=.484):Point=>{
            const x=x0+(x1-x0)*t,z=z0+(z1-z0)*t
            return [(x-o.x)*c+(z-o.z)*s,terrain(x,z)-y+h,(z-o.z)*c-(x-o.x)*s]
          }
          for(let k=0;k<n;k++){
            const a=k/n,b=(k+1)/n,mid=at((a+b)/2)
            if(liberty&&mid[0]<-108&&Math.abs(mid[2]+176.44)<10.4)continue
            if(!liberty&&Math.abs(mid[0])<43&&mid[2]>20&&mid[2]<128)continue
            wall.face(at(a,-1.4),at(b,-1.4),at(b),0x827867,at(a))
            wall.beam(at(a,.432),at(b,.432),.47,0xc3b79e)
            if(len/n<1.24)continue
            for(const h of [.945,1.372])alloy.beam(at(a,h),at(b,h),.064,0x434641)
            const posts=Math.max(1,Math.ceil(len/n/2.84))
            for(let j=0;j<posts;j++) {
              const t=a+(b-a)*j/posts
              alloy.beam(at(t,.67),at(t,1.39),.069,0x41443d)
            }
            if(count++%4===0){
              alloy.beam(at(a,.38),at(a,3.72),.104,0x363932)
              alloy.beam(at(a,3.79),at(a,3.91),.43,0x363932)
              light.beam(at(a,3.565),at(a,3.81),.26,0xffdaa0)
            }
          }
        }
      }
    }
  }finally{globalThis.fetch=restore}
}
