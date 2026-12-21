import { footprint, gardenStyle, houseEntries, type GardenParcel } from '../city/style'
import { Earcut } from 'three/src/extras/Earcut.js'
import { clipTerrainTriangle, terrain } from '../terrain'
import type { GeoTile, GeoArea, AreaKind, Road } from '../geo/types'
import type { Quality } from '../environment'
import { deckHeight } from './bridge'
import { mainBridgeTrail } from '../bridges'
import { mix } from './math'
import { hasVerge, makeRoutes, roadEnds, VERGE, type RoadCell, type RoadNode, type Route } from './network'
import { roadMerges, trimMerge, type Joint, type MergeCut } from './merges'
import { crossingCenters, crossingDrop, RAMP_DEPTH, RAMP_HALF, RAMP_WING } from './crossings'

const AREA: Record<AreaKind,number> = {
  water:-1, park:0, woods:1, field:2, sand:3, industrial:4, parking:5,
}
const TRAIL=6, RAIL=7, STREET=8, SHOULDER=8.25, WALK=9, WALL=10

/** A single decal batch per geographic tile. Attributes are interpolated in
 * metres, so lane widths and paint don't stretch at bends or terrain creases. */
class Ribbons {
  private buffer = new Float32Array(14 * 1536)
  private cursor = 0
  private kind = 0
  private width = 0
  private curb = 0
  private lanes = 0
  private height = 0
  private pathLength = 0
  private bridge?: Road
  private axes?: {x:number,z:number,u:number,v:number}
  private a?: RoadNode
  private b?: RoadNode
  private crossing?:number
  private cuts?:MergeCut[]
  private joint?:Joint
  private turn?:RoadNode

  constructor(private merges?:ReturnType<typeof roadMerges>,private ends?:Set<RoadNode>){}

  private push(x:number, y:number, z:number, nx:number,ny:number,nz:number) {
    let at=this.cursor
    if (at+14 > this.buffer.length) {
      const next = new Float32Array(this.buffer.length*2)
      next.set(this.buffer)
      this.buffer = next
    }
    const arr = this.buffer
    arr[at++]=x
    arr[at++]=y
    arr[at++]=z
    arr[at++]=nx
    arr[at++]=ny
    arr[at++]=nz
    arr[at++]=this.joint?STREET:this.kind
    arr[at++]=this.width
    arr[at++]=this.joint?0:this.curb
    arr[at++]=this.lanes
    if(this.axes) {
      const {x:ox,z:oz,u,v}=this.axes
      arr[at++]=(x-ox)*u+(z-oz)*v
      arr[at++]=(z-oz)*u-(x-ox)*v
      arr[at++]=0;arr[at++]=0
    } else if(this.turn) {
      // Keep the asphalt unstriped and carry the paving joints around
      // the curb, including terrain split points.
      const n=this.turn,rx=x-n.x,rz=z-n.z,sign=n.s?1:-1
      const along=rx*n.dx+rz*n.dz,side=rz*n.dx-rx*n.dz
      arr[at++]=Math.hypot(rx,rz)
      arr[at++]=n.s+(this.kind===WALK||this.kind===WALL
        ?sign*this.curb*Math.atan2(Math.max(0,along*sign),side*sign):along)
      arr[at++]=-1;arr[at++]=-1
    } else if (this.a && this.b) {
      const a=this.a, b=this.b
      const rx=x-a.x, rz=z-a.z
      const along = rx*a.dx + rz*a.dz
      arr[at++]= rz*a.dx - rx*a.dz
      arr[at++]=a.s+along
      arr[at++]=this.joint==='crossing'?-1:this.kind===TRAIL?a.s+along:a.from+along
      arr[at++]=this.joint==='crossing'?-1:this.kind===TRAIL?this.pathLength-a.s-along:b.to+b.s-a.s-along
    } else {
      arr[at++]=0; arr[at++]=0
      arr[at++]=0; arr[at++]=0
    }
    this.cursor=at
  }

