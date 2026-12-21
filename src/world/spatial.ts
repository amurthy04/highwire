import type { Building, GeoArea, GeoPolygon, GeoTile } from '../geo/types'
import type { MotionWorld, MotionBuilding } from '../motion/types'
import { DETAIL_SIZE } from '../geo/types'
import { terrain,waterDatum,coastAt } from '../terrain'
import {roofSupport} from '../city/pitched'

export type Point2={x:number;z:number}
export function contains(poly:GeoPolygon,x:number,z:number) {
  const {points:p,holes}=poly
  let inside=false
  for(let r=0,s=0;r<=(holes?.length??0);r++){
    const e=holes?.[r]!==undefined?holes[r]*2:p.length
    for(let i=s,j=e-2;i<e;j=i,i+=2) {
      if((p[i+1]>z)!==(p[j+1]>z)&&x<(p[j]-p[i])*(z-p[i+1])/(p[j+1]-p[i+1])+p[i])inside=!inside
    }
    s=e
  }
  return inside
}
interface RecordBounds {
  building:MotionBuilding
  x0:number;x1:number;z0:number;z1:number
  last:number
}
function boundsOf(building:MotionBuilding):RecordBounds {
  const points=building.points
  let x0=Infinity,z0=Infinity,x1=-Infinity,z1=-Infinity
  for(let j=0;j<points.length;j+=2) {
    const x=points[j],z=points[j+1]
    x0=Math.min(x0,x);x1=Math.max(x1,x)
    z0=Math.min(z0,z);z1=Math.max(z1,z)
  }
  return {building,x0,x1,z0,z1,last:-1}
}
/** A thin rim on the dry side of each surveyed seawall. It is solid
 * enough to vault or run up. Web selection skips these faces. */
function retainingWalls(tile:GeoTile):MotionBuilding[]{
  const x0=tile.tx*tile.size,z0=tile.tz*tile.size
  const coast=coastAt(x0,z0),result:MotionBuilding[]=[]
  if(!coast)return result
  const {walls:p}=coast
  for(let i=0;i<p.length;i+=4){
    const ax=coast.x+p[i]/16,az=coast.z+p[i+1]/16
    const bx=coast.x+p[i+2]/16,bz=coast.z+p[i+3]/16
    const x=(ax+bx)/2,z=(az+bz)/2
    // Grid faces split exactly at tile boundaries. Each span has one owner.
    if(x<x0||z<z0||x>=x0+tile.size||z>=z0+tile.size)continue
    const a=terrain(ax,az)+.135,b=terrain(bx,bz)+.135,height=Math.max(a,b)
    if(height<.62)continue
    const dx=bx-ax,dz=bz-az,len=Math.hypot(dx,dz)
    if(len<.04)continue
    const nx=-dz/len*.124,nz=dx/len*.124
    const direction=coast.sea(x+nx,z+nz)?-1:1
    const u=nx*direction,v=nz*direction
    result.push({
      id:-4000000000000-(tile.tx+tile.tz*8192)*65536-i/4,
      points:[ax,az,bx,bz,bx+u,bz+v,ax+u,az+v],
      base:-.08,height,roofY:[a,b,b,a],anchorable:false
    })
  }
  return result
}

const CELL=32
const index=(x:number,z:number)=>z*131072+x
export class SpatialIndex implements MotionWorld {
  perches?:MotionWorld['perches']
  relief?:MotionWorld['relief']
  obstacles?:MotionWorld['obstacles']
  grade?:(x:number,z:number,terrain:number)=>number
  private bins=new Map<number,RecordBounds[]>()
  private touches=new Map<object,RecordBounds[]>()
  private cells=new Map<number,GeoArea[]>()
  private counter=1
  private lastX=Infinity
  private lastZ=Infinity
  private lastWet=false

  add(tile:GeoTile){
    if(tile.lod!=='detail')return
    const walls=retainingWalls(tile)
    const buildings=tile.buildings.map(roofSupport)
    this.register(tile,walls.length?[...buildings,...walls]:buildings)
    this.cells.set(index(tile.tx,tile.tz),tile.areas.filter(a=>a.kind==='water'))
    this.lastX=Infinity
  }
  remove(tile:GeoTile){
    if(tile.lod!=='detail')return
    this.unregister(tile)
    this.cells.delete(index(tile.tx,tile.tz))
    this.lastX=Infinity
  }
  register(owner:object, buildings:readonly (Building|MotionBuilding)[]){
    this.unregister(owner)
    const records=buildings.map(boundsOf)
    this.touches.set(owner,records)
    for(const b of records) {
      for(let i=Math.floor(b.x0/CELL);i<=Math.floor(b.x1/CELL);i++) {
        for(let j=Math.floor(b.z0/CELL);j<=Math.floor(b.z1/CELL);j++) {
          const id=index(i,j)
          const arr=this.bins.get(id)
          if(arr)arr.push(b)
          else this.bins.set(id,[b])
        }
      }
    }
  }
  unregister(owner:object) {
    const records=this.touches.get(owner)
    if(!records)return
    this.touches.delete(owner)
    for(const b of records) {
      for(let i=Math.floor(b.x0/CELL);i<=Math.floor(b.x1/CELL);i++) {
        for(let j=Math.floor(b.z0/CELL);j<=Math.floor(b.z1/CELL);j++) {
          const id=index(i,j),arr=this.bins.get(id)!
          const pos=arr.indexOf(b)
          if(pos>=0){
            arr[pos]=arr[arr.length-1]
            arr.pop()
          }
          if(arr.length===0)this.bins.delete(id)
        }
      }
    }
  }
  water(x:number,z:number) {
    if(this.lastX===x && this.lastZ===z)return this.lastWet
    this.lastX=x;this.lastZ=z
    const list=this.cells.get(index(Math.floor(x/DETAIL_SIZE),Math.floor(z/DETAIL_SIZE)))
    if(list)for(const a of list)if(contains(a,x,z))return this.lastWet=true
    return this.lastWet=false
  }
  floor(x:number,z:number) {
    if(this.water(x,z))return waterDatum(x,z)+.225
    const ground=terrain(x,z)
    return this.grade?this.grade(x,z,ground):ground+.135
  }
  query(x:number,z:number,radius:number) {
    const list:MotionBuilding[]=[]
    const tag=++this.counter
    const x0=x-radius,x1=x+radius,z0=z-radius,z1=z+radius
    for(let i=Math.floor(x0/CELL);i<=Math.floor(x1/CELL);i++) {
      for(let j=Math.floor(z0/CELL);j<=Math.floor(z1/CELL);j++) {
        const records=this.bins.get(index(i,j))
        if(!records)continue
        for(const entry of records) {
          if(entry.last===tag)continue
          entry.last=tag
          if(entry.x0>x1 || entry.x1<x0 || entry.z0>z1 || entry.z1<z0)continue
          list.push(entry.building)
        }
      }
    }
    return list
  }
}
