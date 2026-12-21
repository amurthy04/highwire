import {Understory} from './tufts'
import * as THREE from 'three'
import type { Quality } from '../environment'
import type { Hero } from '../hero/types'
import type { GeoTile } from '../geo/types'
import type { StreetObstacle } from '../motion/types'
import { StreetTextures } from './materials'
import { Ground } from './ground'
import { makeCell, type RoadCell } from './network'
import { StreetBuilder } from './build'
import { siteRadius } from './sites'
import { Foliage } from './foliage'
import { Fixtures } from './fixtures'
import { Traffic } from './traffic'
import { StreetObstacles } from './obstacles'
import { Roadside, type IncidentNotice } from './roadside'
import { Steam } from './steam'
import { Pedestrians } from './pedestrians'
import { StreetGraph } from './paths'
import { Pursuit,type PursuitEvent,type PursuitView } from './pursuit'
import { PursuitVisual } from './pursuitVisual'
import { ContactShadows } from './shadows'
import type { StreetContact, StreetListener } from './events'
export type { StreetContact, StreetEvent, StreetListener } from './events'
export { deckHeight } from './bridge'

interface ActiveTile {
  mesh?: THREE.Mesh
  cell?: RoadCell
}

/** Shared ground, street scenery and ambient simulation. The world owns
 * geographic tiles, and all rendering leases end when this layer removes one. */
export class Street {
  readonly ready: Promise<void>
  onEvent?: StreetListener
  onIncident?: (event:IncidentNotice)=>void
  onPursuit?: (kind:PursuitEvent,view:PursuitView)=>void
  pursuitHeld=false
  private chase:Pursuit|null=null
  private chaseVisual?:PursuitVisual
  private position=new THREE.Vector3()
  incidentsEnabled=true
  private readonly roadside:Roadside
  private readonly steam:Steam
  private readonly direction=new THREE.Vector3()
  private readonly webHook=new THREE.Vector3()
  private readonly hand=new THREE.Vector3()
  private readonly assistLine=new THREE.Mesh(new THREE.CylinderGeometry(.009,.013,1,6),
    new THREE.MeshBasicMaterial({color:0xf1f3fc}))
  private readonly textures = new StreetTextures()
  private readonly ground: Ground
  private readonly tufts?:Understory
  private readonly graph = new StreetGraph()
  private readonly people: Pedestrians
  private readonly traffic: Traffic
  private readonly solids = new StreetObstacles(this.graph)
  private readonly foliage:Foliage
  private readonly fixtures:Fixtures
  private readonly builder:StreetBuilder
  private readonly shadows: ContactShadows
  private readonly active = new Map<GeoTile, ActiveTile>()
  constructor(private scene: THREE.Scene, quality: Quality) {
    this.builder=new StreetBuilder(quality)
    this.ground = new Ground(scene,this.textures,quality)
    if(quality!=='low')this.tufts=new Understory(scene,this.graph,quality,this.textures.clock)
    this.people = new Pedestrians(scene,this.graph,quality,e=>this.onEvent?.(e))
    this.shadows = new ContactShadows(scene)
    this.foliage = new Foliage(scene,quality,this.textures.clock,this.ground.paving)
    this.fixtures = new Fixtures(scene,quality,this.textures.maps.decals.value,this.textures.clock)
    this.traffic = new Traffic(scene,this.graph,this.people,quality,e=>this.onEvent?.(e),this.textures.maps.chrome.value,this.textures.maps.decals.value)
    this.steam=new Steam(scene)
    this.assistLine.visible=false
    this.assistLine.name='Door release'
    scene.add(this.assistLine)
    this.roadside=new Roadside(this.graph,e=>this.onIncident?.(e),
      (at,saved)=>this.people.witness(at,saved),plan=>{
        this.webHook.set(plan.doorX,plan.y+.99,plan.doorZ)
        this.people.evacuate(plan)
      })
    this.ready = Promise.all([this.textures.ready,this.people.ready,this.traffic.ready,this.foliage.ready]).then(()=>undefined)
  }

  grade(x:number,z:number,terrain:number){return this.ground.paving.height(x,z,terrain)}
  get brush(){return this.foliage.brush}
  walkCells() { return this.graph.cells.values() }
  perches(x:number,z:number,radius:number) { return this.fixtures.perches(x,z,radius) }
  /** Borrowed shapes, valid until the next obstacle lookup. */
  obstacles(x:number,z:number,radius:number):readonly StreetObstacle[] {
    return this.solids.query(x,z,radius,this.traffic.cars,this.traffic.runaway)
  }
  get pending() { return this.builder.pending }
  whenSettled() { return this.builder.whenSettled() }

