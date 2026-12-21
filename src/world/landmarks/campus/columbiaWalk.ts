import type {Road} from '../../../geo/types'
import {terrain} from '../../../terrain'

// Keep the street worker independent from the landmark renderer.
const x0=2014.275,z0=-6648.325,theta=28.9*Math.PI/180
const c=Math.cos(theta),s=Math.sin(theta)
export const LOW_STAIR={center:.215,begin:31.934,end:43.105,n:26,top:3.665}
// Half-width and limits in the library frame, paving subdivisions and tone.
export const LOW_PAVING=[
  [22,31.64,44,12,5,0],[26,44,48.94,16,3,0xaaa496],
  [23,48.94,62.55,18,9,0],[41.4,62.55,78.3,24,7,0],
  [41.4,78.3,82.02,24,3,0x9e978e]
]
export const LOW_GRADE=.124

export function onLowPlaza(x:number,z:number){
  // Reject non-campus queries before evaluating the rotated plan.
  if(x<1936||x>2036||z< -6635||z> -6550)return false
  const v=-s*(x-x0)+c*(z-z0)
  const u=Math.abs(c*(x-x0)+s*(z-z0))
  return LOW_PAVING.some(row=>v>=row[1]&&v<=row[2]&&u<=row[0])
}

const world=(u:number,v:number)=>[x0+c*u-s*v,z0+s*u+c*v]
const {begin,end,n,top,center}=LOW_STAIR
const [x1,z1]=world(center,end)

export function lowStepHeight(x:number,z:number){
  const t=(-s*(x-x0)+c*(z-z0)-begin)/(end-begin)
  if(t>=1)return terrain(x,z)+LOW_GRADE
  const base=terrain(x1,z1)+.135
  const high=terrain(x0,z0)+top
  return high-(high-base)*Math.max(0,Math.floor(t*n))/n
}

/** The centreline of these two mapped paths passes directly through Alma
 * Mater. Leave both external junctions alone, routing feet around the plinth. */
export function lowWalkPoints(road:Road) {
  if(road.id===1504591212){
    return [...world(2.63,51.90),...world(2.37,50.63),...world(1.65,49.69),
      ...world(.76,49.21),...road.points.slice(-2)]
  }
  if(road.id===1524911179){
    return [...road.points.slice(0,2),...world(2.36,53.25),...world(2.63,51.90)]
  }
  return road.points
}
