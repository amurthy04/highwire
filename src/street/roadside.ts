import {Vector3} from 'three'
import {along,scratchPoint} from './network'
import {walkOffset,type Journey} from './paths'
import {distanceSq,random} from './math'
import type {StreetGraph} from './paths'

export type StreetIncident = {x:number,y:number,z:number,remaining:number}
export type IncidentNotice = {kind:'alert'|'rescued'|'expired',x:number,y:number,z:number}
export type IncidentCar = Journey & {
  id:number;x:number;y:number;z:number;yaw:number;length:number;width:number
  kind:number;parked:boolean;flashTime:number
}
export type ExitPlan = {
  route: Journey['route']; s:number; side:number; id:number
  doorX:number; doorZ:number; x:number; z:number; y:number
}

const duration=32
const range=6

/** A single finite rescue, anchored to an actual car and its own sidewalk.
 * A successful extraction, time-out or tile eviction consumes the incident.
 * Only nearby curbside cars in the forward view can start an event. */
export class Roadside {
  private wait=14
  private origin=new Vector3()
  private lastId:number|null=null
  private vehicle:IncidentCar|null=null
  private plan:ExitPlan|null=null
  private point=scratchPoint()
  current:StreetIncident|null=null
  constructor(
    private graph:StreetGraph,
    private announce:(event:IncidentNotice)=>void,
    private respond:(at:StreetIncident,saved:boolean)=>void,
    private exit:(plan:ExitPlan)=>void,
  ){}
  private clear(done:boolean,notify:boolean) {
    const current=this.current!
    this.current=null
    this.vehicle=null
    this.plan=null
    this.wait=112+random(this.lastId??0)*90
    if(!notify)return
    this.announce({kind:done?'rescued':'expired',x:current.x,y:current.y,z:current.z})
  }
  private visible(from:Vector3,target:StreetIncident|IncidentCar) {
    const dx=target.x-from.x,dz=target.z-from.z
    const steps=Math.ceil(Math.hypot(dx,dz)/.72)
    for(let i=1;i<steps;i++)if(this.graph.solid(from.x+dx*i/steps,from.z+dz*i/steps))return false
    return true
  }
  rescue() {
    const at=this.current
    if(!at || !this.plan || Math.abs(this.origin.y-at.y)>2.35 ||
       distanceSq(at.x,at.z,this.origin.x,this.origin.z)>range*range || !this.visible(this.origin,at))return false
    this.exit(this.plan)
    this.respond(at,true)
    this.clear(true,true)
    return true
  }
  update(dt:number,player:Vector3,direction:Vector3,cars:readonly IncidentCar[],enabled=true){
    this.origin.copy(player)
    if(this.current && this.vehicle){
      const at=this.current
      if(!enabled||!cars.includes(this.vehicle)||player.distanceToSquared(at)>115**2){
        this.clear(false,false)
        return
      }
      if((at.remaining-=dt)<=0){
        this.clear(false,true)
        return
      }
      this.vehicle.flashTime=Math.max(this.vehicle.flashTime,3.5)
      return
    }
    if(!enabled||!cars.length)return
    if((this.wait-=dt)>0)return
    this.wait=2.5
    let best=Infinity
    for(const car of cars){
      if(!car.parked || car.id===this.lastId || car.route.road.bridge || car.route.walk<1.28 ||
         Math.abs(car.y-player.y)>4.5 || car.kind===4)continue
      const dx=car.x-player.x,dz=car.z-player.z
      const dist=Math.hypot(dx,dz)
      if(dist<10||dist>46)continue
      const ahead=(dx*direction.x+dz*direction.z)/dist
      if(ahead<.2)continue
      const score=dist+22*(1-ahead)
      if(score>=best||!this.visible(player,car))continue
      const sign=Math.sign(car.side)
      const side=walkOffset(car.route)*sign
      const {x,z}=along(car.route,car.s,side,this.point)
      const gap=Math.hypot(x-car.x,z-car.z)
      if(gap<1.55 || gap>4.5 || this.graph.solid(x,z))continue
      const door=(car.width*.5+.16)/gap
      const doorX=car.x+(x-car.x)*door,doorZ=car.z+(z-car.z)*door
      if(this.graph.solid(doorX,doorZ))continue
      best=score
      this.vehicle=car
      this.plan={route:car.route,s:car.s,side,id:car.id^0x3451a7,doorX,doorZ,x,z,y:car.y}
    }
    const car=this.vehicle
    if(!car)return
    this.lastId=car.id
    car.flashTime=4
    const {x,y,z}=car
    this.current={x,y,z,remaining:duration}
    this.respond(this.current,false)
    this.announce({kind:'alert',x,y,z})
  }
  get source(){return this.vehicle}
}
