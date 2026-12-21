import { terrain } from '../terrain'
import { bridgeColumns } from './bridge'
import { distanceSq, inPolygon, random, rng } from './math'
import { along, scratchPoint, type RoadCell } from './network'
import { signalAge } from './paths'
import type { Tree } from './planting'
import { carts } from './venues'

export const SIGNAL=0, LAMP=1, PARKING=2, BIN=3, HYDRANT=4, NEWS=5, BENCH=6, STOP=7, CART=8
export const BICYCLE=9, PLANTER=10, METER=11, COLLECTION=12, RACK=13

// Local landing points and minimum clearance beneath the arm and casing.
// A signal hangs below its tapered arm, with the foot contact on the tube.
export const SIGNAL_HEAD={x:-3.74,y:6.72183,lift:5.22}
export const LAMP_HEAD={x:-3.379,y:9.26,lift:7.2}

/** Collision radii for walkers. Recessed panels are drawn separately and
 * never participate in sidewalk steering. */
export function siteRadius(kind:number) {
  switch(kind) {
    case CART:return 1.11
    case BENCH:return .81
    case BIN:return .33
    case NEWS:return .59
    case BICYCLE:return .86
    case PLANTER:return .50
    case METER:return .27
    case COLLECTION:return .44
    case RACK:return .40
    default:return .14
  }
}
export interface Site {
  kind:number
  x:number
  y:number
  z:number
  yaw:number
  phase:number
  style:number
  distance:number
}

const bucket=(x:number,z:number)=>x*524288+z
interface Occupant { x:number,z:number,r:number }

/** Lay out street furniture from the intersection graph and both verges.
 * Preserve clearance from surveyed trees, crosswalk approaches and buildings. */
