import {build, type Job, type PackedBatch} from './kernel'
import {generateHorizon, type HorizonJob} from './horizon'
import {dress, type CachedParcel, type DressJob} from './detail'
import type {Building} from '../geo/types'
import type {DisplaySurface} from './geometry'
import {plan,type BuildingPlan} from './style'
import {PanelRuns,trim,type TrimJob,type PanelStore} from './profiles'

const active=new Map<number,Building[]>()
const reflectors=new WeakMap<Building,BuildingPlan>()
const forms=new Map<number,CachedParcel[]>()
const panels=new Map<number,PanelStore>()

function transferBatches(batches:PackedBatch[]) {
  const transfer:Transferable[]=[]
  for(const b of batches){
    if(b.relief)transfer.push(b.relief.buffer)
    transfer.push(b.position.buffer,b.normal.buffer,b.uv.buffer,b.tint.buffer,b.panel.buffer,b.span.buffer,b.triangles.buffer)
  }
  return transfer
}

self.onmessage = ({data}:MessageEvent<Job | HorizonJob | DressJob | TrimJob | {kind:'release';id:number}>)=>{
  if ('kind' in data) {
    if (data.kind==='release') {
      active.delete(data.id)
      forms.delete(data.id)
      panels.delete(data.id)
    } else if (data.kind==='trim') {
      const output=trim(data,panels.values())
      const transfer:Transferable[]=[]
      for(const g of output.groups)transfer.push(g.matrix.buffer,g.attributes.buffer,g.tint.buffer)
      self.postMessage(output,{transfer})
    } else if (data.kind==='dress') {
      const details=dress(data,forms.values())
      self.postMessage(details,{transfer:transferBatches(details.batches)})
    } else {
      const field=generateHorizon(data,active.values(),reflectors)
      const transfer:Transferable[]=[field.pixels.buffer]
      if(field.planes) transfer.push(field.planes.buffer)
      self.postMessage(field,{transfer})
    }
    return
  }
  const parcels:CachedParcel[]=[]
  if (data.detail) {
    active.set(data.id,data.buildings)
    forms.set(data.id,parcels)
  }
  const displays:DisplaySurface[]=[]
  const runs=data.detail&&data.quality!=='low'?new PanelRuns():undefined
  const output=build(data,parcels,displays,runs)
  if(runs&&!output.error)panels.set(data.id,runs.finish())
  for (const {s,b} of parcels) reflectors.set(b,s)
  if(data.detail)for (const b of data.buildings)
    if ('style' in b) reflectors.set(b,plan(b))
  // Append displays after authored buildings. Each display has its own
  // moving highlight, which the building plan cannot infer from its ID.
  for(const item of displays) {
    const s=plan(item)
    s.seed=item.displaySeed
    reflectors.set(item,s)
    data.buildings.push(item)
  }
  self.postMessage(output,{transfer:transferBatches(output.batches)})
}
