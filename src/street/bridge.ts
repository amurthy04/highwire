import type { Road } from '../geo/types'
import { BRIDGES, alongSpan, approachBents, mainBridge, mainBridgeTrail, suspensionAnchorage } from '../bridges'
import { terrain } from '../terrain'
import type { RoadCell } from './network'

/** Surface in world metres. Kept in one place for both physics and the road meshes. */
export function deckHeight(x: number, z: number, road: Road): number {
  const y = terrain(x, z)
  if (road.bridge) {
    const p=road.points,n=p.length
    if (road.kind==='trail') {
      const walk=mainBridgeTrail(x,z)
      if(walk)return Math.max(y+.39,walk)
    }
    return Math.max(y+.39, mainBridge(x,z,p[n-2]-p[0],p[n-1]-p[1]))
  }
  return y + (road.kind === 'trail' ? .028 : .04)
}

/** Only the ground-reaching columns obstruct street furniture. Keep the
 * middle of a portal and the spaces beneath elevated lanes available. */
export function bridgeColumns(cell:RoadCell) {
  const columns:{x:number;z:number;ux:number;uz:number;top:number;depth:number;width:number}[]=[]
  // Include verge offsets, signal arms and footings across a tile seam.
  const reach=cell.tile.size*.5+64
  for(const b of BRIDGES) {
    if(Math.abs(b.x-cell.x)>reach+b.length*.5||Math.abs(b.z-cell.z)>reach+b.length*.5)continue
    const pairs=Array.from(approachBents(b))
    if(b.kind!=='arch'&&b.kind!=='cantilever')pairs.push(suspensionAnchorage(b,-1),suspensionAnchorage(b,1))
    for(const p of pairs)for(const side of [-1,1]){
      const {x,z}=alongSpan(b,p.u,side*p.offset)
      if(Math.abs(x-cell.x)>reach||Math.abs(z-cell.z)>reach)continue
      columns.push({x,z,ux:b.ux,uz:b.uz,top:p.top,depth:p.depth*.5,width:p.width*.5})
    }
  }
  if(!columns.length)return
  return (x:number,y:number,z:number,r:number,armX=0,armZ=0,lift=0)=>{
    for(const p of columns){
      if(y>=p.top)continue
      // Project the post-to-head segment into the pier's frame. Check both
      // rectangle axes and the arm normal so diagonal near misses stay clear.
      const t=y+lift<p.top ? .5 : 0
      const du=t*(armX*p.ux+armZ*p.uz),dv=t*(armZ*p.ux-armX*p.uz)
      const u=(x-p.x)*p.ux+(z-p.z)*p.uz+du,v=(z-p.z)*p.ux-(x-p.x)*p.uz+dv
      const a=p.depth+r,b=p.width+r
      if(Math.abs(u)<=a+Math.abs(du)&&Math.abs(v)<=b+Math.abs(dv)&&
          Math.abs(u*dv-v*du)<=a*Math.abs(dv)+b*Math.abs(du))return true
    }
    return false
  }
}
