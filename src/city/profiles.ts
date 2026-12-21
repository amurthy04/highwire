import type {Quality} from '../environment'
import {articulated,joinery,type Cut} from './joinery'

const STRIDE=13
export type PanelStore={runs:Float32Array;left:number;right:number;north:number;south:number}
export type TrimJob={kind:'trim';serial:number;x:number;y:number;z:number;quality:Quality}
export type Frames={
  sector:number;count:number;matrix:Float32Array;attributes:Float32Array;tint:Uint8Array
  bounds:number[]
}
export type TrimResult={kind:'trim';serial:number;groups:Frames[];ranges:number[];triangles:number}

/** Collect the exact runs written to the city vertex buffer. One record
 * describes an entire wall, including cut lobbies, several hundred bays or
 * an exposed storey over a seam. There is no second layout pass. */
export class PanelRuns {
  private list:number[]=[]
  private left=Infinity
  private north=Infinity
  private right=-Infinity
  private south=-Infinity

  add(x:number,z:number,dx:number,dz:number,len:number,base:number,left:number,right:number,
      cols:number,floors:number,style:number,seed:number,tint:number,ground:number) {
    if(!articulated(style)||cols<1||floors<.999||Math.abs(left-right)>.075)return
    const w=len/cols,h=(left-base)/floors
    if(w<1.17||w>10.8||h<1.96||h>6.2)return
    this.left=Math.min(this.left,x,x+dx);this.right=Math.max(this.right,x,x+dx)
    this.north=Math.min(this.north,z,z+dz);this.south=Math.max(this.south,z,z+dz)
    this.list.push(x,z,dx/len,dz/len,w,base,h,cols,Math.floor(floors+.001),style,seed,tint,ground)
  }

  finish():PanelStore {
    const {left,right,north,south}=this
    return {left,right,north,south,runs:new Float32Array(this.list)}
  }
}

type Strip={run:Float32Array;offset:number;i:number;j:number;level:number;sector:number;cuts:Cut[];rank:number}

export function rangeFor(quality:Quality) {
  return quality==='high'?[61,34,17]:quality==='medium'?[43,24,12]:[0,0,0]
}
export const strideFor=(quality:Quality)=>quality==='high'?9:8
export const costLimit=(quality:Quality)=>quality==='high'?192000:quality==='medium'?89000:0

type Run={
  a:Float32Array;k:number;dx:number;dy:number;dz:number;across:number;depth:number
  u:number;v:number;width:number;height:number
}

/** The source mesh already covers every window with an opaque, shaded
 * pane. A wall can therefore hide fittings inside the next tower. Test
 * the segment in wall-local coordinates, preserving a margin for the
 * whole target bay and for a moving eye approaching a corner. There is
 * no dependency on view direction and no CPU readback from the renderer.
 * Missing occluders (blank walls, stepped roofs) only reduce the saving.
 */
function hidden(walls:Run[],x:number,y:number,z:number,halfWidth:number,halfHeight:number,travel:number){
  for(const wall of walls){
    const extent=wall.v*x-wall.u*z
    if(extent<wall.depth+halfWidth+.5)continue
    const t=wall.depth/extent
    const lateral=wall.u*x+wall.v*z
    const hit=wall.across+t*lateral
    if(hit<0||hit>wall.width)continue
    const level=wall.dy+t*y
    if(level<0||level>wall.height)continue
    const margin=(1-t)*travel+t*halfWidth
    if(Math.min(hit,wall.width-hit)<margin*(1+Math.abs(lateral)/extent))continue
    if(Math.min(level,wall.height-level)<(1-t)*travel+t*halfHeight+margin*Math.abs(y)/extent)continue
    return true
  }
  return false
}

function near(job:TrimJob,store:PanelStore,reach:number,travel:number,runs:Run[],walls:Run[]) {
  if(job.x<store.left-reach||job.x>store.right+reach||job.z<store.north-reach||job.z>store.south+reach)return
  const a=store.runs
  for(let k=0;k<a.length;k+=STRIDE){
    const dy=job.y-a[k+5],h=a[k+6],rows=a[k+8]
    if(dy< -reach||dy>rows*h+reach)continue
    const dx=job.x-a[k],dz=job.z-a[k+1],u=a[k+2],v=a[k+3]
    const across=u*dx+v*dz,depth=u*dz-v*dx,w=a[k+4],cols=a[k+7]
    // Retain the return just beyond a corner, including a camera crossing
    // the wall plane. The opposite face of a wide tower can be skipped.
    if(depth< -travel||depth>reach||across< -reach||across>cols*w+reach)continue
    const run={a,k,dx,dy,dz,across,depth,u,v,width:w*cols,height:h*rows}
    runs.push(run)
    if(depth>travel*.65&&run.width>=7&&run.height>=6)walls.push(run)
  }
}

/** Sort by three-dimensional distance to the visible bay, not distance to
 * the lot centroid. A 250 m office tower can expose a handful of floors
 * at street level, the upper parapet at the roof, or both sides in flight. */
