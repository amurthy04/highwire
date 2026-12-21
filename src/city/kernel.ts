import type {Quality} from '../environment'
import type {MotionBuilding} from '../motion/types'
import {DETAIL_SIZE, type Building} from '../geo/types'
import {Batch,emitBuilding,resolveSeams,type DisplaySurface} from './geometry'
import {footprint, hash, plan, type BuildingPlan} from './style'
import type {CachedParcel} from './detail'
import {billboardCases} from './signage'
import {duffySquare} from './theatre'
import {skylineRoof} from './skyline'
import type {PanelRuns} from './profiles'
import type {Seams} from './seams'

export type Job = {
  id:number
  tx:number
  tz:number
  detail:boolean
  buildings:Building[]
  quality:Quality
  joins?:Seams[]
}

export interface PackedBatch {
  x:number
  z:number
  position:Float32Array
  normal:Int8Array
  uv:Float32Array
  tint:Uint8Array
  panel:Uint8Array
  span:Uint8Array
  triangles:Uint16Array|Uint32Array
  bounds:number[]
  relief?:Float64Array
  forms?:MotionBuilding[]
  displays?:DisplaySurface[]
}

export type Result = {id:number; batches:PackedBatch[]; error?:string; culled?:number[]}

export function pack(batch:Batch,x:number,z:number):PackedBatch {
  const g=batch.build()
  const a=g.attributes
  return {
    x,z,position:a.position.array as Float32Array,normal:a.normal.array as Int8Array,
    uv:a.uv.array as Float32Array,tint:a.tint.array as Uint8Array,
    panel:a.panel.array as Uint8Array,span:a.span.array as Uint8Array,triangles:g.index!.array as Uint16Array|Uint32Array,
    relief:batch.relief.length?new Float64Array(batch.relief):undefined,
    forms:batch.forms.length?batch.forms:undefined,
    displays:batch.displays.length?batch.displays:undefined,
    bounds:[...g.boundingSphere!.center.toArray(),g.boundingSphere!.radius]
  }
}

function keep(b:Building,quality:Quality) {
  if ('style' in b) return true
  const h=b.height-(b.ground??0)
  if (h>=50 || quality==='high' && h>18) return true
  const r=hash(b.parentId??b.id)
  if (quality==='low') return h>33 || h>18 && r<.21 || r<.05
  if (quality==='medium') return h>24 || h>12 && r<.48 || r<.18
  return r<.68
}

/** A low campus skyline can vanish almost entirely under a height cut.
 * Retain its largest halls and neighbouring buildings when the coarse
 * tile is sparse, using one selection across all three quality levels. */
function campusBlocks(buildings:Building[]) {
  if(buildings.length>1080)return
  let halls=0,existing=0
  for(const b of buildings){
    if(b.kind==='institutional')halls++
    // Taller masses already fill more of the horizon.
    if(keep(b,'low'))existing+=b.points.length*(b.height-(b.ground??0)>45?3:1.5)
  }
  if(halls<Math.max(8,.02*buildings.length)||existing>3300)return
  const groups=new Map<number,{id:number;area:number;score:number;cost:number}>()
  for(const b of buildings){
    if(keep(b,'low'))continue
    const id=b.parentId??b.id
    let group=groups.get(id)
    if(!group)groups.set(id,group={id,area:0,score:0,cost:0})
    const h=b.height-(b.ground??0)
    const area=footprint(b).area
    group.area+=area
    group.score+=area*Math.min(h,24)*(b.kind==='institutional'?1.4:1)
    // A coarse shell needs roughly three triangles per footprint edge.
    // Allow extra room for gables, holes and setback walls.
    group.cost+=2*b.points.length
  }
  const ranked=[...groups.values()].filter(g=>g.area>280&&g.score>3200)
  ranked.sort((a,b)=>b.score-a.score||a.id-b.id)
  const chosen=new Set<number>()
  let remaining=Math.min(3100,750+halls*34,4700-existing)
  for(const g of ranked)if(g.cost<=remaining){
    chosen.add(g.id)
    remaining-=g.cost
  }
  return chosen
}

export function build(job:Job, parcels?:CachedParcel[],displays?:DisplaySurface[],runs?:PanelRuns):Result {
  const {id,tx,tz,buildings,detail,quality}=job
  const batches:PackedBatch[]=[],culled:number[]=[]
  try {
    if (detail) {
      // Individual surveyed patches belonging to a common building use the
      // same architectural era, cladding and tint. Let the tallest part lead.
      const seams=resolveSeams(buildings,true,job.joins)
      const leaders=new Map<number,Building>()
      for (const b of buildings) {
        if ('style' in b || !b.roofY && !b.parentId) continue
        const id=b.parentId??b.id
        const current=leaders.get(id)
        if (!current || current.height<b.height) leaders.set(id,b)
      }
      const plans=new Map<number,BuildingPlan>()
      for (const [id,b] of leaders) plans.set(id,plan(b))
      const batch=new Batch()
      for (const b of buildings) {
        // Bespoke tower shafts carry their own surveyed fins, reveals and
        // pressure plates. Leave the shared atlas on the wall behind them.
        batch.runs='customTrim' in b&&b.customTrim===true?undefined:runs
        if(duffySquare(batch,b))continue
        const seam=seams.get(b)
        const s=emitBuilding(batch,b,true,seam,plans.get(b.parentId??b.id))
        if(s && !('style' in b)) {
          if (parcels) {
            if (s.area>=34) parcels.push({b,s,seams:seam})
            // High-rise setbacks can be as small as a single window bay.
            // Keep just their edges for close dressing, never rooftop gear.
            else if (quality==='high' && b.roofY && seam && s.h>61 && s.area>=1.2)
              parcels.push({b,s,seams:seam,coping:true})
          }
          billboardCases(batch,b,s)
        }
      }
      if(displays) displays.push(...batch.displays)
      if (batch.size) batches.push(pack(batch,tx,tz))
    } else {
      // A coarse tile spans several detail cells. Keep their geometry
      // separate so the near layer can replace one cell without overdraw.
      const buckets=new Map<number,{x:number;z:number;parts:Building[]}>()
      const styles=new Map<Building,BuildingPlan>()
      const campus=campusBlocks(buildings)
      for (const b of buildings) {
        if (!keep(b,quality)&&!campus?.has(b.parentId??b.id)){culled.push(b.id);continue}
        const x=b.ownerX??Math.floor(b.points[0]/DETAIL_SIZE)
        const z=b.ownerZ??Math.floor(b.points[1]/DETAIL_SIZE)
        const key=x+z*65536
        let bucket=buckets.get(key)
        if (!bucket) {
          bucket={x,z,parts:[]}
          buckets.set(key,bucket)
        }
        const crown=quality!=='low'&&b.height-(b.ground??0)>=102&&skylineRoof(b)
        if(crown) {
          const style=plan(b,false)
          for(const p of crown)styles.set(p,style)
          bucket.parts.push(...crown)
        } else bucket.parts.push(b)
      }
      for(const {x,z,parts} of buckets.values()){
        // Only a retained neighbour from this replacement cell may cover
        // a wall. Otherwise changing detail level could open a hole.
        const seams=resolveSeams(parts,false),batch=new Batch()
        for(const b of parts)emitBuilding(batch,b,false,seams.get(b),styles.get(b))
        if(batch.size) batches.push(pack(batch,x,z))
      }
    }
    return culled.length?{id,batches,culled}:{id,batches}
  } catch (e) {
    return {id,batches:[],error:String(e)}
  }
}
