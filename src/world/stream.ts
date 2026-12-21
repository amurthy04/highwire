import {removeBridgeFootprints} from '../bridges'
import { Landmarks } from "./landmarks"
import {campusBuildings} from './landmarks/campus'
import {harborTiles} from './landmarks/liberty'
import {surveyedTowers} from "./landmarks/manhattan"
import type { Vector3,PerspectiveCamera,Scene,WebGLRenderer } from 'three'
import { loadTile, DETAIL_SIZE,DISTANT_SIZE,type GeoLOD,type GeoTile } from '../geo'
import { City,prepareCityLandmarks } from '../city'
import { Street } from '../street'
import { loadTerrain,elevateTile } from '../terrain'
import { loadRoofs,applySurveys } from './roofs'
import { SpatialIndex,type Point2 } from './spatial'
import { Water } from './water'
import type { Quality } from '../environment'

interface Plan {
  id:number
  tx:number
  tz:number
  level:GeoLOD
  rank:number
  distance:number
}
interface TileRecord {
  raw:GeoTile
  full:GeoTile
}
const key=(x:number,z:number,level:GeoLOD)=>z*131072+x+(level==='distant'?1e10:0)
const defer=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()))
export type Report=(done:number,label?:string)=>void

function plan(p:Point2,dir:Point2,near:number,far:number){
  const jobs:Plan[]=[]
  function ring(size:number,level:GeoLOD,radius:number) {
    const x0=Math.floor((p.x-radius)/size),x1=Math.floor((p.x+radius)/size)
    const z0=Math.floor((p.z-radius)/size),z1=Math.floor((p.z+radius)/size)
    for(let z=z0;z<=z1;z++)for(let x=x0;x<=x1;x++){
      const dx=(x+.5)*size-p.x,dz=(z+.5)*size-p.z
      const d=Math.hypot(Math.max(0,Math.abs(dx)-size*.5),Math.max(0,Math.abs(dz)-size*.5))
      if(d>radius)continue
      const ahead=(dx*dir.x+dz*dir.z)/Math.max(1,Math.hypot(dx,dz))
      const rank=(level==='detail'?0:490)+d*(1.15-ahead*.44)+(1-ahead)*Math.min(d,195)*.65
      jobs.push({id:key(x,z,level),tx:x,tz:z,level,rank,distance:d})
    }
  }
  ring(DETAIL_SIZE,'detail',near)
  ring(DISTANT_SIZE,'distant',far)
  return jobs.sort((a,b)=>a.rank-b.rank)
}

async function fetchRecord(j:Plan, signal:AbortSignal) {
  const size=j.level==='detail'?DETAIL_SIZE:DISTANT_SIZE
  const [tile,,relief]=await Promise.all([
    loadTile(j.tx,j.tz,j.level,signal),
    loadTerrain(j.tx*size,j.tz*size),
    j.level==='detail'?loadRoofs(Math.floor(j.tx/4),Math.floor(j.tz/4)):null
  ])
  signal.throwIfAborted()
  const raw=elevateTile(removeBridgeFootprints(tile))
  const full=prepareCityLandmarks(campusBuildings(harborTiles(surveyedTowers(applySurveys(raw,relief)))),relief)
  return {raw,full}
}

