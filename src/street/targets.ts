import {Vector3} from 'three'
import type {GeoTile} from '../geo/types'
import type {PointTarget} from '../motion/types'
import {LAMP_HEAD,SIGNAL_HEAD} from './hardware'
import {LAMP,SIGNAL,type Site} from './sites'

/** Two signed tile coordinates and the original site index fit in 52
 * bits. Reserve the next bit to stay separate from rooftop hardware. */
export function siteIdBase(tile:GeoTile) {
  const cell=(tile.tx+32768)*65536+tile.tz+32768
  return -(2**52+cell*2**20)
}

/** Only poles submitted to the current fixture batches can be selected.
 * A head is a point on that mesh, with no collision volume around it. */
export class FixtureTargets {
  private ids=new WeakMap<Site,number>()
  private visible:Site[]=[]

  add(tile:GeoTile,sites:Site[]) {
    const base=siteIdBase(tile)
    for(let i=0;i<sites.length;i++){
      const s=sites[i]
      if(s.kind===LAMP||s.kind===SIGNAL)this.ids.set(s,base-i)
    }
  }

  remove(sites:Site[]) {
    for(const s of sites)this.ids.delete(s)
  }

  begin(){this.visible.length=0}
  show(site:Site){this.visible.push(site)}

  perches(x:number,z:number,radius:number):PointTarget[] {
    const result:PointTarget[]=[]
    if(radius<0||!Number.isFinite(x+z+radius))return result
    for(const site of this.visible){
      const id=this.ids.get(site)
      if(id==null)continue
      // Instance matrices rotate the horizontal arm around local +Y.
      // Range is measured at the landing surface, not the pole's base.
      const head=site.kind===LAMP?LAMP_HEAD:SIGNAL_HEAD
      const u=Math.cos(site.yaw),v=-Math.sin(site.yaw)
      const px=site.x+head.x*u,pz=site.z+head.x*v
      const d2=(px-x)**2+(pz-z)**2
      if(d2>radius*radius)continue
      result.push({id,kind:'rail',distance:Math.sqrt(d2),
        pos:new Vector3(px,site.y+head.y,pz),edge:new Vector3(u,0,v)})
    }
    return result
  }
}
