import type {Mesh,Scene} from 'three'
import {DETAIL_SIZE as W,type GeoTile} from '../geo/types'
import type {Quality} from '../environment'
import type {PackedBatch} from './kernel'
import {cells,exclusions,lotKey,type LotsJob,type LotsResult} from './lots'

type Cell={
  region:number
  x:number;z:number
  skip:Uint32Array
  task?:number
  done:boolean
  range:number
  mesh?:Mesh
  count:number
  failures:number
}

/** A secondary, low-priority worker restores the smaller real footprints
 * in the gap between the walkable blocks and the landmark skyline. The
 * full model of a cell and this substitute are never visible together. */
export class Neighbourhood {
  private cells=new Map<number,Cell>()
  private active=new Map<number,Cell>()
  private queue:Cell[]=[]
  private worker?:Worker
  private serial=0
  private range:number
  private x=NaN
  private z=NaN
  private stale=true
  constructor(private scene:Scene,private quality:Quality,private cover:Set<number>,
    private unpack:(batch:PackedBatch)=>Mesh) {
    this.range=quality==='low'?2210:quality==='medium'?2930:3820
    if(typeof Worker==='undefined')return
    try {
      const worker=this.worker=new Worker(new URL('./lotsWorker.ts',import.meta.url),{type:'module',name:'Highwire neighbourhoods'})
      worker.onmessage=({data}:MessageEvent<LotsResult>)=>this.accept(data)
      worker.onerror=e=>{
        console.warn('Local footprint worker unavailable. Keeping the skyline.',e.message)
        this.dispose()
      }
    } catch(e){console.warn('Local footprint worker unavailable.',e)}
  }
  get pending(){return this.queue.length+this.active.size+(this.stale&&this.worker?1:0)}
  get stats(){
    let count=0,meshes=0
    for(const b of this.cells.values())if(b.mesh?.visible){count+=b.count;meshes++}
    return {count,meshes,pending:this.pending}
  }
  add(region:number,raw:GeoTile,culled:readonly number[]){
    if(!this.worker)return
    const skip=exclusions(raw,culled)
    for(let j=0;j<cells;j++)for(let i=0;i<cells;i++){
      const x=raw.tx*cells+i,z=raw.tz*cells+j,id=lotKey(x,z)
      const old=this.cells.get(id)
      if(old)this.drop(old)
      this.cells.set(id,{region,x,z,skip:Uint32Array.from(skip[i+j*cells]),done:false,range:Infinity,count:0,failures:0})
    }
    this.stale=true
  }
  remove(region:number){
    for(const [key,b] of this.cells)if(b.region===region){
      this.drop(b)
      this.cells.delete(key)
    }
    this.stale=true
  }
  show(key:number,visible:boolean) {
    const b=this.cells.get(key)
    if(b?.mesh)b.mesh.visible=visible
    this.stale=true
  }
  private drop(b:Cell){
    b.done=false
    b.task=undefined
    b.count=0
    if(b.mesh){
      this.scene.remove(b.mesh)
      b.mesh.geometry.dispose()
      b.mesh=undefined
    }
  }
  update(x:number,z:number){
    if(!this.worker||!this.stale&&Math.hypot(x-this.x,z-this.z)<105)return
    this.x=x;this.z=z
    this.stale=false
    const queue=this.queue
    queue.length=0
    for(const [id,b] of this.cells){
      const dx=Math.max(0,Math.abs((b.x+.5)*W-x)-W*.5)
      const dz=Math.max(0,Math.abs((b.z+.5)*W-z)-W*.5)
      const range=b.range=Math.hypot(dx,dz)
      if(range>this.range+255){if(b.done||b.task)this.drop(b);continue}
      if(range<=this.range&&!b.done&&!b.task&&!this.cover.has(id)&&b.failures<2)queue.push(b)
    }
    queue.sort((a,b)=>b.range-a.range)
    this.advance()
  }
  private advance(){
    const worker=this.worker
    if(!worker)return
    while(this.active.size<2&&this.queue.length){
      const b=this.queue.pop()!,{x,z}=b,key=lotKey(x,z)
      if(this.cover.has(key)||this.cells.get(key)!==b||b.task||b.done)continue
      const id=b.task=++this.serial
      this.active.set(id,b)
      const job:LotsJob={id,x,z,quality:this.quality,represented:b.skip}
      worker.postMessage(job)
    }
  }
  private accept(r:LotsResult){
    const b=this.active.get(r.id)
    this.active.delete(r.id)
    if(b&&b.task===r.id){
      b.task=undefined
      if(r.error) {
        if(++b.failures===1)this.queue.unshift(b)
        else console.warn('No small footprints for cell',b.x,b.z,r.error)
      } else {
        b.done=true
        if(r.batch){
          const mesh=b.mesh=this.unpack(r.batch)
          b.count=r.count
          mesh.visible=!this.cover.has(lotKey(b.x,b.z))
          mesh.name='Neighbourhood '+b.x+'/'+b.z
          this.scene.add(mesh)
        }
      }
    }
    this.advance()
  }
  dispose(){
    this.worker?.terminate()
    this.worker=undefined
    this.queue.length=0
    this.active.clear()
    for(const b of this.cells.values())this.drop(b)
    this.cells.clear()
  }
}
