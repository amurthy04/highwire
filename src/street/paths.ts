import {lowStepHeight,onLowPlaza,LOW_GRADE} from '../world/landmarks/campus/columbiaWalk'
import { terrain } from '../terrain'
import { deckHeight } from './bridge'
import { crossingCenters, crossingDrop, CROSSWALK_CENTER, RAMP_WING } from './crossings'
import { clamp, distanceSq, random } from './math'
import { along, cellDist2, intersectionKey, scratchPoint, type RoadCell, type Route } from './network'

export type Direction = 1 | -1
export interface Journey {
  route: Route
  s: number
  direction: Direction
  side: number
  rank: number
}
interface Join {
  route: Route
  idx: number
}
const cellKey=(x:number,z:number)=>x+z*65536
const isTrail=(route:Route)=>route.road.kind==='trail'
export const canWalk=(route:Route)=>isTrail(route)||route.walk>0
export const canDrive=(route:Route)=>route.drive && route.road.kind!=='service' && route.half>1.65

/** New York's avenues operate on a rolling signal plan. The same phase is used
 * by traffic, pedestrians and the illuminated lenses beside each junction. */
export function signalAge(x:number,z:number,dx:number,dz:number,time:number) {
  const phase=time + x*.005 + z*.011 + (Math.abs(dx)>Math.abs(dz)?13:0)
  return ((phase%26)+26)%26
}

export function walkOffset(route:Route) {
  return isTrail(route) ? Math.min(.53,route.half*.37) : route.curb + .51*route.walk
}
export function laneOffset(route:Route,direction:Direction,rank:number) {
  const n=Math.max(1,route.road.lanes)
  const wide=route.half*2/n
  if (route.road.oneWay) return route.half - (.5+Math.floor(rank*n))*wide
  if(n===1) return 0
  const ways=direction>0?Math.ceil(n*.5):Math.floor(n*.5)
  return direction*(route.half-(.5+Math.floor(rank*ways))*wide)
}

export function walkerHeight(route:Route,s:number,x:number,z:number,node:number) {
  if(route.road.id===726177750)return lowStepHeight(x,z)
  if(isTrail(route))return onLowPlaza(x,z)?terrain(x,z)+LOW_GRADE:deckHeight(x,z,route.road)
  const a=route.nodes[node],b=route.nodes[node+1]
  const d=Math.min(a.from+s-a.s,b.to+b.s-s)
  const y=deckHeight(x,z,route.road)+.083*clamp(d/.58)
  if(Math.abs(d-CROSSWALK_CENTER)<RAMP_WING&&route.walk>=1.7&&!route.road.bridge){
    for(const at of crossingCenters(a,b,route.curb,route.walk,route.nodes,node))
      if(Math.abs(s-a.s-at)<=RAMP_WING)return y-crossingDrop(a,b,route.curb,at,x,z)
  }
  return y
}

export function crossing(path:Journey,node:number) {
  const {route,direction,s}=path
  const idx=direction>0?node+1:node
  const n=route.nodes[idx]
  return direction>0 ? n.s-s+n.to : s-n.s+n.from
}

/** Link clipped OSM ways across loaded cells without ever retaining old tiles. */
export class StreetGraph {
  readonly cells=new Map<number,RoadCell>()
  private joins=new Map<number,Join[]>()
  private owners=new Map<Route,RoadCell>()
  private samplePoint=scratchPoint()

