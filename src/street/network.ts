import {lowWalkPoints} from '../world/landmarks/campus/columbiaWalk'
import type { Building, GeoPolygon, GeoTile, Road } from '../geo/types'
import { clamp, distanceSq, inPolygon, key2, mix, random, segmentSq } from './math'
import { footTraffic } from './venues'

export interface RoadNode {
  x: number
  z: number
  /** Distance along the original centreline. */
  s: number
  /** Unit tangent to next node. */
  dx: number
  dz: number
  /** Mitered offset to curb on the right, per metre of lane width. */
  ox: number
  oz: number
  /** Intersection half-width, then signed distances from previous and to next junction edge. */
  crossing: number
  from: number
  to: number
}
export interface Route {
  road: Road
  seed: number
  nodes: RoadNode[]
  length: number
  half: number
  curb: number
  walk: number
  speed: number
  urban: number
  drive: boolean
  highway: boolean
  footfall: number
}
export interface Along { x: number, z: number, dx: number, dz: number, node: number }

export function along(route: Route, s: number, offset: number, out: Along) {
  const nodes = route.nodes
  let low = 0, high = nodes.length-1
  while (high - low > 1) {
    const k = (low + high) >> 1
    if (nodes[k].s > s) high = k
    else low = k
  }
  const a = nodes[low], b = nodes[high]
  const t = clamp((s - a.s) / (b.s - a.s))
  out.x = mix(a.x + offset * a.ox, b.x + offset * b.ox, t)
  out.z = mix(a.z + offset * a.oz, b.z + offset * b.oz, t)
  out.dx = a.dx
  out.dz = a.dz
  out.node = low
  return out
}
export const scratchPoint = (): Along => ({ x: 0, z: 0, dx: 0, dz: 0, node: 0 })
export const intersectionKey = (x: number, z: number) => Math.round(x * 4) * 8388608 + Math.round(z * 4)
const WIDEST_WALK=3.38
export const VERGE=.75
export const hasVerge=(r:Route)=>r.drive&&!r.highway&&!r.road.bridge&&r.urban<.07

function routeFrom(road: Road, urban: number): Route | undefined {
  if (road.tunnel) return
  const p = lowWalkPoints(road)
  const nodes: RoadNode[] = []
  let length = 0
  for (let j = 0; j < p.length; j += 2) {
    const x = p[j], z = p[j + 1]
    const prev = nodes[nodes.length - 1]
    if (prev) {
      const dx = x - prev.x, dz = z - prev.z
      const d = Math.hypot(dx, dz)
      if (d < .025) continue
      prev.dx = dx / d
      prev.dz = dz / d
      length += d
    }
    nodes.push({x,z,s:length,dx:0,dz:0,ox:0,oz:0,crossing:0,from:8192,to:8192})
  }
  if (nodes.length < 2) return
  const tail = nodes[nodes.length-1], pen = nodes[nodes.length-2]
  tail.dx = pen.dx
  tail.dz = pen.dz
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i], b = nodes[i-1] ?? a
    const denom = 1 + a.dx * b.dx + a.dz * b.dz
    if (denom < .35) {
      a.ox = -a.dz
      a.oz = a.dx
    } else {
      a.ox = -(a.dz + b.dz) / denom
      a.oz = (a.dx + b.dx) / denom
    }
  }
  const highway = road.kind === 'motorway' || road.kind === 'trunk'
  const drive = road.kind !== 'trail' && road.kind !== 'rail'
  const service = road.kind === 'service'
  const residential = road.kind === 'residential'
  const half = clamp(road.width, .8, 40) / 2
  const seed = key2(road.id, Math.round(p[0] * 2) ^ Math.round(p[1] * 3))
  const parking = !drive || highway || road.bridge || service || urban < .3 ? 0
    : mix(residential ? .7 : 1.15, 1.96, urban)
  const shoulder = highway ? .78 : 0
  const walk = !drive || highway || service ? 0 : road.bridge ? .84
    : urban < .07 ? 0 : mix(1.31, residential ? 2.25 : WIDEST_WALK, urban)
  const speed = (highway ? 26 : service ? 5.1 : residential ? 8.3 : 11.2) * (.94 + .13 * random(seed))
  const footfall=footTraffic((nodes[0].x+tail.x)*.5,(nodes[0].z+tail.z)*.5)
  return { road,seed,nodes,length,half,curb:half + parking + shoulder,walk,speed,urban,drive,highway,footfall }
}

