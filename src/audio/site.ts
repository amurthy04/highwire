import { Vector3 } from 'three'
import type { GeoTile, RoadKind } from '../geo/types'
import { inPolygon } from '../street/math'
import type { SoundFrame } from './types'

const roadNoise:Record<RoadKind,number>={
  motorway:1,trunk:.96,primary:.85,secondary:.71,tertiary:.54,
  residential:.29,service:.17,trail:0,rail:0,
}

function nearest(x:number,z:number,ax:number,az:number,bx:number,bz:number,out:Vector3) {
  const dx=bx-ax,dz=bz-az
  const t=Math.max(0,Math.min(1,((x-ax)*dx+(z-az)*dz)/Math.max(.0001,dx*dx+dz*dz)))
  out.x=ax+dx*t
  out.z=az+dz*t
  return (x-out.x)**2+(z-out.z)**2
}

/** Sample the detail tile at walking height. Polygon holes remain dry and
 * pavement takes precedence over soft park ground. Keep the entire query off
 * the audio hardware thread, and skip rescans for stationary listeners. */
export class Site {
  private tile?:GeoTile
  private readonly last=new Vector3(Infinity,0,0)
  private readonly nearest=new Vector3()
  private next=0
  readonly waterAt=new Vector3()
  readonly roadAt=new Vector3()
  readonly remoteAt=new Vector3()
  readonly heading=new Vector3()
  readonly treeAt=new Vector3()
  road=0
  water=0
  tree=false
  remote=false
  green=0
  loose=0

  update({tile,motion,ground}:SoundFrame,t:number) {
    const {x,z}=motion.pos
    const d2=(x-this.last.x)**2+(z-this.last.z)**2
    if(this.tile===tile&&(d2<.125||d2<64&&t<this.next))return
    this.tile=tile
    this.next=t+.155
    this.last.set(x,ground,z)
    this.road=this.water=this.green=this.loose=0
    this.tree=this.remote=false
    if(!tile)return
    const p=this.nearest
    let shore=62**2,trees=0,tree=33**2
    p.y=ground+.5
    for(let i=0;i<tile.trees.length;i+=2){
      const d=(tile.trees[i]-x)**2+(tile.trees[i+1]-z)**2
      if(d<26**2)trees++
      if(d>4**2&&d<tree){
        this.tree=true
        tree=d
        this.treeAt.set(tile.trees[i],ground+.38,tile.trees[i+1])
      }
    }
    this.green=Math.min(.48,trees*.055)
    for(const a of tile.areas){
      if(a.kind==='parking'||a.kind==='industrial')continue
      const points=a.points
      const inside=inPolygon(x,z,points,a.holes)
      if(a.kind!=='water'){
        if(inside){
          this.green=Math.max(this.green,a.kind==='woods'?1:a.kind==='park'?.85:a.kind==='sand'?.23:.72)
          this.loose=a.kind==='sand'?1:.83
        }
        continue
      }
      if(inside){
        this.water=1
        this.waterAt.set(x,ground,z)
        shore=0
      }
      if(!shore)continue
      const holes=a.holes??[]
      for(let k=0,start=0;k<=holes.length;k++){
        const end=k===holes.length?points.length:2*holes[k]
        for(let i=start,j=end-2;i<end;j=i,i+=2){
          const d=nearest(x,z,points[i],points[i+1],points[j],points[j+1],p)
          if(d>=shore)continue
          shore=d
          this.waterAt.copy(p)
          this.water=(1-Math.sqrt(d)/62)**2
        }
        start=end
      }
    }
    let remote=0
    for(const r of tile.roads){
      const points=r.points
      const power=roadNoise[r.kind]*(r.tunnel?.08:1)
      for(let i=2;i<points.length;i+=2) {
        const ax=points[i-2],az=points[i-1],bx=points[i],bz=points[i+1]
        const d2=nearest(x,z,ax,az,bx,bz,p)
        if((!r.tunnel||r.kind==='trail')&&d2<=(r.width*.5+.6)**2){
          this.loose=r.kind==='trail'?Math.min(this.loose,.62):0
        }
        if(!power||d2>134**2)continue
        const mx=(ax+bx)*.5,mz=(az+bz)*.5
        const dist=(mx-x)**2+(mz-z)**2
        if(power>remote&&dist>45**2&&dist<117**2&&!r.tunnel){
          this.remote=true
          remote=power
          this.remoteAt.set(mx,ground+1.5,mz)
          this.heading.set(bx-ax,0,bz-az).normalize()
        }
        const distance=Math.max(0,Math.sqrt(d2)-r.width*.5)
        const strength=power/(1+(distance/28)**1.7)
        if(strength<=this.road)continue
        this.road=strength
        this.roadAt.copy(p)
      }
    }
  }
}