export class World {
  readonly spatial=new SpatialIndex()
  readonly city:City
  readonly street:Street
  readonly water:Water
  readonly sites:Landmarks
  readonly ready:Promise<void>
  private records=new Map<number,TileRecord>()
  private wanted=new Set<number>()
  private tasks=new Map<number,AbortController>()
  private queue:Plan[]=[]
  private decoded=new Map<number,TileRecord>()
  private retry=new Map<number,number>()
  private x=Infinity
  private z=Infinity
  private sequence=0
  private staging=false
  private near:number
  private far:number
  private nextTry=0
  revision=0
  warnings=0
  constructor(scene:Scene,readonly quality:Quality) {
    this.sites=new Landmarks(scene,this.spatial)
    this.city=new City(scene,quality)
    this.spatial.relief=(pos,n,gap)=>this.city.relief(pos,n,gap)
    this.city.onProps=(owner,forms)=>forms?this.spatial.register(owner,forms):this.spatial.unregister(owner)
    this.street=new Street(scene,quality)
    this.spatial.obstacles=(x,z,r)=>this.street.obstacles(x,z,r)
    this.spatial.grade=(x,z,h)=>this.street.grade(x,z,h)
    this.water=new Water(scene,quality)
    this.near=quality==='low'?430:quality==='medium'?695:900
    this.far=quality==='low'?2430:quality==='medium'?3320:4250
    this.ready=Promise.all([this.city.ready,this.street.ready,this.water.ready]).then(()=>{})
  }
  get pending(){return this.city.pending+this.street.pending+this.queue.length+this.tasks.size+this.decoded.size}
  *detailTiles(){
    for(const r of this.records.values())if(r.raw.lod==='detail')yield r.raw
  }
  tileAt(x:number,z:number,level:GeoLOD='detail') {
    const size=level==='detail'?DETAIL_SIZE:DISTANT_SIZE
    return this.records.get(key(Math.floor(x/size),Math.floor(z/size),level))?.raw
  }
  private include(id:number,record:TileRecord){
    if(this.records.has(id))return
    const {raw,full}=record
    this.records.set(id,record)
    this.city.add(full,raw)
    this.spatial.add(full)
    this.street.add(raw)
    this.water.add(raw)
    if(raw.lod==='detail') this.revision++
  }
  private drop(id:number,record:TileRecord) {
    const {raw,full}=record
    this.records.delete(id)
    this.spatial.remove(full)
    this.city.remove(full)
    this.street.remove(raw)
    this.water.remove(raw)
    if(raw.lod==='detail')this.revision++
  }
  private cancelPending(){
    for(const c of this.tasks.values())c.abort()
    this.tasks.clear()
    this.decoded.clear()
    this.retry.clear()
    this.queue=[]
  }
  private request(p:Point2,d:Point2){
    this.x=p.x;this.z=p.z
    const jobs=plan(p,d,this.near,this.far)
    this.wanted=new Set(jobs.map(j=>j.id))
    for(const [id,c] of this.tasks) if(!this.wanted.has(id)){c.abort();this.tasks.delete(id)}
    for(const id of this.decoded.keys())if(!this.wanted.has(id))this.decoded.delete(id)
    for(const [id,r] of this.records) {
      if(this.wanted.has(id))continue
      const {tx,tz,size,lod}=r.raw
      // A small hysteresis band prevents thrashing when orbiting a cell boundary.
      const dx=Math.max(0,Math.abs((tx+.5)*size-p.x)-size*.5)
      const dz=Math.max(0,Math.abs((tz+.5)*size-p.z)-size*.5)
      if(Math.hypot(dx,dz)>(lod==='detail'?this.near+118:this.far+300))this.drop(id,r)
    }
    this.queue=jobs.filter(j=>!this.records.has(j.id)&&!this.tasks.has(j.id)&&!this.decoded.has(j.id))
  }
  private pump(){
    while(this.tasks.size<5 && this.queue.length && this.decoded.size<8){
      const j=this.queue.shift()!
      if((this.retry.get(j.id)??0)>performance.now())continue
      const c=new AbortController()
      this.tasks.set(j.id,c)
      fetchRecord(j,c.signal).then(record=>{
        if(!c.signal.aborted&&this.wanted.has(j.id))this.decoded.set(j.id,record)
      }).catch(e=>{
        if(c.signal.aborted)return
        console.warn('Retrying a map tile',j.tx,j.tz,e)
        this.retry.set(j.id,performance.now()+2500)
        this.warnings++
      }).finally(()=>{
        if(this.tasks.get(j.id)===c)this.tasks.delete(j.id)
      })
    }
  }

  /** Stage the landing neighbourhood before swapping it for the old one.
   * A network failure never strands the player over a half-built map. */
  async travel(p:Point2,d:Point2,progress:Report=()=>{}){
    const sequence=++this.sequence
    const lighting=this.city.prepareLighting(p)
    this.staging=true
    this.cancelPending()
    const jobs=plan(p,d,this.near,this.far).filter(j=>j.level==='detail'?
      j.distance<Math.min(this.near,500) || j.rank<655 : j.distance<1240 || j.rank<1860)
    let finished=0
    const c=new AbortController()
    try {
      progress(.02,'Locating streets')
      const prepared=await Promise.all(jobs.map(async j=>{
        let rec=this.records.get(j.id)
        if(!rec) {
          try {rec=await fetchRecord(j,c.signal)} catch {rec=await fetchRecord(j,c.signal)}
        }
        progress(.06+.42*++finished/jobs.length,'Reading surveys')
        return [j.id,rec] as const
      }))
      if(sequence!==this.sequence)return
      const keep=new Set(jobs.map(t=>t.id))
      for(const [id,r] of this.records)if(!keep.has(id))this.drop(id,r)
      let done=0,stamp=performance.now()
      for(const [id,record] of prepared){
        if(sequence!==this.sequence)return
        this.include(id,record)
        progress(.5+.29*++done/jobs.length,'Building streets')
        if(performance.now()-stamp>13){await defer();stamp=performance.now()}
      }
      this.city.focus(p,4)
      progress(.82,'Setting the skyline')
      await Promise.all([lighting,this.ready,this.city.whenSettled(),this.street.whenSettled(),this.sites.focus(p,true)])
      this.request(p,d)
      this.pump()
      progress(.94,'Bringing the city to life')
    } finally {
      if(sequence===this.sequence){
        this.staging=false
        c.abort()
      }
    }
  }
  maintain(p:Point2,d:Point2){
    if(this.staging)return
    if(Math.hypot(p.x-this.x,p.z-this.z)>64||this.retry.size&&performance.now()>this.nextTry){
      for(const [id,t] of this.retry)if(t<=performance.now())this.retry.delete(id)
      this.nextTry=performance.now()+1700
      this.request(p,d)
    }
    this.pump()
    const start=performance.now()
    for(const [id,record] of this.decoded) {
      this.decoded.delete(id)
      if(this.wanted.has(id))this.include(id,record)
      if(performance.now()-start>3.8)break
    }
  }
  update(dt:number,p:Vector3,d:Vector3,camera:PerspectiveCamera) {
    this.maintain(p,d)
    this.sites.update(dt,p)
    this.city.update(dt,p,camera)
    this.street.update(dt,p,camera)
  }
  reflections(dt:number,p:Vector3,camera:PerspectiveCamera,renderer:WebGLRenderer,software:boolean) {
    this.water.update(dt,p,camera,renderer,software)
  }
  dispose(){
    this.sequence++
    this.cancelPending()
    for(const [id,r] of this.records)this.drop(id,r)
    this.street.dispose()
    this.city.dispose()
    this.sites.dispose()
    this.water.dispose()
  }
}