  add(cell:RoadCell) {
    this.cells.set(cellKey(cell.tile.tx,cell.tile.tz),cell)
    for(const route of cell.routes) {
      if (!canWalk(route) && !canDrive(route)) continue
      this.owners.set(route,cell)
      const nodes=route.nodes
      for(let j=0;j<nodes.length;j++) {
        const node=nodes[j],id=intersectionKey(node.x,node.z)
        const arr=this.joins.get(id)
        if (arr) arr.push({route,idx:j})
        else this.joins.set(id,[{route,idx:j}])
      }
    }
  }
  remove(cell:RoadCell) {
    this.cells.delete(cellKey(cell.tile.tx,cell.tile.tz))
    for(const route of cell.routes) {
      if (!this.owners.delete(route)) continue
      for(const node of route.nodes) {
        const k=intersectionKey(node.x,node.z)
        const arr=this.joins.get(k)
        if (!arr) continue
        for(let i=arr.length-1; i>=0; i--) if(arr[i].route===route) arr.splice(i,1)
        if (arr.length===0) this.joins.delete(k)
      }
    }
  }
  has(route:Route) { return this.owners.has(route) }
  solid(x:number,z:number) {
    const key=cellKey(Math.floor(x/512),Math.floor(z/512))
    return !!this.cells.get(key)?.barriers.blocked(x,z,false)
  }
  steer(x:number,z:number,dx:number,dz:number) {
    const key=cellKey(Math.floor(x/512),Math.floor(z/512))
    return this.cells.get(key)?.barriers.steer(x,z,dx,dz)??0
  }

  /** Find lane or sidewalk continuation. Prefer straight connections on split
   * ways, permit occasional turns, and respect one-way restrictions for cars. */
  advance(path:Journey,ds:number,walk:boolean,seed:number) {
    path.s+=ds*path.direction
    for(let cycle=0;cycle<6;cycle++) {
      const {route,direction:dir}=path
      const nodes=route.nodes
      if(path.s>=0 && path.s<=route.length) return true
      const end=nodes[dir===1?nodes.length-1:0]
      const remain=Math.abs(path.s-end.s)
      const choices=this.joins.get(intersectionKey(end.x,end.z))
      let score=-Infinity, chosen:Join|undefined, sign:Direction=1
      if (choices) for(const item of choices) {
        const r=item.route
        if (route===r || !(walk?canWalk(r):canDrive(r))) continue
        for(let step=1;step>=-1;step-=2) {
          if (step===1 && item.idx>=r.nodes.length-1) continue
          if (step<0 && (item.idx===0 || (!walk && r.road.oneWay))) continue
          const n=r.nodes[item.idx-(step<0?1:0)]
          const dot=(end.dx*n.dx+end.dz*n.dz)*step*dir
          if (dot<(walk?-.61:-.35)) continue
          const value=dot*(walk?.87:1.1) + (r.road.kind===route.road.kind?.25:0)
            + (route.road.id===r.road.id?.47:0) + random(seed+r.seed)*(walk?1.55:1.18)
          if (value>score) {
            score=value
            chosen=item
            sign=step as Direction
          }
        }
      }
      if (!chosen) {
        path.s=end.s
        if(!walk) return false
        path.direction=dir===1?-1:1
        path.s=clamp(path.s+remain*path.direction,0,route.length)
        return true
      }
      const r=chosen.route
      path.route=r
      path.direction=sign
      path.s=r.nodes[chosen.idx].s+sign*remain
      path.side=walk?Math.sign(path.side*dir)*sign*walkOffset(r):laneOffset(r,sign,path.rank)
    }
    path.s=clamp(path.s,0,path.route.length)
    return true
  }

  /** Stable, repeatable population slots from actual street lengths. Only the
   * cells overlapping the visible neighbourhood are traversed. */
  slots(px:number,pz:number,range:number,walk:boolean,
        f:(route:Route,s:number,id:number,x:number,z:number,d2:number)=>void) {
    const point=this.samplePoint
    for(const cell of this.cells.values()) {
      if(cellDist2(cell,px,pz)>range*range) continue
      for(const route of cell.routes) {
        if(!(walk?canWalk(route):canDrive(route))) continue
        const trail=isTrail(route)
        const stride=trail?31:52-38*route.urban
        const gap=walk?stride/(1+route.footfall*(trail?6.9:.76)):route.highway?31:65-29*route.urban
        const seed=route.seed+(walk?1518:3125)
        if(route.length<Math.min(gap*.21,6.)) continue
        const count=Math.floor(route.length/gap+random(seed))
        if(count<=0) continue
        for(let j=0;j<count;j++) {
          const id=(seed+(j+1)*947)>>>0
          const s=(j+.13+.74*random(id))/count*route.length
          along(route,s,0,point)
          const d2=distanceSq(px,pz,point.x,point.z)
          if(d2<=range*range) f(route,s,id,point.x,point.z,d2)
        }
      }
    }
  }
}
