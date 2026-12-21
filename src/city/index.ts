import {Neighbourhood} from './neighbourhood'
import {BoardLights} from './emitter'
import * as THREE from 'three'
import type {Quality} from '../environment'
import type {GeoTile} from '../geo/types'
import type {MotionBuilding} from '../motion/types'
import {Batch,emitBuilding} from './geometry'
import {sharedFacades,wings,type Seams,type WallGrid} from './seams'
import type {ArchitecturePart} from './style'
import {CityMaterial} from './material'
import {District} from './district'
import type {Dressing} from './detail'
import type {HorizonResult} from './horizon'
import type {Job, PackedBatch, Result} from './kernel'
import {Casements} from './casements'
import {Relief} from './relief'
import {PanelRuns,trim,strideFor,type TrimJob,type TrimResult,type PanelStore} from './profiles'
import {contains} from '../world/spatial'
import {terrain} from '../terrain'

export type {ArchitecturePart} from './style'
export {prepareCityLandmarks} from './theatre'

interface TileRecord {
  key:string
  id:number
  tile:GeoTile
  raw:GeoTile
  meshes:THREE.Mesh[]
  complete:boolean
  props?:boolean
  wings?:WallGrid
  joins?:Map<TileRecord,Seams>
}

function cell(x:number,z:number) { return z*65536+x }
function name(tile:GeoTile) { return tile.lod+'/'+tile.tx+'/'+tile.tz }

function unpack(b:PackedBatch) {
  const g=new THREE.BufferGeometry()
  g.setAttribute('position',new THREE.BufferAttribute(b.position,3))
  g.setAttribute('normal',new THREE.BufferAttribute(b.normal,3,true))
  g.setAttribute('uv',new THREE.BufferAttribute(b.uv,2))
  g.setAttribute('tint',new THREE.BufferAttribute(b.tint,3,true))
  g.setAttribute('panel',new THREE.BufferAttribute(b.panel,4))
  g.setAttribute('span',new THREE.BufferAttribute(b.span,2))
  g.setIndex(new THREE.BufferAttribute(b.triangles,1))
  g.boundingSphere=new THREE.Sphere(new THREE.Vector3().fromArray(b.bounds),b.bounds[3])
  return g
}

/** Streams both full and distant architecture; detailed meshes replace
 * their skyline counterparts atomically as they finish on the worker. */
export class City {
  readonly ready:Promise<void>
  onProps?:(owner:object,forms:MotionBuilding[]|null)=>void
  private readonly dressingOwner={}
  private propsActive=false
  private materials:CityMaterial
  private worker?:Worker
  private sequence=0
  private tiles=new Map<string,TileRecord>()
  private queue:TileRecord[]=[]
  private active?:TileRecord
  private waiting:Array<()=>void>=[]
  private visibleNear=new Set<number>()
  private infill:Neighbourhood
  private skyline=new Map<number,THREE.Mesh>()
  private disposed=false
  private district=new District()
  get probes(){return this.materials.probes}
  readonly boardLights=new BoardLights()
  private accents:THREE.Mesh[]=[]
  private center?:{x:number;z:number}
  private clear?:{x:number;z:number;radius:number}
  private dressDirty=false
  private dressMoved=false
  private dressing=false
  private trimLayer?:Casements
  private readonly contact=new Relief()
  private readonly courses:Float64Array[]=[]

  relief(p:THREE.Vector3,n:THREE.Vector3,gap:number){
    const patch=this.contact
    patch.begin(p,n,gap)
    for(const a of this.courses)patch.courses(a)
    this.trimLayer?.sample(patch)
    return patch.maximum>0?patch:undefined
  }
  private trimOrigin?:THREE.Vector3
  private trimDirty=false
  private trimRunning=false
  private trimSerial=0
  private localPanels=new Map<number,PanelStore>()