  private project(x:number, z:number, h:number) {
    if(this.crossing!==undefined){
      return this.height+h-crossingDrop(this.a!,this.b!,this.curb,this.crossing,x,z)
    }
    return this.height + (this.bridge ? deckHeight(x,z,this.bridge)-.04 : h)
  }
  private emit = (ax:number,az:number,ay:number,bx:number,bz:number,by:number,cx:number,cz:number,cy:number) => {
    ay = this.project(ax,az,ay)
    by = this.project(bx,bz,by)
    cy = this.project(cx,cz,cy)
    const dx=bx-ax, dy=by-ay, dz=bz-az, ex=cx-ax, ey=cy-ay, ez=cz-az
    let nx=dy*ez-dz*ey, ny=dz*ex-dx*ez, nz=dx*ey-dy*ex
    if (Math.abs(ny) < 1e-7) return
    const inv = (ny>0?1:-1) / Math.sqrt(nx*nx+ny*ny+nz*nz)
    nx*=inv; ny*=inv; nz*=inv
    this.push(ax,ay,az,nx,ny,nz)
    if (inv>0) {
      this.push(bx,by,bz,nx,ny,nz)
      this.push(cx,cy,cz,nx,ny,nz)
    } else {
      this.push(cx,cy,cz,nx,ny,nz)
      this.push(bx,by,bz,nx,ny,nz)
    }
  }
  area(area: GeoArea) {
    const p=area.points
    this.kind = AREA[area.kind]
    if (this.kind < 0 || p.length < 6) return
    if(area.kind==='parking') {
      const fp=footprint(area)
      // Start the first rank at the outside edge of the lot, leaving
      // the central drive aisle free even on a rotated footprint.
      let edge=Infinity
      for(let i=0;i<p.length;i+=2)
        edge=Math.min(edge,-(p[i]-fp.cx)*fp.nz+(p[i+1]-fp.cz)*fp.nx)
      this.axes={x:fp.cx-fp.nz*edge,z:fp.cz+fp.nx*edge,u:fp.nx,v:fp.nz}
    }
    this.height = .003 + this.kind * .002
    // Washington Square has a single outer park boundary and separately
    // surveyed beds over it. Keep those turf islands above the paved court.
    if(area.kind==='park' && p[0]>-1168 && p[0]<-840 && p[1]>1804 && p[1]<2090) {
      const fp=footprint(area)
      if(fp.area>5000 && Math.hypot(fp.cx+996,fp.cz-1950)<135) {
        this.kind=13
        this.height=-.006
      }
    }
    const triangles = Earcut.triangulate(p,area.holes ?? [])
    for (let i=0; i<triangles.length; i+=3) {
      const a=triangles[i]*2,b=triangles[i+1]*2,c=triangles[i+2]*2
      clipTerrainTriangle(p[a],p[a+1],p[b],p[b+1],p[c],p[c+1],this.emit)
    }
    this.axes=undefined
  }

  /** Inferred lawn and footpaths are under the surveyed road and parking
   * layers. Project every triangle onto the same DEM as the street mesh. */
  garden(b:GardenParcel) {
    const style=gardenStyle(b)
    if(!style)return
    const p=b.points, fp=footprint(b),{nx:u,nz:v}=fp
    const rect=(x:number,z:number,u:number,v:number,l:number,r:number,d:number,h:number)=>{
      this.axes={x,z,u,v}
      const ax=x+u*l-v*d,az=z+v*l+u*d,bx=x+u*r-v*d,bz=z+v*r+u*d
      const cx=x+u*r-v*h,cz=z+v*r+u*h,dx=x+u*l-v*h,dz=z+v*l+u*h
      clipTerrainTriangle(ax,az,bx,bz,cx,cz,this.emit)
      clipTerrainTriangle(cx,cz,dx,dz,ax,az,this.emit)
    }
    let l=Infinity,r=-Infinity,d=Infinity,h=-Infinity
    for(let i=0;i<p.length;i+=2) {
      const x=p[i]-fp.cx,z=p[i+1]-fp.cz,a=x*u+z*v,c=z*u-x*v
      l=Math.min(l,a);r=Math.max(r,a);d=Math.min(d,c);h=Math.max(h,c)
    }
    const margin=Math.min(8,Math.sqrt(fp.area)*.447)
    this.height=-.002
    this.kind=11
    rect(fp.cx,fp.cz,u,v,l-margin,r+margin,d-margin,h+margin)
    this.height=.0075
    this.kind=12
    for(const [i,offset] of houseEntries(b,fp,style)) {
      const j=(i+p.length/2-1)%(p.length/2),x=p[i*2],z=p[i*2+1]
      const dx=p[2*j]-x,dz=p[2*j+1]-z,len=Math.hypot(dx,dz)
      const a=dx/len,c=dz/len
      rect(x+a*offset,z+c*offset,a,c,-.74,.74,0,margin+.25)
    }
    this.axes=undefined
  }

