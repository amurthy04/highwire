import {Vector3} from 'three'
import {raycast,roofAt} from '../motion/geometry'
import type {MotionWorld,PointTarget,WallRelief} from '../motion'

const probe=new Vector3(),inside=new Vector3()

// The mantle query spans both hands. One pin may land on the lower
// course just beside the taller piece of coping under its neighbour.
function rim(patch:WallRelief){
  let hi=patch.lip(0),lo=0
  if(!hi||patch.at(0,hi-.001))return hi
  while(hi-lo>.001){
    const mid=.5*(hi+lo)
    if(patch.at(0,mid))lo=mid
    else hi=mid
  }
  return lo
}

/** Find space for the glued filaments on a narrow fin or a sill. A
 * projected strip can be only a few centimetres wide. March out from
 * the centre so we do not skip a gap and bind to the next strip. */
function reach(patch:WallRelief,depth:number,top:number,width:number,limit:number,lip:boolean){
  const supports=(s:number)=>{
    const x=width||s,y=width?s:0
    for(let i=-1;i<=1;i++){
      if(patch.at(i*x,top-y)<depth-.002)return false
      if(y&&!lip&&patch.at(i*x,top+y)<depth-.002)return false
    }
    return true
  }
  const step=limit/10
  for(let i=1;i<=10;i++)if(!supports(i*step)){
    let edge=(i-1)*step
    for(let s=step*.5;s>.001;s*=.5)if(supports(edge+s))edge+=s
    return Math.max(.002,edge)
  }
  return limit
}

/** The solver pins to the surveyed face. Only the final rendered chord
 * and adhesive fan follow its raised masonry and fading window profiles.
 * Never retain the city's shared scratch patch between reads. */
export class SilkContact {
  readonly point=new Vector3()
  private base=new Vector3()
  private normal=new Vector3()
  private lip=false
  private width=0
  private height=0
  private depth=0
  private offset=0
  private rise=0
  private range=0
  private elapsed=0
  private tracking=0

  constructor(private x:Vector3,private y:Vector3){}

  bind(world:MotionWorld|undefined,hook:Vector3,normal:Vector3,target:PointTarget|undefined){
    this.normal.set(0,0,0)
    if(!world||!world.relief&&!target?.normal)return
    this.lip=!!target&&!target.normal
    if(target?.normal){
      // A wall pull keeps the collision pins just outside the glass. Find
      // each actual face before measuring a sash or gluing the central cord.
      inside.copy(hook).addScaledVector(normal,-.06)
      const hit=raycast(world,hook,inside)
      if(hit?.building.id!==target.id||hit.normal.dot(normal)<.997)return
      this.base.copy(hit.point)
      this.normal.copy(hit.normal)
    }else if(target){
      if(target.kind!=='ledge'||!target.pin)return
      // Pull pins clear the rim for collision. Recover the actual face
      // just below each one, including the pitch of a surveyed roof.
      probe.copy(hook).y-=.28
      inside.subVectors(target.pos,target.pin).setY(0).setLength(.35).add(probe)
      const hit=raycast(world,probe,inside)
      if(hit?.building.id!==target.id||hit.normal.y!==0)return
      const top=roofAt(hit.building,hit.point.x,hit.point.z,.001)
      if(Math.abs(top-hook.y)>.27)return
      this.base.copy(hit.point).y=top
      this.normal.copy(hit.normal)
    }else{
      if(normal.y!==0||normal.lengthSq()<.99)return
      this.base.copy(hook)
      this.normal.copy(normal)
    }
    this.width=this.x.length()
    this.height=this.y.length()
    this.tracking=this.depth=this.rise=0
  }

  update(dt:number,world:MotionWorld|undefined,hook:Vector3,feet:Vector3,fresh:boolean){
    this.point.copy(this.normal.lengthSq()?this.base:hook)
    if(!world?.relief||!this.normal.lengthSq())return
    const range=feet.distanceTo(this.base)
    this.elapsed+=dt
    this.tracking-=dt
    // Query once for long shots. Revisit a close patch as the eye
    // approaches, tracking a changing extrusion until it has settled.
    const moving=!this.lip&&Math.abs(this.range-range)>1.2
    const changing=this.tracking>0||this.offset<this.depth
    if(fresh||range<76&&(changing||moving||this.elapsed>.2)){
      this.elapsed=0
      this.range=range
      const patch=world.relief(this.base,this.normal,0)
      this.rise=this.lip&&patch?rim(patch):0
      const top=this.rise?this.rise-.001:0
      const depth=patch?.at(0,top)??0
      if(!fresh&&Math.abs(this.depth-depth)>.0001)this.tracking=.09
      this.depth=depth
      const w=patch&&depth?reach(patch,depth,top,0,this.width,this.lip):this.width
      const h=patch&&depth?reach(patch,depth,top,w,this.height,this.lip):this.height
      // The return curl runs up to .31/4 of the opposite axis.
      this.x.setLength(this.lip?w:Math.min(w,12*h))
      this.y.setLength(this.lip?h:Math.min(h,12*w))
    }
    // Ease a late streamed projection out from behind its face. Retreat
    // with disappearing geometry immediately to avoid a floating tip.
    this.offset=fresh?this.depth:Math.min(this.depth,this.offset+dt*1.5)
    if(this.offset||this.lip){
      this.point.copy(this.base).addScaledVector(this.normal,this.offset+(this.lip?.003:0))
      this.point.y+=this.rise
    }
  }
}
