import {Vector3} from 'three'
import {raycast} from './geometry'
import {baseOf} from './roof'
import type {Hit,MotionAnchor,MotionWorld} from './types'

// The false contact tolerance is in metres, independent of cable length.
const skin=.036
function blocked(world:MotionWorld,from:Vector3,to:Vector3) {
  const hit=raycast(world,from,to)
  return hit && hit.point.distanceToSquared(to)>.0001 ? hit : null
}

/**
 * Wrap the first segment around a vertical corner or the eave of the hit
 * face. Unfold the two sides into a plane to obtain the shortest path's
 * contact height. This yields continuous tangent force as the edge appears.
 * The web sticks to the surface at that height until visibility returns.
 */
function contact(world:MotionWorld,from:Vector3,to:Vector3,hit:Hit,wrist=false,turns?:Vector3[]):Vector3|null {
  const b=hit.building,p=b.points,h=hit.point
  if((!wrist&&hit.normal.y<0) || hit.distance<(wrist?.01:.21))return null
  let nearest=Infinity,a=-1,c=-1,before=-1,after=-1,u=0,outward=1
  for(let first=0,ring=0;first<p.length;ring++){
    const end=b.holes?.[ring]!==undefined?b.holes[ring]*2:p.length
    let area=0
    for(let i=first,j=end-2;i<end;j=i,i+=2){
      const x=p[i]-p[j],z=p[i+1]-p[j+1],d=x*x+z*z
      area+=(p[j]-h.x)*z-(p[j+1]-h.z)*x
      if(d<1e-7)continue
      const t=Math.max(0,Math.min(1,((h.x-p[j])*x+(h.z-p[j+1])*z)/d))
      const error=(h.x-p[j]-t*x)**2+(h.z-p[j+1]-t*z)**2
      if(error>=nearest)continue
      nearest=error;a=j;c=i;u=t
      before=j===first?end-2:j-2
      after=i+2===end?first:i+2
    }
    // Authored parapets can be wound either way. The exposed side of
    // a hole faces into its ring, even when both rings wind alike.
    if(a>=first)outward=(area>0)===(ring===0)?1:-1
    first=end
  }
  if(a<0)return null
  let best:Vector3|null=null
  let cost=from.distanceTo(to)+1.2
  const offer=(q:Vector3)=>{
    const free=q.distanceTo(from),fixed=q.distanceTo(to)
    if(free<(wrist?.075:4.6) || fixed<(wrist?.04:.12) || free+fixed>=cost)return
    if(blocked(world,from,q))return
    const obstruction=blocked(world,q,to)
    // A glove can cross both corners of a long flat facade between two
    // frames. Try one more turn on the far side, never an unchecked leg.
    const far=obstruction&&turns?contact(world,q,to,obstruction,true):null
    if(obstruction&&!far)return
    const total=free+(far?q.distanceTo(far)+far.distanceTo(to):fixed)
    if(total>=cost)return
    cost=total
    best=q
    if(turns){
      turns[0]=q
      if(far)turns[1]=far
      turns.length=far?2:1
    }
  }
  const lip=(i:number)=>b.roofY?.[i/2]??b.height
  const corner=(i:number,j:number,k:number)=>{
    // Sum adjacent outward unit normals. A concave corner cannot carry
    // a taut exterior web.
    const ex=p[j]-p[i],ez=p[j+1]-p[i+1],fx=p[k]-p[j],fz=p[k+1]-p[j+1]
    if(outward*(ex*fz-ez*fx)<1e-7)return
    const e=Math.hypot(ex,ez),f=Math.hypot(fx,fz)
    const x=p[j]+outward*skin*(ez/e+fz/f),z=p[j+1]-outward*skin*(ex/e+fx/f)
    const left=Math.hypot(x-from.x,z-from.z),right=Math.hypot(x-to.x,z-to.z)
    const y=from.y+(to.y-from.y)*left/(left+right)
    if(y>lip(j)+skin || y<baseOf(b)+skin)return
    offer(new Vector3(x,y,z))
  }
  corner(before,a,c)
  corner(a,c,after)
  const dx=p[c]-p[a],dz=p[c+1]-p[a+1],n=Math.hypot(dx,dz)
  const top=lip(a)+u*(lip(c)-lip(a))
  // Elevated parapets can be wound in either direction. Keep their
  // contact on the side facing the hand, including an underside strike.
  const margin=wrist?(dz*(from.x-p[a])<dx*(from.z-p[a+1])?-skin:skin):outward*skin
  if(top<Math.max(from.y,to.y)+skin)offer(new Vector3(
    p[a]+u*dx+margin*dz/n,top+skin,p[a+1]+u*dz-margin*dx/n))
  return best
}

/** The outstretched hand can cross the sightline of a corner one frame
 * before the chest does. A short exposed turn here carries no body load
 * and must never change the length, pivot or timing of the physical web. */
export function wristTurns(world:MotionWorld,hand:Vector3,pivot:Vector3,turns:Vector3[]) {
  const hit=blocked(world,hand,pivot)
  return hit&&contact(world,hand,pivot,hit,true,turns)?turns.length:0
}

/** Test the finished step, including collision response. A forced detach is
 * safer than a rope passing through solid geometry if no corner is viable. */
export function routeCable(world:MotionWorld,chest:Vector3,line:MotionAnchor):boolean {
  const path=line.bends
  while(path?.length && !blocked(world,chest,path[0])) {
    const next=path.shift()!
    line.length+=line.point.distanceTo(next)
    line.point=next
  }
  const hit=blocked(world,chest,line.point)
  if(!hit)return true
  if((path?.length??0)>=2)return false
  const q=contact(world,chest,line.point,hit)
  if(!q)return false
  const remaining=line.length-line.point.distanceTo(q)
  if(remaining<4.5)return false
  ;(line.bends??=[]).unshift(line.point)
  line.point=q
  // Transfer cable from the moving segment to the fixed tail. A late
  // streamed corner can add a few cm of path, taken up by clutch slip.
  line.length=Math.max(remaining,chest.distanceTo(q))
  return true
}