  private strip(a:RoadNode,b:RoadNode,lo:number,hi:number,left:number,right:number,kind:number,height:number) {
    if (hi <= lo || right <= left) return
    this.kind=kind
    this.height=height
    const lox=mix(a.ox,b.ox,lo), loz=mix(a.oz,b.oz,lo)
    const hix=mix(a.ox,b.ox,hi), hiz=mix(a.oz,b.oz,hi)
    const x0=mix(a.x,b.x,lo), z0=mix(a.z,b.z,lo)
    const x1=mix(a.x,b.x,hi), z1=mix(a.z,b.z,hi)
    const ax=x0+lox*left, az=z0+loz*left, bx=x0+lox*right, bz=z0+loz*right
    const cx=x1+hix*right, cz=z1+hiz*right, dx=x1+hix*left, dz=z1+hiz*left
    if(this.cuts){
      trimMerge([{x:ax,z:az},{x:bx,z:bz},{x:cx,z:cz},{x:dx,z:dz}],this.cuts,kind!==WALK,(p,joint)=>{
        this.joint=joint
        for(let k=2;k<p.length;k++)
          clipTerrainTriangle(p[0].x,p[0].z,p[k-1].x,p[k-1].z,p[k].x,p[k].z,this.emit)
      })
      this.joint=undefined
      return
    }
    clipTerrainTriangle(ax,az,bx,bz,cx,cz,this.emit)
    clipTerrainTriangle(cx,cz,dx,dz,ax,az,this.emit)
  }

  /** Close the sides of lifted spans and curb cuts at pedestrian eye height. */
  private wall(a:RoadNode,b:RoadNode,lo:number,hi:number,offset:number,bottom:number,top:number,face:number) {
    this.kind=WALL
    this.height=0
    const ax=mix(a.x+offset*a.ox,b.x+offset*b.ox,lo), az=mix(a.z+offset*a.oz,b.z+offset*b.oz,lo)
    const bx=mix(a.x+offset*a.ox,b.x+offset*b.ox,hi), bz=mix(a.z+offset*a.oz,b.z+offset*b.oz,hi)
    if(this.cuts){
      trimMerge([{x:ax,z:az},{x:bx,z:bz}],this.cuts,false,([p,q])=>
        this.wallSpan(a,b,p.x,p.z,q.x,q.z,bottom,top,face))
    }else this.wallSpan(a,b,ax,az,bx,bz,bottom,top,face)
  }