/** Preserve the actual road network and derive the junctions from shared OSM vertices. */
export function makeRoutes(tile: GeoTile, urban = urbanFactor(tile)): Route[] {
  const routes: Route[] = []
  const registry = new Map<number, {route: Route, node: RoadNode}[]>()
  for (const r of tile.roads) {
    const route = routeFrom(r, urban)
    if (!route) continue
    routes.push(route)
    if (!route.drive || route.highway || r.bridge || r.kind === 'service') continue
    for (const node of route.nodes) {
      const k = intersectionKey(node.x,node.z)
      const items = registry.get(k)
      if (items) {
        for (const other of items) {
          if (other.route === route) continue
          const b = other.node
          const sine = Math.abs(node.dx * b.dz - node.dz * b.dx)
          if (sine < .34) continue
          const adjust = 1 / Math.max(sine,.73)
          node.crossing = Math.max(node.crossing, other.route.curb * adjust)
          b.crossing = Math.max(b.crossing, route.curb * adjust)
        }
        items.push({route,node})
      } else registry.set(k,[{route,node}])
    }
  }
  for (const {nodes} of routes) {
    let before = -8192, after = 8192
    for (let j = 0; j < nodes.length; j++) {
      const a = nodes[j], b = nodes[nodes.length-1-j]
      if (a.crossing) before = a.s + a.crossing
      if (b.crossing) after = b.s - b.crossing
      a.from = a.s - before
      b.to = after - b.s
    }
  }
  return routes
}

/** A stable local density signal for deciding sidewalk width, verge treatment and footfall. */
export function urbanFactor(tile: GeoTile) {
  let weight = 0
  for (const b of tile.buildings) {
    const points = b.points
    const vertexCount = b.holes?.length ? b.holes[0] * 2 : points.length
    let area = 0
    for (let j = 0, i = vertexCount - 2; j < vertexCount; i = j, j += 2) {
      area += points[i] * points[j+1] - points[i+1] * points[j]
    }
    weight += Math.min(Math.abs(area) * .5, 65536) * (1 + .08 * Math.min(b.height - (b.ground ?? 0), 70))
  }
  return clamp(Math.sqrt(weight / (tile.size*tile.size)) * 1.16)
}

interface Barrier { a: RoadNode, b: RoadNode, half: number, route: Route }
interface StreetObject { x:number,z:number,radius:number }
interface Cell { roads: Barrier[], buildings: Building[], objects?:StreetObject[] }
const GRID = 32
const cellKey = (tx: number, tz: number) => tx * 65536 + tz