export function sites(cell:RoadCell,trees:Tree[]) {
  const {routes,barriers,urban}=cell
  const blockedByPier=bridgeColumns(cell)
  const result:Site[]=[]
  const occupied=new Map<number,Occupant[]>()
  const record=(x:number,z:number,r:number)=>{
    const key=bucket(Math.floor(x/3),Math.floor(z/3))
    const group=occupied.get(key)
    const entry={x,z,r}
    if(group)group.push(entry); else occupied.set(key,[entry])
  }
  for(const t of trees) record(t.x,t.z,.59*t.size)
  function place(kind:number,x:number,z:number,dx:number,dz:number,style:number,phase=0) {
    const radius=kind===CART?1.48:kind===BENCH?1.14:kind===NEWS?.74:kind===LAMP?.56:
      kind===BICYCLE?1.14:kind===PLANTER?.72:kind===COLLECTION?.65:kind===RACK?.66:.49
    const i=Math.floor(x/3),j=Math.floor(z/3)
    for(let u=i-1;u<=i+1;u++) for(let v=j-1;v<=j+1;v++) {
      const group=occupied.get(bucket(u,v))
      if(group) for(const other of group) {
        if(distanceSq(x,z,other.x,other.z)<(radius+other.r)**2)return false
      }
    }
    if(barriers.blocked(x,z,kind!==BENCH))return false
    const y=terrain(x,z)+(kind===BENCH||kind===CART?.023:.12)
    const yaw=Math.atan2(-dx,-dz)+(kind===PLANTER?6.28*style:0)
    if(blockedByPier) {
      const head=kind===LAMP?LAMP_HEAD:kind===SIGNAL?SIGNAL_HEAD:undefined
      // The arm reaches across the curb in the pole's local -X direction.
      const reach=head?-head.x:0
      if(blockedByPier(x,y,z,radius,reach*dz,-reach*dx,head?.lift))return false
    }
    record(x,z,radius)
    result.push({kind,x,y,z,yaw,style,phase,distance:0})
    return true
  }
  for(const [x,z,yaw] of carts) {
    if(Math.abs(cell.x-x)>256||Math.abs(cell.z-z)>256)continue
    for(let i=0;i<14;i++) {
      const radius=Math.sqrt(i)*.81
      const u=x+Math.cos(2.4*i)*radius,v=z+Math.sin(2.4*i)*radius
      if(place(CART,u,v,-Math.sin(yaw),-Math.cos(yaw),random(Math.round(x*91+z))))break
    }
  }
  // The signal head is on the far right corner in each direction of travel.
  // One-way streets get one approach. Split OSM ways share the same pole site.
  for(const r of routes) {
    if(!r.walk || !r.drive || r.road.bridge) continue
    for(let j=0;j<r.nodes.length;j++) {
      const n=r.nodes[j]
      if(!n.crossing)continue
      for(const d of [1,-1]) {
        if((d>0&&j===0)||(d<0&&(j===r.nodes.length-1||r.road.oneWay))) continue
        const v=r.nodes[d>0?j-1:j],dx=v.dx*d,dz=v.dz*d
        const phase=signalAge(n.x,n.z,dx,dz,0)
        const style=r.road.oneWay?1:0
        for(let trial=0;trial<3;trial++) {
          const s=n.crossing+1.12+trial*.74
          const margin=r.curb+.78+trial*.14
          const x=n.x+dx*s-dz*margin,z=n.z+dz*s+dx*margin
          if(place(SIGNAL,x,z,dx,dz,style,phase))break
        }
      }
    }
  }
  const pt=scratchPoint()
  for(const r of routes) {
    if(r.road.bridge)continue
    const trail=r.road.kind==='trail'
    if(!trail && !r.walk)continue
    const seed=r.seed+179
    const rand=rng(seed)
    // Parks get occasional painted cast-iron benches, facing the path.
    if(trail) {
      if(r.length<19)continue
      for(let s=3+rand()*57;s<r.length;s+=50+rand()*45) {
        const side=rand()<.5?1:-1
        along(r,s,(r.curb+1.16)*side,pt)
        if(!barriers.blocked(pt.x,pt.z))place(BENCH,pt.x,pt.z,pt.dx*side,pt.dz*side,rand())
      }
      continue
    }
    const busy=urban>.37
    const spacing=busy?30:44
    const divider=r.curb>6.5
    for(const sign of [1,-1]) {
      const start=spacing*(.15+.43*random(seed+221*sign)+(sign<0?.22:0))
      const gap=divider?spacing:spacing*1.63
      const sample=(s:number,kind:number,style:number)=>{
        const margin=kind===NEWS?.79:.64
        along(r,s,sign*(r.curb+margin),pt)
        const a=r.nodes[pt.node],b=r.nodes[pt.node+1]
        if(Math.min(a.from+s-a.s,b.to+b.s-s)<(kind===LAMP?6.1:3.2))return
        // On a one-way avenue the regulatory signs on both curbs face
        // approaching drivers. Light arms still extend over the roadway.
        const facing=(kind===PARKING||kind===STOP)&&r.road.oneWay?1:sign
        place(kind,pt.x,pt.z,pt.dx*facing,pt.dz*facing,style)
      }
      for(let s=start;s<r.length;s+=gap) {
        sample(s,LAMP,rand())
      }
      const regular=r.road.kind==='residential'
      for(let s=2+rand()*16;s<r.length;s+=9+rand()*10) {
        const roll=rand()
        if(roll>.39+urban*.40)continue
        const kind=roll<.12?HYDRANT:roll<.27?BIN:roll<.34&&!regular?STOP:roll<.438&&!regular?NEWS:PARKING
        sample(s,kind,rand())
      }
    }
  }

  // Fit new furniture into the remaining curbside space. Separate random
  // streams leave the original signals, vendors, lights and hydrants intact.
  const water=cell.tile.areas.filter(a=>a.kind==='water')
  for(const r of routes) {
    if(!r.drive||r.highway||r.road.bridge||r.walk<2.16||r.length<14)continue
    const plaza=r.footfall>.88
    const campus=r.footfall>.55&&!plaza
    const commercial=r.road.kind!=='residential'&&urban>.54
    if(!campus&&!plaza&&!commercial&&urban<.82)continue
    const rand=rng(r.seed+0x211b5)
    for(const sign of [1,-1]){
      const spacing=plaza?18:campus?24:commercial?44:97
      for(let s=5.4+rand()*spacing*.87;s<r.length-2.61;s+=spacing*(.77+rand()*.59)){
        const roll=rand()
        const kind=campus?(roll<.62?BICYCLE:roll<.87?RACK:PLANTER):
          plaza?(roll<.48?PLANTER:roll<.77?BICYCLE:roll<.89?RACK:METER):
          !commercial?(roll<.7?BICYCLE:COLLECTION):
          roll<.35?METER:roll<.51?COLLECTION:roll<.72?BICYCLE:roll<.86?RACK:PLANTER
        if(kind===PLANTER&&r.walk<2.64)continue
        const offset=kind===PLANTER?.79:kind===BICYCLE?.73:.68
        const style=rand()
        for(const drift of [0,1.72,-1.72,3.28]){
          const at=s+drift
          if(at<1.6||at>r.length-1.6)continue
          along(r,at,sign*(r.curb+offset),pt)
          const a=r.nodes[pt.node],b=r.nodes[pt.node+1]
          if(Math.min(a.from+at-a.s,b.to+b.s-at)<5.32)continue
          const {x,z,dx,dz}=pt
          if(Math.abs(cell.x-x)>254.9||Math.abs(cell.z-z)>254.9)continue
          if(water.some(p=>inPolygon(x,z,p.points,p.holes)))continue
          const reach=kind===BICYCLE?.99:.56
          if(barriers.blocked(x+dx*reach,z+dz*reach)||barriers.blocked(x-dx*reach,z-dz*reach))continue
          // Keep a walking line between the installation and the frontage.
          if(barriers.blocked(x-sign*dz*1.22,z+sign*dx*1.22))continue
          if(place(kind,x,z,dx*sign,dz*sign,style))break
        }
      }
    }
  }
  return result
}