  constructor(private scene:THREE.Scene, private quality:Quality) {
    this.materials=new CityMaterial(quality)
    this.infill=new Neighbourhood(scene,quality,this.visibleNear,b=>this.mesh(unpack(b),false,''))
    if(quality!=='low')this.trimLayer=new Casements(scene,this.materials.detail)
    this.ready=this.materials.ready
    if (typeof Worker!=='undefined') {
      try {
        const worker=this.worker=new Worker(new URL('./worker.ts',import.meta.url),
          {type:'module', name:'Highwire architecture'})
        worker.onmessage=({data}:MessageEvent<Result|HorizonResult|Dressing|TrimResult>)=>{
          if (!('kind' in data)) this.accept(data)
          else if (data.kind==='horizon') { this.district.accept(data); this.advance() }
          else if (data.kind==='trim') this.refreshTrim(data)
          else this.refreshDressing(data)
        }
        worker.onerror=error=>{
          console.warn('Architecture worker unavailable, resuming locally.',error.message)
          worker.terminate()
          this.worker=undefined
          this.district.dispose()
          this.dressing=false
          this.trimRunning=false
          this.trimLayer?.reset()
          if (this.active&&!this.queue.includes(this.active)) this.queue.unshift(this.active)
          this.active=undefined
          this.advance()
        }
      } catch (error) {
        console.warn('Using synchronous architecture fallback.',error)
      }
    }
  }

  /** Includes the outstanding local horizon and roof details during preload. */
  get pending() { return this.queue.length+(this.active?1:0)+(this.district.pending?1:0)+(this.dressing?1:0)+
    (this.trimRunning||this.trimDirty?1:0) }

  whenSettled():Promise<void> {
    const architecture=this.pending?new Promise<void>(resolve=>this.waiting.push(resolve)):Promise.resolve()
    return Promise.all([architecture,this.probes.ready,this.materials.roofs.ready]).then(()=>undefined)
  }

  createArchitecture(parts:ArchitecturePart[]):THREE.Mesh {
    const batch=new Batch()
    for (const p of parts) emitBuilding(batch,p,true)
    return this.mesh(batch.build(),true,'Custom architecture')
  }

  private mesh(geometry:THREE.BufferGeometry, detail:boolean, label:string) {
    const o=new THREE.Mesh(geometry,detail?this.materials.detail:this.materials.distant)
    o.castShadow=o.receiveShadow=detail && this.quality!=='low'
    o.name=label
    return o
  }

  private queueDetail(record:TileRecord) {
    if(this.queue.includes(record))return
    const i=this.queue.findIndex(r=>r.tile.lod==='distant')
    if(i>=0)this.queue.splice(i,0,record)
    else this.queue.push(record)
  }

  add(tile:GeoTile,raw:GeoTile=tile) {
    if (this.disposed) return
    const key=name(tile), old=this.tiles.get(key)
    if (old?.tile===tile) return
    if (old) this.remove(old.tile)
    const record:TileRecord={id:++this.sequence,key,tile,raw,meshes:[],complete:false}
    this.tiles.set(key,record)
    if (tile.lod==='detail') {
      this.queueDetail(record)
      record.wings=wings(tile.buildings)
      // A shared podium can straddle a cell boundary. Rebuild only the
      // cell whose exterior changes, retaining the old mesh until ready.
      if(record.wings.size)for(const near of this.tiles.values()){
        if(record===near||!near.wings?.size||Math.abs(tile.tx-near.tile.tx)>1||Math.abs(tile.tz-near.tile.tz)>1)continue
        const [mine,theirs]=sharedFacades(record.wings,near.wings)
        if(mine.size)(record.joins??=new Map()).set(near,mine)
        if(theirs.size){
          (near.joins??=new Map()).set(record,theirs)
          this.queueDetail(near)
        }
      }
    } else this.queue.push(record)
    this.advance()
  }

  private requestDressing() {
    if(!this.worker || this.dressing || !this.dressDirty || !this.center)return
    this.dressing=true
    this.dressMoved=this.dressDirty=false
    this.worker.postMessage({kind:'dress',...this.center,quality:this.quality,clear:this.clear})
  }

