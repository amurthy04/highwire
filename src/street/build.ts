import type { GeoTile } from '../geo/types'
import type { Quality } from '../environment'
import { type RoadCell } from './network'
import { streets, farBridges } from './surfaces'
import { planting, type Tree } from './planting'
import { sites, type Site } from './sites'
import { decodeSites, decodeTrees, pack, type Built } from './transfer'
import { furnishFrontage,roadFrontage } from './frontage'

type Assemble=(surface:Float32Array,trees:Tree[],props:Site[])=>void
interface Job { tile:GeoTile, cell?:RoadCell, assemble:Assemble, skip:boolean }

/** Keep one worker busy while the frame thread retains the living road graph.
 * A task with a released tile never attaches a second copy or keeps that tile
 * in the scene. A synchronous path also supports browsers without workers. */
export class StreetBuilder {
  private worker?:Worker
  private current?:Job
  private jobs:Job[]=[]
  private waiting:(()=>void)[]=[]
  constructor(private quality:Quality) {
    if(typeof Worker==='undefined')return
    try {
      const worker=new Worker(new URL('./worker.ts',import.meta.url),{type:'module',name:'streets'})
      this.worker=worker
      worker.onmessage=({data}:MessageEvent<Built|{failed:boolean,reason:string}>)=>{
        const job=this.current
        this.current=undefined
        if(job&&!job.skip) {
          if('failed' in data)this.compile(job)
          else job.assemble(data.vertices,decodeTrees(data.trees),decodeSites(data.sites))
        }
        this.next()
      }
      worker.onerror=(event)=>{
        event.preventDefault()
        worker.terminate()
        this.worker=undefined
        const job=this.current
        this.current=undefined
        if(job&&!job.skip)this.compile(job)
        this.next()
      }
    } catch { this.worker=undefined }
  }
  get pending() { return this.jobs.length+(this.current?1:0) }
  whenSettled() {
    if(!this.pending)return Promise.resolve()
    return new Promise<void>(resolve=>this.waiting.push(resolve))
  }
  submit(tile:GeoTile,cell:RoadCell|undefined,assemble:Assemble) {
    if(!cell&&!tile.roads.some(road=>road.bridge&&!road.tunnel))return
    if(cell)roadFrontage(cell)
    const finish:Assemble=(surface,trees,objects)=>{
      assemble(surface,trees,objects)
      if(cell&&this.quality!=='low'&&cell.urban>=.56)furnishFrontage(cell,trees,objects)
    }
    this.jobs.push({tile,cell,assemble:finish,skip:false})
    this.next()
  }
  release(tile:GeoTile) {
    if(this.current?.tile===tile)this.current.skip=true
    const index=this.jobs.findIndex(job=>job.tile===tile)
    if(index>=0)this.jobs.splice(index,1)
  }
  private compile(job:Job) {
    const {tile,cell}=job
    const trees=cell?planting(cell):[]
    job.assemble(cell?streets(cell,this.quality):farBridges(tile,this.quality),trees,cell?sites(cell,trees):[])
  }
  private next() {
    if(this.current)return
    while(this.jobs.length) {
      const job=this.jobs.shift()!
      if(this.worker) {
        this.current=job
        const request=pack(job.tile,job.cell,this.quality)
        this.worker.postMessage(request,[request.inputs.buffer])
        return
      }
      this.compile(job)
    }
    for(const done of this.waiting)done()
    this.waiting.length=0
  }
  dispose() {
    this.worker?.terminate()
    this.worker=undefined
    this.current=undefined
    this.jobs.length=0
    this.next()
  }
}
