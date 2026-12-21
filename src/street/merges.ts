import type {RoadNode,Route} from './network'

type Point={x:number,z:number}
type Polygon=Point[]
type Span={
  route:Route;node:RoadNode;outline:Polygon[]
  minX:number;maxX:number;minZ:number;maxZ:number
}
export type Joint='merge'|'crossing'
export type MergeCut={hull:Polygon;joint?:Joint}

function side(a:Point,b:Point,p:Point){
  return (p.x-a.x)*(b.z-a.z)-(p.z-a.z)*(b.x-a.x)
}

/** A miter on the inside of a sharp bend can extend beyond the next
 * node. Fall back to the same diagonal as the original surface there. */
function convex(p:Polygon):Polygon[] {
  if(p.length===2)return [p]
  const [a,b,c,d]=p
  if(side(a,b,c)>0&&side(b,c,d)>0&&side(c,d,a)>0&&side(d,a,b)>0)return [p]
  const parts:Polygon[]=[]
  for(const [i,j,k] of [[a,b,c],[c,d,a]]){
    const s=side(i,j,k)
    if(Math.abs(s)>1e-7)parts.push(s>0?[i,j,k]:[i,k,j])
  }
  return parts
}

/** Junction distances cover signed cross streets. Motorway ramps have no
 * crosswalk or stop line and can share asphalt for several bends. Find
 * these overlaps once per tile, using the actual mitered pavement edges. */
export function roadMerges(routes:Route[]) {
  if(!routes.some(r=>r.highway&&!r.road.bridge))return
  const spans:Span[]=[]
  for(const route of routes){
    if(!route.drive||route.road.bridge)continue
    const {nodes,curb,walk}=route
    const edge=(n:RoadNode,s:number)=>({x:n.x+n.ox*s,z:n.z+n.oz*s})
    for(let i=1;i<nodes.length;i++){
      const a=nodes[i-1],b=nodes[i]
      const dx=(curb+walk)*Math.max(Math.abs(a.ox),Math.abs(b.ox))
      const dz=(curb+walk)*Math.max(Math.abs(a.oz),Math.abs(b.oz))
      const outline=convex([edge(a,-curb),edge(a,curb),edge(b,curb),edge(b,-curb)])
      spans.push({route,node:a,outline,
        minX:Math.min(a.x,b.x)-dx,maxX:Math.max(a.x,b.x)+dx,
        minZ:Math.min(a.z,b.z)-dz,maxZ:Math.max(a.z,b.z)+dz})
    }
  }
  const cuts=new Map<RoadNode,MergeCut[]>()
  const add=(a:Span,b:Span,owner:boolean)=>{
    let list=cuts.get(a.node)
    if(!list)cuts.set(a.node,list=[])
    const parallel=Math.abs(a.node.dx*b.node.dx+a.node.dz*b.node.dz)>.89
    const joint=owner?(parallel?'merge':'crossing'):undefined
    for(const hull of b.outline)list.push({hull,joint})
  }
  spans.sort((a,b)=>a.minX-b.minX)
  for(let i=0;i<spans.length;i++){
    const a=spans[i]
    for(let j=i+1;j<spans.length;j++){
      const b=spans[j]
      if(b.minX>=a.maxX)break
      if(a.route===b.route||!(a.route.highway||b.route.highway)||
        a.maxZ<=b.minZ||a.minZ>=b.maxZ)continue
      const owner=a.route.curb>b.route.curb||
        a.route.curb===b.route.curb&&a.route.road.id<b.route.road.id
      add(a,b,owner)
      add(b,a,!owner)
    }
  }
  // Resolve three-way overlaps before emitting any owned pavement.
  const rank=(cut:MergeCut)=>cut.joint==='merge'?2:cut.joint==='crossing'?1:0
  for(const list of cuts.values())list.sort((a,b)=>rank(a)-rank(b))
  return cuts
}

/** Split a convex face (or a curb line) into its intersection and the
 * outside pieces. Keep the original untouched if the hull misses it. */
function split(p:Polygon,hull:Polygon,out:Polygon[]){
  const start=out.length,line=p.length===2
  let inside=p
  for(let i=0;i<hull.length;i++){
    const a=hull[i],b=hull[(i+1)%hull.length]
    let min=Infinity,max=-Infinity
    for(const point of inside){
      const s=side(a,b,point)
      min=Math.min(s,min)
      max=Math.max(s,max)
    }
    if(max<=1e-7){
      out.length=start
      out.push(p)
      return
    }
    if(min>=-1e-7)continue
    const keep:Polygon=[],cut:Polygon=[]
    for(let j=0;j<inside.length;j++){
      const u=inside[j],v=inside[(j+1)%inside.length]
      const du=side(a,b,u),dv=side(a,b,v)
      if(du>=0)keep.push(u)
      if(du<=0)cut.push(u)
      if(du*dv<0&&(!line||j===0)){
        const t=du/(du-dv)
        const cross={x:u.x+(v.x-u.x)*t,z:u.z+(v.z-u.z)*t}
        keep.push(cross)
        cut.push(cross)
      }
    }
    out.push(cut)
    inside=keep
  }
  return inside
}

/** Only the wider road draws the shared surface. Clear the shoulder
 * lines on all shared pieces, keeping internal markings at shallow joins. */
export function trimMerge(p:Polygon,cuts:MergeCut[],street:boolean,
    emit:(piece:Polygon,joint?:Joint)=>void){
  let parts=convex(p)
  for(const {hull,joint} of cuts){
    const next:Polygon[]=[]
    for(const part of parts){
      const shared=split(part,hull,next)
      if(shared&&street&&joint)emit(shared,joint)
    }
    parts=next
    if(!parts.length)return
  }
  for(const part of parts)emit(part)
}
