import { clamp } from './math'
import type { RoadNode } from './network'

// Distances in metres from the crosswalk centre. Keep a level 1.34 m
// clear lane between the flared concrete sides. The warning plate and the
// sidewalk share these dimensions, including the 4 mm lip at street level.
export const RAMP_HALF=.67, RAMP_WING=1.44, RAMP_DEPTH=1.185, RAMP_DROP=.076
export const CROSSWALK_CENTER=1.87

function fits(a:RoadNode,b:RoadNode,width:number,center:number) {
  const length=b.s-a.s
  const lo=Math.max(0,center-RAMP_WING),hi=Math.min(length,center+RAMP_WING)
  if(a.from+lo<.08||b.to+length-hi<.08)return false
  // Only test the bend at the actual flares. A turn at the other end of a
  // long block need not cancel a crosswalk here. Reject either folded edge.
  const first=(a.dx*a.ox+a.dz*a.oz)*width
  const last=(a.dx*b.ox+a.dz*b.oz)*width
  const shear=(last-first)/length
  return Math.abs(shear)<.28&&Math.max(Math.abs(first+shear*lo),Math.abs(first+shear*hi))<=.37
}

/** A surveyed way may have extra collinear nodes between a stripe and its
 * flare. Validate the whole ramp before assigning each span its local part.
 * Its centre can then lie slightly outside this span. */
export function crossingCenters(a:RoadNode,b:RoadNode,curb:number,walk:number,nodes?:RoadNode[],index=0) {
  const stops:number[]=[]
  const length=b.s-a.s
  if(walk<1.7)return stops
  for(const center of [CROSSWALK_CENTER-a.from,length+b.to-CROSSWALK_CENTER]){
    if(center+RAMP_WING<=0||center-RAMP_WING>=length)continue
    if(stops.length&&center-stops[0]<RAMP_WING*2)continue
    if(!fits(a,b,curb+walk,center))continue
    if(center<RAMP_WING||center+RAMP_WING>length){
      const at=a.s+center
      if(!nodes||at<RAMP_WING||at+RAMP_WING>nodes[nodes.length-1].s)continue
      let valid=true
      for(let i=index-1;i>=0&&nodes[i+1].s>at-RAMP_WING;i--)
        if(!fits(nodes[i],nodes[i+1],curb+walk,at-nodes[i].s))valid=false
      for(let i=index+1;i<nodes.length-1&&nodes[i].s<at+RAMP_WING;i++)
        if(!fits(nodes[i],nodes[i+1],curb+walk,at-nodes[i].s))valid=false
      if(!valid)continue
    }
    stops.push(center)
  }
  return stops
}

/** Invert the mitered edge interpolation used by the road builder. The
 * terrain clipper can insert a vertex anywhere on either side of the ramp. */
export function crossingDrop(a:RoadNode,b:RoadNode,curb:number,center:number,x:number,z:number){
  const dx=x-a.x,dz=z-a.z
  const across=dz*a.dx-dx*a.dz
  const depth=clamp(1-(Math.abs(across)-curb)/RAMP_DEPTH)
  if(!depth)return 0
  const first=across*(a.ox*a.dx+a.oz*a.dz),last=across*(b.ox*a.dx+b.oz*a.dz)
  const length=b.s-a.s
  const station=(dx*a.dx+dz*a.dz-first)*length/(length+last-first)
  return RAMP_DROP*depth*clamp((RAMP_WING-Math.abs(station-center))/(RAMP_WING-RAMP_HALF))
}