function collect(runs:Run[],walls:Run[],ranges:number[],pad:number,travel:number,list:Strip[]) {
  const reach=ranges[0]+pad
  for(const {a,k,dx,dy,dz,across,depth,u,v} of runs){
    const w=a[k+4],h=a[k+6],cols=a[k+7],rows=a[k+8]
    const r=Math.sqrt(Math.max(0,reach*reach-depth*depth))
    const j0=Math.max(0,Math.floor((dy-r)/h)),j1=Math.min(rows,Math.ceil((dy+r)/h))
    const profiles=joinery(a[k+9])
    for(let j=j0;j<j1;j++){
      const y=(j+.5)*h-dy
      const span=Math.sqrt(Math.max(0,r*r-y*y))
      const i0=Math.max(0,Math.floor((across-span)/w)),i1=Math.min(cols,Math.ceil((across+span)/w))
      for(let i=i0;i<i1;i++){
        const dist=(i+.5)*w
        const x=u*dist-dx,z=v*dist-dz
        const d=Math.sqrt(x*x+y*y+z*z)
        if(d>=reach||d>pad&&hidden(walls,x,y,z,w*.5+.25,h*.5,travel))continue
        const ax=Math.abs(x),ay=Math.abs(y),az=Math.abs(z)
        // Six view-independent cones can be culled separately. Hardware
        // at arm's length uses a seventh batch with chamfered edges.
        const sector=ax>ay&&ax>az?(x>0?1:0):ay>az?(y>0?3:2):(z>0?5:4)
        for(let level=0;level<3;level++){
          const rank=(d-pad)/ranges[d<pad?0:level]
          if(rank>=1)break
          const cuts=profiles[level]
          if(cuts.length)list.push({run:a,offset:k,i,j,level,sector:level===2?6:sector,cuts,rank})
        }
      }
    }
  }
}

function reserve(sector:number,n:number):Frames{
  return {sector,count:0,matrix:new Float32Array(n*16),attributes:new Float32Array(n*12),tint:new Uint8Array(n*3),
    bounds:[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity]}
}

function place(group:Frames,strip:Strip){
  const {run:a,offset:k,i,j,level,cuts}=strip
  const u=a[k+2],v=a[k+3],w=a[k+4],h=a[k+6]
  const ox=a[k]+i*u*w,oz=a[k+1]+i*v*w,oy=a[k+5]+j*h
  const {matrix:m,attributes:p,tint:c,bounds:b}=group
  // Keep both bytes of the host span in the low bits of the 1.0 shade
  // coefficient. This is exactly representable in float32, and stays a
  // valid shade during a rolling update of a cached worker or renderer.
  const span=Math.min(255,a[k+7])+Math.min(255,a[k+8])*256
  const cap=1-span/1048576
  b[0]=Math.min(b[0],ox,ox+u*w);b[3]=Math.max(b[3],ox,ox+u*w)
  b[1]=Math.min(b[1],oy);b[4]=Math.max(b[4],oy+h)
  b[2]=Math.min(b[2],oz,oz+v*w);b[5]=Math.max(b[5],oz,oz+v*w)
  for(const cut of cuts){
    const {l,t,r,b:bottom,front,back,face,side,taper}=cut
    const width=(r-l)*w,height=(bottom-t)*h,depth=front-back
    const cs=cut.angle?Math.cos(cut.angle):1,sn=cut.angle?Math.sin(cut.angle):0
    const cx=(l+r)*w*.5,cz=(front+back)*.5
    const n=group.count++,at=n*16
    m[at]=u*cs*width;m[at+1]=sn*width;m[at+2]=v*cs*width
    m[at+4]=-u*sn*height;m[at+5]=cs*height;m[at+6]=-v*sn*height
    m[at+8]=-v*depth;m[at+10]=u*depth
    m[at+12]=ox+u*cx-v*cz;m[at+13]=oy+h*(1-(t+bottom)*.5);m[at+14]=oz+v*cx+u*cz;m[at+15]=1
    // Position within the same material cell on a raised front. Hardware
    // instead receives continuous, metre-scaled texture coordinates.
    const f=face===a[k+9],idx=n*12
    p[idx]=face;p[idx+1]=a[k+10];p[idx+2]=a[k+12];p[idx+3]=side
    p[idx+4]=f?i+l:0;p[idx+5]=f?j+1-bottom:0
    p[idx+6]=f?i+r:width*.63;p[idx+7]=f?j+1-t:height*.63
    p[idx+8]=back;p[idx+9]=level;p[idx+10]=taper;p[idx+11]=f?cap:.92
    const tint=cut.tint||(f?a[k+11]:0xffffff)
    c[n*3]=tint>>16;c[n*3+1]=tint>>8;c[n*3+2]=tint
  }
}

/** Limit triangles, not buildings. Fade a whole tier together over a
 * crowded block, reserving a buffer outside the visible radius for travel. */
export function trim(job:TrimJob,stores:Iterable<PanelStore>):TrimResult {
  const {quality,serial}=job,ranges=rangeFor(quality)
  const max=costLimit(quality)
  const travel=strideFor(quality)
  const pad=travel+4
  const list:Strip[]=[]
  if(max){
    const runs:Run[]=[],walls:Run[]=[]
    for(const cell of stores)near(job,cell,ranges[0]+pad,travel,runs,walls)
    // Keep dense blocks bounded, even with many overlapping survey parts.
    walls.sort((a,b)=>a.depth-b.depth)
    if(walls.length>40)walls.length=40
    collect(runs,walls,ranges,pad,travel,list)
  }
  list.sort((a,b)=>a.rank-b.rank)
  const totals=[0,0,0,0,0,0,0]
  let count=0,triangles=0
  for(const s of list){
    const amount=s.cuts.length*(s.sector===6?20:12)
    if(triangles+amount>max)break
    triangles+=amount
    totals[s.sector]+=s.cuts.length
    count++
  }
  const scale=count===list.length?1:Math.max(.12,list[count].rank)
  const slots=totals.map((n,i)=>n?reserve(i,n):null)
  for(let i=0;i<count;i++)place(slots[list[i].sector]!,list[i])
  return {kind:'trim',serial,groups:slots.filter((a):a is Frames=>!!a),ranges:ranges.map(r=>r*scale),triangles}
}