  private advance() {
    if (this.disposed) return
    // A moving player needs solid web targets on already loaded roofs.
    // Queue one such pass behind the current worker job, even while more
    // tiles, window trim or the horizon are waiting. Initial travel and
    // tile-only changes still wait for the local architecture to finish.
    if (this.dressMoved) this.requestDressing()
    if (this.active || this.trimRunning) return
    if (this.trimDirty && this.trimOrigin && !this.district.pending && !this.dressing &&
        this.queue[0]?.tile.lod!=='detail') {
      const {x,y,z}=this.trimOrigin
      const job:TrimJob={kind:'trim',serial:this.trimSerial,x,y,z,quality:this.quality}
      this.trimDirty=false
      this.trimRunning=true
      if(this.worker)this.worker.postMessage(job)
      else queueMicrotask(()=>this.refreshTrim(trim(job,this.localPanels.values())))
      return
    }
    if (this.worker && this.queue[0]?.tile.lod!=='detail') {
      if (this.dressing) return
      this.district.request(this.worker,this.quality)
      if (this.district.pending) return
      this.requestDressing()
      if (this.dressing) return
    }
    const record=this.queue.shift()
    if (!record) {
      for (const done of this.waiting.splice(0)) done()
      return
    }
    this.active=record
    const {tx,tz,buildings,lod}=record.tile
    const job:Job={id:record.id,tx,tz,buildings,detail:lod==='detail',quality:this.quality}
    if(record.joins?.size)job.joins=[...record.joins.values()]
    if (this.worker) this.worker.postMessage(job)
    else import('./kernel').then(module=>{
      const runs=job.detail&&this.trimLayer?new PanelRuns():undefined
      const result=module.build(job,undefined,undefined,runs)
      if(runs&&!result.error&&this.tiles.get(record.key)===record)this.localPanels.set(job.id,runs.finish())
      this.accept(result)
    })
  }

  private refreshTrim(result:TrimResult) {
    this.trimRunning=false
    if(this.disposed)return
    if(result.serial===this.trimSerial)this.trimLayer?.apply(result)
    this.advance()
  }

  private trimChanged(tile:GeoTile) {
    const p=this.trimOrigin,size=tile.size
    if(p&&Math.abs(p.x-(tile.tx+.5)*size)<size*.5+93&&Math.abs(p.z-(tile.tz+.5)*size)<size*.5+93)
      this.trimDirty=true
  }

  private accept(result:Result) {
    const record=this.active
    if (!record || record.id!==result.id || this.disposed) return
    this.active=undefined
    if (result.error) console.error('Architecture error',record.key,result.error)
    else if (this.tiles.get(record.key)===record) {
      const {lod,tx,tz}=record.tile
      const detail=lod==='detail'
      if(record.complete){
        for(const o of record.meshes){this.scene.remove(o);o.geometry.dispose()}
        record.meshes.length=0
        if(record.props){this.onProps?.(record,null);record.props=false}
      }
      record.complete=true
      if (detail) {
        this.trimChanged(record.tile)
        const key=cell(tx,tz)
        this.visibleNear.add(key)
        this.infill.show(key,false)
        this.district.changed((tx+.5)*record.tile.size,(tz+.5)*record.tile.size)
        if (this.center && Math.abs(this.center.x-(tx+.5)*record.tile.size)<720 &&
            Math.abs(this.center.z-(tz+.5)*record.tile.size)<720) this.dressDirty=true
        const coarse=this.skyline.get(key)
        if (coarse) coarse.visible=false
      }else this.infill.add(record.id,record.raw,result.culled??[])
      if(detail) this.boardLights.add(record.id,result.batches.flatMap(b=>b.displays??[]))
      if(detail && this.onProps) {
        const forms=result.batches.flatMap(b=>b.forms??[])
        if(forms.length) {this.onProps(record,forms);record.props=true}
      }
      for(const b of result.batches) {
        const o=this.mesh(unpack(b),detail,'Architecture '+record.key)
        const key=cell(b.x,b.z)
        o.userData.cell=key
        if (!detail) {
          o.visible=!this.visibleNear.has(key)
          this.skyline.set(key,o)
        }
        record.meshes.push(o)
        this.scene.add(o)
      }
    }
    this.advance()
  }

  private clearDressing() {
    this.courses.length=0
    if(this.propsActive) {
      this.onProps?.(this.dressingOwner,null)
      this.propsActive=false
    }
    for (const o of this.accents) {
      this.scene.remove(o)
      o.geometry.dispose()
    }
    this.accents=[]
  }

  private refreshDressing(result:Dressing) {
    this.dressing=false
    if (this.disposed) return
    this.clearDressing()
    if(this.onProps) {
      const forms=result.batches.flatMap(b=>b.forms??[])
      // The low renderer merges more districts per draw call. Keep ties in
      // ray hits and web selection independent of those batch boundaries.
      forms.sort((a,b)=>a.id-b.id)
      if(forms.length) {this.onProps(this.dressingOwner,forms);this.propsActive=true}
    }
    for (const batch of result.batches) {
      if(batch.relief)this.courses.push(batch.relief)
      const o=this.mesh(unpack(batch),true,'Architectural details')
      this.accents.push(o)
      this.scene.add(o)
    }
    this.advance()
  }