  private wallSpan(a:Pick<RoadNode,'dx'|'dz'|'ox'|'oz'>,b:Pick<RoadNode,'ox'|'oz'>,
      ax:number,az:number,bx:number,bz:number,
      bottom:number,top:number,face:number) {
    const ay=this.project(ax,az,terrain(ax,az))
    const by=this.project(bx,bz,terrain(bx,bz))
    // The granite edge leans back very slightly, unlike bridge parapets.
    const roll=this.bridge?0:.022
    const rise=roll/(top-bottom),iy=1/Math.hypot(1,rise)
    const nx=-a.dz*face*iy, nz=a.dx*face*iy,ny=rise*iy
    const ta = () => this.push(ax,ay+top,az,nx,ny,nz)
    const ba = () => this.push(ax+a.ox*face*roll,ay+bottom,az+a.oz*face*roll,nx,ny,nz)
    const tb = () => this.push(bx,by+top,bz,nx,ny,nz)
    const bb = () => this.push(bx+b.ox*face*roll,by+bottom,bz+b.oz*face*roll,nx,ny,nz)
    if (face>0) { ba(); bb(); tb(); tb(); ta(); ba() }
    else { ba(); ta(); tb(); tb(); bb(); ba() }
  }

  private sidewalks(nodes:RoadNode[],index:number,lo:number,hi:number,walk:number,quality:Quality) {
    const a=nodes[index],b=nodes[index+1]
    const c=this.curb
    const section=(start:number,end:number,center?:number)=>{
      if(end<=start+1e-7)return
      this.crossing=center
      const apron=center===undefined?walk:RAMP_DEPTH
      this.strip(a,b,start,end,c,c+apron,WALK,.12)
      this.strip(a,b,start,end,-c-apron,-c,WALK,.12)
      if(center!==undefined){
        this.strip(a,b,start,end,c+apron,c+walk,WALK,.12)
        this.strip(a,b,start,end,-c-walk,-c-apron,WALK,.12)
      }
      if(quality!=='low'){
        this.wall(a,b,start,end,c,-.045,.12,-1)
        this.wall(a,b,start,end,-c,-.045,.12,1)
      }
      this.crossing=undefined
    }
    if(quality==='low'||this.bridge)return section(lo,hi)
    const length=b.s-a.s
    for(const center of crossingCenters(a,b,c,walk,nodes,index)) {
      const start=Math.max(lo,(center-RAMP_WING)/length),end=Math.min(hi,(center+RAMP_WING)/length)
      const p=Math.max(start,(center-RAMP_HALF)/length),q=Math.min(end,(center+RAMP_HALF)/length)
      section(lo,start)
      section(start,Math.min(p,end),center)
      section(p,q,center)
      section(Math.max(q,start),end,center)
      lo=end
    }
    section(lo,hi)
  }

  /** A sidewalk continues around a dead end. On an uncurbed drive the
   * compacted shoulder tapers back into the edges of the last segment. */
  private roundEnd(r:Route,node:RoadNode,other:RoadNode,quality:Quality) {
    if(!this.ends?.has(node))return
    const {x,z,dx,dz}=node
    const {curb,walk}=r,trail=r.road.kind==='trail',sign=node.s?1:-1
    const shoulder=!trail&&!walk
    const radius=curb+(shoulder?VERGE:0)
    if(shoulder&&!hasVerge(r)){
      const t=Math.min(.45,2.4/Math.abs(other.s-node.s))
      this.kind=SHOULDER
      for(const side of [-1,1]){
        const ax=x+node.ox*side*curb,az=z+node.oz*side*curb
        clipTerrainTriangle(ax,az,x+node.ox*side*radius,z+node.oz*side*radius,
          mix(ax,other.x+other.ox*side*curb,t),mix(az,other.z+other.oz*side*curb,t),this.emit)
      }
    }
    // Trail ends use the same local basis as the adjoining brick courses.
    if(!trail)this.turn=node
    const steps=trail?(quality==='low'?4:6):quality==='low'?6:walk?14:10
    let u=-dz*sign,v=dx*sign
    for(let i=1;i<=steps;i++) {
      const side=sign*Math.cos(Math.PI*i/steps),ahead=sign*Math.sin(Math.PI*i/steps)
      const a=dx*ahead-dz*side,b=dz*ahead+dx*side
      const ax=x+radius*u,az=z+radius*v,bx=x+radius*a,bz=z+radius*b
      this.kind=trail?TRAIL:shoulder?SHOULDER:STREET
      this.height=trail?.028:.04
      clipTerrainTriangle(x,z,ax,az,bx,bz,this.emit)
      if(walk){
        const cx=bx+walk*a,cz=bz+walk*b,ex=ax+walk*u,ez=az+walk*v
        this.kind=WALK
        this.height=.12
        clipTerrainTriangle(ax,az,bx,bz,cx,cz,this.emit)
        clipTerrainTriangle(cx,cz,ex,ez,ax,az,this.emit)
        if(quality!=='low'){
          const length=Math.hypot(bx-ax,bz-az),dx=(bx-ax)/length,dz=(bz-az)/length
          this.kind=WALL
          this.height=0
          this.wallSpan({dx,dz,ox:u,oz:v},{ox:a,oz:b},ax,az,bx,bz,-.045,.12,-1)
        }
      }
      u=a;v=b
    }
    this.turn=undefined
  }

