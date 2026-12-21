import { BRIDGES } from '../../bridges'
import { streamedCrossing } from './crossings'
import { campusSites } from './campus'
import { liberty,ellis } from './liberty'
import { cornice,START } from './perch'
import type {Scene,Vector3} from 'three'
import type {Point2,SpatialIndex} from '../spatial'
import {chrysler,empire,oneWorldTrade,type LandmarkModel} from './manhattan'
import {loadTerrain} from '../../terrain'

type Anchor={x:number;z:number;distance:number;build:()=>LandmarkModel|Promise<LandmarkModel>}
const anchors:Anchor[]=[
  ...campusSites,
  ...BRIDGES.map(b=>({x:b.x,z:b.z,distance:Math.max(4200,b.length*2.2),build:()=>streamedCrossing(b)})),
  {x:-4965.5,z:6572,distance:6300,build:liberty},
  {x:-4542.8,z:5476.45,distance:3900,build:ellis},
  {...START,distance:430,build:cornice},
  {x:3.6,z:-3.8,distance:5300,build:empire},
  {x:874,z:-357,distance:4400,build:chrysler},
  {x:-2320,z:3933,distance:6200,build:oneWorldTrade}
]
export class Landmarks {
  private live=new Map<Anchor,LandmarkModel>()
  private target=new Set<Anchor>()
  private pending=new Map<Anchor,Promise<void>>()
  private t=0
  private x=Infinity
  private z=Infinity
  constructor(private scene:Scene,private grid:SpatialIndex){}
  private attach(anchor:Anchor) {
    if(this.live.has(anchor))return
    this.target.add(anchor)
    if(!this.pending.has(anchor)){
      const req=loadTerrain(anchor.x,anchor.z).then(async()=>{
        if(!this.target.has(anchor))return
        const model=await anchor.build()
        if(!this.target.has(anchor)){model.dispose?.();model.site.dispose();return}
        this.live.set(anchor,model)
        this.scene.add(model.site.root)
        this.grid.register(model,model.site.forms)
      }).finally(()=>this.pending.delete(anchor))
      this.pending.set(anchor,req)
    }
    return this.pending.get(anchor)
  }
  private detach(anchor:Anchor) {
    this.target.delete(anchor)
    const item=this.live.get(anchor)
    if(!item)return
    this.grid.unregister(item)
    item.dispose?.()
    item.site.dispose()
    this.live.delete(anchor)
  }
  async focus(p:Point2,arrival=false) {
    this.x=p.x;this.z=p.z
    const jobs=[]
    for(const a of anchors) {
      const dist=Math.hypot(p.x-a.x,p.z-a.z)
      if(dist<a.distance)jobs.push(this.attach(a))
      else if(dist>a.distance+210)this.detach(a)
    }
    await Promise.all(jobs)
    // Street travel should reveal the surveyed facade on the first frame.
    // Ordinary approach still streams the lightweight silhouette first.
    if(arrival)await Promise.all(Array.from(this.live,([a,m])=>m.prepare?.(Math.hypot(p.x-a.x,p.z-a.z))))
  }
  update(dt:number,p:Vector3){
    this.t+=dt
    if((p.x-this.x)**2+(p.z-this.z)**2>150**2)
      this.focus(p).catch(e=>console.warn('A landmark is not yet available',e))
    for(const model of this.live.values())model.update?.(this.t,p)
  }
  dispose(){
    for(const k of this.target)this.detach(k)
  }
}