  remove(tile:GeoTile) {
    const key=name(tile), record=this.tiles.get(key)
    if (!record || record.tile!==tile) return
    this.tiles.delete(key)
    this.boardLights.remove(record.id)
    if(record.props)this.onProps?.(record,null)
    const idx=this.queue.indexOf(record)
    if (idx>=0) this.queue.splice(idx,1)
    const detail=tile.lod==='detail'
    if (detail) {
      if(!this.disposed)for(const near of this.tiles.values())
        if(near.joins?.delete(record))this.queueDetail(near)
      this.worker?.postMessage({kind:'release',id:record.id})
      this.localPanels.delete(record.id)
      this.trimChanged(tile)
      this.district.changed()
      if (this.center && Math.abs(this.center.x-(tile.tx+.5)*tile.size)<720 &&
          Math.abs(this.center.z-(tile.tz+.5)*tile.size)<720) this.dressDirty=true
      const index=cell(tile.tx,tile.tz)
      this.visibleNear.delete(index)
      this.infill.show(index,true)
      const coarse=this.skyline.get(index)
      if (coarse) coarse.visible=true
    }else this.infill.remove(record.id)
    for (const o of record.meshes) {
      this.scene.remove(o)
      o.geometry.dispose()
      if(!detail && this.skyline.get(o.userData.cell)===o)
        this.skyline.delete(o.userData.cell)
    }
    this.advance()
  }

  prepareLighting(p:{x:number;z:number}){
    return Promise.all([this.probes.focus(p,true),this.materials.roofs.focus(p,true)]).then(()=>undefined)
  }

  /** Prime the local shadow field and dressing before revealing a travel destination. */
  focus(position:{x:number;z:number;y?:number;street?:boolean},clearRadius=0) {
    void this.prepareLighting(position)
    if(this.trimLayer) {
      const {x,z}=position
      let height=terrain(x,z)
      if(!position.street&&position.y==null)for(const {tile} of this.tiles.values()){
        if(tile.lod!=='detail'||Math.abs(x/tile.size-tile.tx-.5)>1.5||
          Math.abs(z/tile.size-tile.tz-.5)>1.5)continue
        for(const b of tile.buildings)if(b.height>height&&contains(b,x,z))height=b.height
      }
      this.trimOrigin=new THREE.Vector3(x,(position.y??height)+1.8,z)
      this.trimLayer.reset()
      this.trimLayer.eye.copy(this.trimOrigin)
      this.trimSerial++
      this.trimDirty=true
    }
    this.clear=clearRadius>0?{...position,radius:clearRadius}:undefined
    this.center={x:position.x,z:position.z}
    this.dressMoved=false
    this.dressDirty=true
    this.track(position)
  }

  private track({x,z}:{x:number;z:number}) {
    // A dive can reach 215 m into the 268 m solid equipment field.
    // Leave room for worker latency and coalesce any further movement
    // into the newest centre while the previous pass is in flight.
    if (this.dressMoved || !this.center || (x-this.center.x)**2+(z-this.center.z)**2>44**2) {
      this.dressMoved=!!this.center && !!this.worker
      this.center={x,z}
      this.dressDirty=true
    }
    this.infill.update(x,z)
    this.district.position(x,z)
    this.advance()
  }

  update(dt:number,position:THREE.Vector3,camera:THREE.PerspectiveCamera) {
    this.probes.update(dt,position)
    this.materials.roofs.update(dt,position)
    this.boardLights.update(position)
    if(this.trimLayer){
      const eye=camera.position
      this.trimLayer.update(dt,eye)
      if(!this.trimOrigin||eye.distanceToSquared(this.trimOrigin)>strideFor(this.quality)**2){
        this.trimOrigin=eye.clone()
        this.trimDirty=true
      }
    }
    this.track(position)
  }

  dispose() {
    if (this.disposed) return
    this.disposed=true
    this.worker?.terminate()
    this.worker=undefined
    this.active=undefined
    this.dressing=false
    this.trimLayer?.dispose()
    this.localPanels.clear()
    this.clearDressing()
    this.queue=[]
    for(const record of this.tiles.values()) this.remove(record.tile)
    this.infill.dispose()
    this.district.dispose()
    this.boardLights.dispose()
    this.materials.dispose()
    for(const done of this.waiting.splice(0)) done()
  }
}
