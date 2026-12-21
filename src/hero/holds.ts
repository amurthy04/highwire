import type {WallRelief} from '../motion/types'
import {mix,smooth} from './pose'

/** Coordinates are relative to the current player position. A planted hand
 * stays on one material. During recovery, look along the whole next stride,
 * so fingers lift clear of a sill before travelling across it. */
export function holdDepth(face:WallRelief,x:number,y:number,hand:boolean,dx:number,dy:number,release:number) {
  const w=.082, h=hand?.125:.157
  // When reaching past the edge of a course the forearm passes below
  // the palm. Let the wrist bridge that return before aiming for glass.
  const depth=(x:number,y:number)=>{
    const d=face.at(x,y,w,h,.136)
    return hand?Math.max(d,.424*face.at(x,y-.226,.095,.079,.112)):d
  }
  if(release<=0)return depth(x,y)
  const travel=.944
  const across=smooth(0,1,release)
  const ax=x-dx*travel*across,ay=y-dy*travel*across
  const bx=ax+dx*travel,by=ay+dy*travel
  const start=depth(ax,ay),end=depth(bx,by)
  const sill=face.at((ax+bx)*.5,(ay+by)*.5,w+Math.abs(bx-ax)*.5+.04,h+Math.abs(by-ay)*.5,.094)
  return mix(mix(start,end,across),Math.max(sill,start,end),
    smooth(0,.407,release)*smooth(1,.59,release))
}