  road(r: Route, quality: Quality, far=false) {
    const {road,nodes,curb,walk} = r
    const kind = road.kind === 'trail' ? TRAIL : road.kind === 'rail' ? RAIL : STREET
    this.width = r.half
    this.curb = curb
    this.lanes = Math.max(1,road.lanes)*(road.oneWay?-1:1)
    this.pathLength = r.length
    if(kind===TRAIL)this.lanes=Math.max(r.urban,r.footfall)
    this.bridge = road.bridge ? road : undefined
    const verge = hasVerge(r)
    const wide = kind === STREET && walk > 0
    for(let j=1; j<nodes.length; j++) {
      const a=this.a=nodes[j-1], b=this.b=nodes[j]
      this.cuts=this.merges?.get(a)
      const len=b.s-a.s
      const divisions=road.bridge ? Math.ceil(len/18) : 1
      const extA=-a.from+.08, extB=b.to-.08
      for(let i=0; i<divisions; i++) {
        const lo=i/divisions, hi=(i+1)/divisions
        const bridgeCurb=curb+(far?walk:verge?VERGE:0)
        this.strip(a,b,lo,hi,-bridgeCurb,bridgeCurb,verge?SHOULDER:kind,far?-.04:kind===TRAIL?.028:kind===RAIL?.034:.04)
        if (far) continue
        if(j===1&&i===0)this.roundEnd(r,a,b,quality)
        if(j===nodes.length-1&&i===divisions-1)this.roundEnd(r,b,a,quality)
        const walkA=Math.max(lo, extA/len)
        const walkB=Math.min(hi,1+extB/len)
        if (wide && walkB>walkA+.001)this.sidewalks(nodes,j-1,walkA,walkB,walk,quality)
        if (road.bridge) {
          const mid=(lo+hi)*.5
          if(kind===TRAIL&&mainBridgeTrail(mix(a.x,b.x,mid),mix(a.z,b.z,mid)))continue
          const edge=curb+walk
          for(const s of [-1,1]) {
            this.wall(a,b,lo,hi,s*edge,-1.1,.73,s)
            this.wall(a,b,lo,hi,s*(edge-.18),.04,.73,-s)
            this.strip(a,b,lo,hi,s*(edge-.09)-.09,s*(edge-.09)+.09,WALL,.73)
          }
        }
      }
    }
  }

  data() { return this.buffer.slice(0,this.cursor) }
}

export function streets(cell:RoadCell,quality: Quality) {
  const ribbons=new Ribbons(roadMerges(cell.routes),roadEnds(cell,quality!=='low'))
  for(const b of cell.tile.buildings)ribbons.garden(b)
  for(const area of cell.tile.areas) ribbons.area(area)
  for(const route of cell.routes) ribbons.road(route,quality)
  return ribbons.data()
}

export function farBridges(tile:GeoTile,quality:Quality) {
  const roads=tile.roads.filter(r=>r.bridge && !r.tunnel)
  if (!roads.length) return new Float32Array(0)
  const ribbons=new Ribbons()
  for(const route of makeRoutes({...tile,roads},.6)) ribbons.road(route,quality,true)
  return ribbons.data()
}
