import {Vector3} from 'three'
import {CHEST} from '../motion/cable'
import type {MotionAnchor,MotionState} from '../motion/types'
import {mix,smooth,v} from './pose'

const duration=.115

/** A corner can take most of the free cable in a single physics step.
 * Follow the change from the last displayed support, even when a second
 * edge comes into view before the shoulders have caught up to the first. */
class Support {
  private line?:MotionAnchor
  private pivot?:Vector3
  private bends=0
  private time=duration
  private readonly from=new Vector3()
  private readonly point=new Vector3()
  private start=0
  private length=0
  private load?:MotionAnchor

  advance(line:MotionAnchor|undefined,pos:Vector3,dt:number,reset:boolean){
    this.load=undefined
    if(!line){this.line=undefined;return}
    const bends=line.bends?.length??0
    if(reset||this.line!==line||line.age<(line.flight??0))this.time=duration
    else if(bends!==this.bends||bends&&line.point!==this.pivot){
      this.from.copy(this.point)
      this.start=this.length
      this.time=0
    }
    this.line=line
    this.pivot=line.point
    this.bends=bends
    this.time+=dt
    if(this.time>=duration){
      this.point.copy(line.point)
      this.length=line.length
      return
    }
    // A linear blend of world points stays aimed at the distant hook
    // until the last instant. Weight by inverse distance to interpolate
    // unit directions and the reciprocal radius that drives swing speed.
    const chest=v().copy(pos)
    chest.y+=CHEST
    const a=this.from.distanceTo(chest),b=line.point.distanceTo(chest)
    const f=smooth(0,duration,this.time)
    const t=f*a/Math.max(.001,mix(b,a,f))
    this.point.lerpVectors(this.from,line.point,t)
    this.length=mix(this.start,line.length,t)
    this.load={...line,point:this.point,length:this.length}
  }

  read(line:MotionAnchor){return this.line===line&&this.load?this.load:line}
}

/** Track each grip through an exchange. The motion controller and the
 * rendered cable retain their exact pivots and the actual glove socket. */
export class CornerLoad {
  private readonly left=new Support()
  private readonly right=new Support()
  advance(s:MotionState,dt:number,reset:boolean){
    const a=s.mode==='swing'?s.anchors[0]:undefined,b=a?s.anchors[1]:undefined
    this.left.advance(a?.side===-1?a:b,s.pos,dt,reset)
    this.right.advance(a?.side===1?a:b,s.pos,dt,reset)
  }
  read(line:MotionAnchor){return (line.side===1?this.right:this.left).read(line)}
}