/** Temporary placement grid; coarse broad phase keeps tree and prop tests local. */
export class Barriers {
  private cells = new Map<number, Cell>()
  constructor(routes: Route[], buildings: Building[]) {
    for (const r of routes) {
      if (r.road.bridge) continue
      const h = r.curb + .55
      for (let j = 1; j < r.nodes.length; j++) {
        const a = r.nodes[j-1], b = r.nodes[j]
        const v = {a,b,half:h,route:r}
        this.cover(Math.min(a.x,b.x)-h, Math.min(a.z,b.z)-h, Math.max(a.x,b.x)+h, Math.max(a.z,b.z)+h, c => c.roads.push(v))
      }
    }
    for (const b of buildings) {
      if (b.base - (b.ground ?? 0) > 3) continue
      const p = b.points
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
      for (let k = 0; k < p.length; k += 2) {
        x0 = Math.min(x0,p[k]); x1 = Math.max(x1,p[k])
        z0 = Math.min(z0,p[k+1]); z1 = Math.max(z1,p[k+1])
      }
      this.cover(x0,z0,x1,z1,c => c.buildings.push(b))
    }
  }
  private cover(x0: number, z0: number, x1: number, z1: number, insert: (c: Cell) => void) {
    for (let tx = Math.floor(x0/GRID); tx <= Math.floor(x1/GRID); tx++) {
      for (let tz = Math.floor(z0/GRID); tz <= Math.floor(z1/GRID); tz++) {
        const k = cellKey(tx,tz)
        let c = this.cells.get(k)
        if (!c) this.cells.set(k,c={roads:[], buildings:[]})
        insert(c)
      }
    }
  }
  /** Surveyed trunks sometimes fall inside the nominal width inferred from a
   * lane count. Keep the census point unless a tiny curb adjustment is needed. */
  treeSite(x:number,z:number) {
    const c=this.cells.get(cellKey(Math.floor(x/GRID),Math.floor(z/GRID)))
    if (!c) return {x,z}
    for(const {a,b,half} of c.roads) {
      const along=clamp((x-a.x)*a.dx+(z-a.z)*a.dz,0,b.s-a.s)
      const dx=x-a.x-a.dx*along, dz=z-a.z-a.dz*along
      const distance=Math.hypot(dx,dz)
      if(distance>=half) continue
      if(distance<.15 || half-distance>2.8) return
      x+=dx*(half-distance+.18)/distance
      z+=dz*(half-distance+.18)/distance
    }
    return this.blocked(x,z)? undefined:{x,z}
  }
  blocked(x: number, z: number, roads = true) {
    const c = this.cells.get(cellKey(Math.floor(x/GRID),Math.floor(z/GRID)))
    if (!c) return false
    if (roads) for (const {a,b,half} of c.roads) {
      if (segmentSq(x,z,a.x,a.z,b.x,b.z) < half*half) return true
    }
    for (const b of c.buildings) if (inPolygon(x,z,b.points,b.holes)) return true
    return false
  }
  /** Test a proposed turnaround against nearby pavements and ground floors.
   * The placement grid covers the carriageway plus 55 cm, so also visit
   * cells within the width of the widest sidewalk. */
  openEnd(owner:Route,node:RoadNode,radius:number) {
    const {x,z}=node,reach=radius+WIDEST_WALK
    for(let i=Math.floor((x-reach)/GRID);i<=Math.floor((x+reach)/GRID);i++)
      for(let j=Math.floor((z-reach)/GRID);j<=Math.floor((z+reach)/GRID);j++){
        const cell=this.cells.get(cellKey(i,j))
        if(!cell)continue
        for(const {route,a,b} of cell.roads){
          const edge=route.curb+(hasVerge(route)?VERGE:route.walk)
          if(route===owner&&Math.min(Math.abs(node.s-a.s),Math.abs(node.s-b.s))<=radius+edge)continue
          if(segmentSq(x,z,a.x,a.z,b.x,b.z)<(radius+edge)**2)return false
        }
        for(const b of cell.buildings)if(touches(node,radius,b))return false
      }
    return true
  }
  addObject(x:number,z:number,radius:number,temporary=false) {
    const key=cellKey(Math.floor(x/GRID),Math.floor(z/GRID))
    let cell=this.cells.get(key)
    if(!temporary&&!cell?.roads.length)return
    if(!cell)this.cells.set(key,cell={roads:[],buildings:[]})
    if(!cell.objects)cell.objects=[]
    const objects=cell.objects
    const item={x,z,radius}
    objects.push(item)
    if(temporary)return ()=>{
      const index=objects.indexOf(item)
      if(index>=0)objects.splice(index,1)
    }
  }
  /** Test props placed by the street worker, including neighboring grid cells. */
  objectNear(x:number,z:number,radius:number) {
    const reach=radius+2
    for(let i=Math.floor((x-reach)/GRID);i<=Math.floor((x+reach)/GRID);i++)
      for(let j=Math.floor((z-reach)/GRID);j<=Math.floor((z+reach)/GRID);j++){
        const list=this.cells.get(cellKey(i,j))?.objects
        if(list?.some(o=>distanceSq(x,z,o.x,o.z)<(radius+o.radius)**2))return true
      }
    return false
  }
  /** Anticipatory lateral steering in the walker's local frame. */
  steer(x:number,z:number,dx:number,dz:number) {
    const cell=this.cells.get(cellKey(Math.floor((x+dx)/GRID),Math.floor((z+dz)/GRID)))
    if(!cell?.objects)return 0
    let turn=0
    for(const obj of cell.objects) {
      const ox=obj.x-x,oz=obj.z-z
      const forward=ox*dx+oz*dz
      const r=obj.radius+.38
      if(forward< -r||forward>r+1.42)continue
      const side=oz*dx-ox*dz
      if(Math.abs(side)>=r)continue
      const weight=(r+.16-Math.abs(side))*clamp(1.75+r-forward)
      if(weight>Math.abs(turn))turn=side>0?-weight:weight
    }
    return turn
  }
}