  add(tile: GeoTile) {
    if (this.active.has(tile)) return
    this.ground.add(tile)
    const item: ActiveTile = {}
    if (tile.lod === 'detail') {
      item.cell = makeCell(tile)
      this.graph.add(item.cell)
    }
    this.active.set(tile,item)
    this.builder.submit(tile,item.cell,(surface,trees,objects)=>{
      if(item.cell) {
        const barriers=item.cell.barriers
        for(const t of trees)barriers.addObject(t.x,t.z,.16*t.size)
        for(const p of objects) {
          const radius=siteRadius(p.kind)
          barriers.addObject(p.x,p.z,radius)
        }
        this.foliage.add(item.cell,trees)
        this.fixtures.add(item.cell,objects,trees)
        this.solids.add(tile,trees,objects)
        this.people.add(item.cell,objects)
      }
      if(!surface.length)return
      const geometry = new THREE.BufferGeometry()
      const attrs = new THREE.InterleavedBuffer(surface,14)
      geometry.setAttribute('position',new THREE.InterleavedBufferAttribute(attrs,3,0))
      geometry.setAttribute('normal',new THREE.InterleavedBufferAttribute(attrs,3,3))
      geometry.setAttribute('route',new THREE.InterleavedBufferAttribute(attrs,4,6))
      geometry.setAttribute('paint',new THREE.InterleavedBufferAttribute(attrs,4,10))
      geometry.computeBoundingSphere()
      if(item.cell)this.ground.paving.add(geometry,surface)
      const mesh = new THREE.Mesh(geometry,this.textures.asphalt)
      mesh.name = item.cell ? 'Street and park surfaces' : 'Distant spans'
      mesh.renderOrder = item.cell ? -18 : -19
      mesh.receiveShadow = true
      this.scene.add(mesh)
      item.mesh=mesh
    })
  }

  remove(tile:GeoTile) {
    const item=this.active.get(tile)
    if(!item) return
    this.builder.release(tile)
    this.ground.remove(tile)
    if(item.cell) {
      this.graph.remove(item.cell)
      this.foliage.remove(item.cell)
      this.fixtures.remove(item.cell)
      this.solids.remove(tile)
      this.people.remove(item.cell)
    }
    if (item.mesh) {
      item.mesh.removeFromParent()
      item.mesh.geometry.dispose()
    }
    this.active.delete(tile)
  }

  update(dt:number,position: THREE.Vector3,camera: THREE.PerspectiveCamera) {
    this.textures.clock.value+=dt
    this.ground.update(dt,position)
    this.tufts?.update(position)
    this.shadows.begin()
    camera.getWorldDirection(this.direction)
    this.position.copy(position)
    if(this.chase) {
      this.chase.update(dt,position,this.traffic.cars,this.pursuitHeld)
      if(this.chase?.finished)this.cancelPursuit()
    }
    this.traffic.runaway=this.chase?.van??null
    this.roadside.update(dt,position,this.direction,this.traffic.cars,!this.chase&&this.incidentsEnabled&&!!this.onIncident)
    this.traffic.incident=this.roadside.current
    this.steam.update(dt,this.roadside.source)
    this.people.update(dt,position,camera,this.shadows)
    this.traffic.update(dt,position,camera,this.shadows)
    this.foliage.update(dt,camera,this.shadows,position)
    this.fixtures.update(dt,camera,this.shadows)
    this.shadows.end()
  }

  get pursuit():PursuitView|null {return this.chase?.view??null}
  startPursuit(){
    if(this.chase)return false
    const run=Pursuit.launch(this.graph,this.position,this.traffic.cars,
      (event,view)=>this.onPursuit?.(event,view),
      (at,saved)=>this.people.witness(at,saved),
      plan=>this.people.evacuate(plan))
    if(!run)return false
    this.pursuitHeld=false
    this.chase=run
    this.chaseVisual??=new PursuitVisual(this.scene)
    this.onPursuit?.('start',run.view)
    return true
  }
  catchPursuit(){return this.chase?.catchWeb(this.traffic.cars)??false}
  cancelPursuit(){
    this.pursuitHeld=false
    this.chase=null
    this.traffic.runaway=null
    this.chaseVisual?.reset()
  }
  drawPursuit(hero:Hero){if(this.chase)this.chaseVisual?.update(this.chase,hero)}

  drawRescue(hero:Hero,phase:number) {
    const web=this.assistLine
    web.visible=phase>.17 && phase<.81
    if(!web.visible)return
    hero.wrist(-1,this.hand)
    const axis=this.direction.subVectors(this.webHook,this.hand)
    const speed=Math.min(1,(phase-.17)*5.4,(.81-phase)*7)
    web.scale.y=axis.length()*speed
    web.position.copy(this.hand).addScaledVector(axis,.5*speed)
    web.quaternion.setFromUnitVectors(THREE.Object3D.DEFAULT_UP,axis.normalize())
  }
  get audibleCars(){return this.traffic.cars}
  get incident() {return this.roadside.current}
  rescue(){return this.roadside.rescue()}
  get nearby(): StreetContact | null { return this.people.nearby }
  greet(selfie = false): StreetContact | null { return this.people.greet(selfie) }
  react(x:number,y:number,z:number,energy=1) { this.people.react(x,y,z,energy); this.traffic.react(x,y,z,energy) }

  dispose() {
    for(const tile of this.active.keys()) this.remove(tile)
    this.builder.dispose()
    this.ground.dispose()
    this.tufts?.dispose()
    this.people.dispose()
    this.traffic.dispose()
    this.chaseVisual?.dispose()
    this.steam.dispose()
    this.assistLine.removeFromParent()
    this.assistLine.geometry.dispose()
    this.assistLine.material.dispose()
    this.foliage.dispose()
    this.fixtures.dispose()
    this.shadows.dispose()
    this.textures.dispose()
  }
}
