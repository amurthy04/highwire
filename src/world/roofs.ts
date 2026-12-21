import type { Building, GeoTile } from '../geo/types'
import { DISTANT_SIZE } from '../geo/types'

type RoofIndex = {tiles:string[];stats:{processed:number;roofs:number;vertices:number}}
let catalog:Promise<Set<string>>|undefined
const groups=new Map<string,Promise<RoofCell|null>>()

/** Compact index into a district's original survey. Coordinates are only
 * expanded for buildings that still match the current footprint survey. */
export class RoofCell {
  readonly records=new Map<number,number>()
  readonly view:DataView
  constructor(readonly x:number,readonly z:number,data:ArrayBuffer) {
    const view=this.view=new DataView(data)
    let i=0
    while(i<view.byteLength) {
      const id=view.getUint32(i,true), count=view.getUint16(i+4,true), vertices=view.getUint16(i+6,true)
      this.records.set(id,i+4)
      i+=8
      for(let j=0;j<count;j++) i+=2+view.getUint16(i,true)*2
      i+=vertices*6
    }
    if(i!==view.byteLength) throw new Error('Truncated 3D roof data')
  }

  read(building:Building):Building[] | null {
    if(!building.doittId || (building.year && building.year>2015))return null
    const at=this.records.get(building.doittId)
    if(at===undefined)return null
    const v=this.view, count=v.getUint16(at,true)
    let cursor=at+4
    for(let j=0;j<count;j++) cursor+=2+v.getUint16(cursor,true)*2
    const parts:Building[]=[]
    let head=at+4, high=0,areaSum=0
    let x0=Infinity,z0=Infinity,x1=-Infinity,z1=-Infinity
    const base=building.ground??building.base
    for(let j=0;j<count;j++){
      const rings=v.getUint16(head,true)
      head+=2
      const points:number[]=[],roofs:number[]=[],holes:number[]=[]
      let maxY=0,area=0
      for(let k=0;k<rings;k++) {
        const n=v.getUint16(head,true)
        head+=2
        const start=roofs.length
        for(let a=0;a<n;a++) {
          const x=this.x+v.getInt16(cursor,true)*.1
          const z=this.z+v.getInt16(cursor+2,true)*.1
          const y=base+v.getInt16(cursor+4,true)*.05
          cursor+=6
          if(roofs.length>start && points[points.length-2]===x && points[points.length-1]===z)continue
          points.push(x,z)
          roofs.push(Math.max(base+.05,y))
          maxY=Math.max(y,maxY)
        }
        const end=roofs.length
        let a=0
        for(let p=start,q=end-1;p<end;q=p++)
          a+=points[q*2]*points[p*2+1]-points[p*2]*points[q*2+1]
        if(Math.abs(a)<.05 || end-start<3) {
          points.length=start*2
          roofs.length=start
          continue
        }
        if(start)holes.push(start)
        area+=(start?-1:1)*Math.abs(a)
        if((a<0)===(start===0)) {
          for(let p=start,q=end-1;p<q;p++,q--) {
            const x=points[p*2],z=points[p*2+1],y=roofs[p]
            points[p*2]=points[q*2];points[p*2+1]=points[q*2+1];roofs[p]=roofs[q]
            points[q*2]=x;points[q*2+1]=z;roofs[q]=y
          }
        }
      }
      if(points.length<6 || area<=.04 || maxY<=base+.25) continue
      high=Math.max(high,maxY)
      areaSum+=area
      for(let n=0;n<points.length;n+=2) {
        x0=Math.min(x0,points[n]);z0=Math.min(z0,points[n+1])
        x1=Math.max(x1,points[n]);z1=Math.max(z1,points[n+1])
      }
      parts.push({...building,height:maxY,roof:'flat',roofY:roofs,points,holes:holes.length?holes:undefined})
    }
    if(!parts.length)return null
    const p=building.points, n=(building.holes?.[0]??p.length/2)*2
    let size=0,left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity
    for(let j=0,q=n-2;j<n;q=j,j+=2) {
      left=Math.min(left,p[j]);right=Math.max(right,p[j])
      top=Math.min(top,p[j+1]);bottom=Math.max(bottom,p[j+1])
      size+=p[q]*p[j+1]-p[j]*p[q+1]
    }
    // Exclude replaced lots and major structural changes between vintages.
    const overlap=(Math.min(x1,right)-Math.max(x0,left))*(Math.min(z1,bottom)-Math.max(z0,top))
    if(x0>=right || z0>=bottom || x1<=left || z1<=top) return null
    if(overlap < Math.max(.1,(right-left)*(bottom-top))*.48) return null
    if(areaSum<Math.abs(size)*.4 || areaSum>Math.abs(size)*2.25) return null
    if(high-base < (building.height-base)*.52 || high-base > (building.height-base)*2.2+8)return null
    return parts
  }
}

export async function loadRoofs(tx:number,tz:number) {
  const key=tx+'_'+tz
  catalog??=fetch('/roofs/index.json').then(async res=>{
    if(!res.ok)throw new Error('NYC 3D survey catalog unavailable')
    const data:RoofIndex=await res.json()
    return new Set(data.tiles)
  }).catch(e=>{catalog=undefined;throw e})
  if(!(await catalog).has(key)) return null
  let req=groups.get(key)
  if(req)groups.delete(key)
  else req=fetch('/roofs/'+key+'.roof').then(async r=>{
    if(!r.ok||!r.body)throw new Error('Could not load relief for '+key)
    const data=await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
    return new RoofCell((tx+.5)*DISTANT_SIZE,(tz+.5)*DISTANT_SIZE,data)
  }).catch(e=>{groups.delete(key);throw e})
  groups.set(key,req)
  if(groups.size>16)groups.delete(groups.keys().next().value!)
  return req
}

export function applySurveys(tile:GeoTile,cell:RoofCell|null):GeoTile {
  if(!cell || tile.lod!=='detail') return tile
  const buildings:Building[]=[]
  for(const b of tile.buildings) {
    const matches=cell.read(b)
    if(matches) buildings.push(...matches)
    else buildings.push(b)
  }
  return {...tile,buildings}
}