export type RoadCell = {
  x: number, z: number, tile: GeoTile, urban: number, routes: Route[], barriers: Barriers
}

function touches({x,z}:RoadNode,radius:number,{points:p,holes}:GeoPolygon) {
  if(inPolygon(x,z,p,holes))return true
  let first=0,hole=0
  while(first<p.length){
    const end=holes&&hole<holes.length?2*holes[hole++]:p.length
    for(let i=first,j=end-2;i<end;j=i,i+=2)
      if(segmentSq(x,z,p[i],p[i+1],p[j],p[j+1])<radius*radius)return true
    first=end
  }
  return false
}

/** The map splits a street at both survey way boundaries and tile edges.
 * Only round real dead ends. A driveway entering a lot or a portal stays
 * open even where no ground-level drivable segment follows it. */
export function roadEnds({tile,routes,barriers,x,z}:RoadCell,fillPathJoints=true) {
  const ends=new Set<RoadNode>()
  const portals=tile.roads.filter(r=>r.bridge||r.tunnel)
  const cover=tile.areas.filter(a=>a.kind==='parking'||a.kind==='water'||a.kind==='industrial')
  for(const r of routes){
    const {kind,bridge}=r.road,trail=kind==='trail'
    if(bridge||(!trail&&kind!=='service'&&kind!=='residential'))continue
    const radius=trail?r.curb:r.curb+(r.walk||VERGE)
    const first=r.nodes[0],last=r.nodes[r.nodes.length-1]
    // Leave wide carriageways and mapped turning circles as surveyed.
    if(!trail&&(r.curb>6||distanceSq(first.x,first.z,last.x,last.z)<radius*radius))continue
    for(const node of [first,last]){
      if(node.crossing||Math.max(Math.abs(node.x-x),Math.abs(node.z-z))+radius>=tile.size*.5)continue
      // At a path junction the round tip fills the gap between angled legs.
      if(!trail||!fillPathJoints){
        if(!barriers.openEnd(r,node,radius))continue
        if(portals.some(({points:p})=>distanceSq(node.x,node.z,p[0],p[1])<radius*radius||
          distanceSq(node.x,node.z,p[p.length-2],p[p.length-1])<radius*radius))continue
        if(cover.some(a=>touches(node,radius,a)))continue
      }
      ends.add(node)
    }
  }
  return ends
}

export function makeCell(tile: GeoTile, urban=urbanFactor(tile)): RoadCell {
  const routes = makeRoutes(tile,urban)
  return {tile,urban,routes,x: (tile.tx+.5)*tile.size, z:(tile.tz+.5)*tile.size,
    barriers:new Barriers(routes,tile.buildings)}
}

export function cellDist2(cell: RoadCell, px: number, pz: number) {
  return distanceSq(px,pz,clamp(px,cell.x-256,cell.x+256),clamp(pz,cell.z-256,cell.z+256))
}
