import {DETAIL_SIZE,DISTANT_SIZE,type GeoTile,type Building} from '../geo/types'
import type {Quality} from '../environment'
import type {PackedBatch} from './kernel'
import {footprint} from './style'

export type LotsJob={id:number;x:number;z:number;quality:Quality;represented:Uint32Array}
export type LotsResult={id:number;count:number;batch?:PackedBatch;error?:string}
export const cells=DISTANT_SIZE/DETAIL_SIZE
export const lotKey=(x:number,z:number)=>x+z*65536

/** Use unmodified survey ownership, including buildings removed for hand-
 * modelled landmarks. Only the explicit LOD culls are eligible a second time.
 * IDs are local to the binary files and cannot be inferred from geometry. */
export function exclusions(raw:GeoTile,culled:readonly number[]){
  const hidden=new Set(culled)
  const lists=Array.from({length:cells*cells},()=>[] as number[])
  for(const b of raw.buildings)if(!hidden.has(b.id)){
    const x=(b.ownerX??Math.floor(b.points[0]/DETAIL_SIZE))-raw.tx*cells
    const z=(b.ownerZ??Math.floor(b.points[1]/DETAIL_SIZE))-raw.tz*cells
    lists[x+z*cells]?.push(b.id)
  }
  return lists
}

/** The outer skyline deliberately drops most terraces and small pitched
 * roofs. Restore these from the original high-resolution footprints, in
 * stable lots, before a block reaches the detailed street layer. */
export function infillLots(buildings:Building[],represented:Uint32Array,quality:Quality){
  const seen=new Set(represented),result:Building[]=[]
  const threshold=quality==='low'?58:quality==='medium'?36:19
  for(const b of buildings) {
    if(seen.has(b.id)||b.height<2.3||b.points.length<6)continue
    if(!b.part&&b.height<14&&footprint(b).area<threshold)continue
    result.push(b)
  }
  return result
}
