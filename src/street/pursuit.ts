import type { Vector3 } from 'three'
import { clamp, mix, smooth, approachAngle } from './math'
import { along, scratchPoint } from './network'
import { type Journey, type StreetGraph, walkOffset } from './paths'
import { deckHeight } from './bridge'
import type { ExitPlan, IncidentCar } from './roadside'
import type { TrafficVisual } from './vehicleMesh'

export const PURSUIT_START={
  x:323.375,z:-415.9375,name:'Runaway van',area:'Fifth Avenue, Manhattan',street:true,dx:-27.5,dz:50
}
export type PursuitEvent='start'|'caught'|'miss'|'saved'|'lost'
export type PursuitView={
  x:number;y:number;z:number;remaining:number;limit:number;range:number;reach:number
  inReach:boolean;catches:number;required:number;speed:number
  phase:'chase'|'braking'|'saved'|'lost';window:number;ready:boolean;next:number
  perfect:number;lastPerfect:boolean
}
type Runaway=IncidentCar & TrafficVisual & {speed:number}
type Obstacle=IncidentCar & {speed?:number}
type Stop={distance:number;lane:number;initial:number;merge:number;traveled:number;exit:ExitPlan|null}
const limit=24,reach=40,seed=4
const sq=(n:number)=>n*n
const routeClear=(a:Obstacle,b:{x:number;z:number},distance:number)=>sq(a.x-b.x)+sq(a.z-b.z)>distance*distance

/** Follow one connected, mapped avenue, preserving the unspent motion at
 * clipped way boundaries. Rank 0.5 follows a through lane at each join. */
export class Pursuit {
  readonly view:PursuitView={x:0,y:0,z:0,remaining:limit,limit,range:0,reach,
    inReach:false,catches:0,required:3,speed:0,phase:'chase',window:1,ready:false,next:2,
    perfect:0,lastPerfect:false}
  readonly van:Runaway
  private point=scratchPoint()
  private timer=2
  private lockout=0
  private held=0
  private pendingMiss=false
  private outside=0
  private lane=0
  private scan=0
  private stop:Stop|null=null
  private stoppingTime=0
  private settle=0
  private warning=0
  private distance=0
  age=0
  hitAge=10
  finished=false

  static launch(graph:StreetGraph,origin:Vector3,cars:readonly Obstacle[],
      notify:(kind:PursuitEvent,at:PursuitView)=>void,
      witness:(at:PursuitView,safe:boolean)=>void,
      exit:(plan:ExitPlan)=>void) {
    const a=PURSUIT_START
    if(Math.hypot(a.x-origin.x,a.z-origin.z)>18)return null
    for(const cell of graph.cells.values())for(const r of cell.routes){
      if(r.road.id!==438385431||r.road.tunnel||r.road.bridge||!r.drive)continue
      const n=r.nodes.find(v=>v.x===a.x&&v.z===a.z)
      if(!n)continue
      for(const lead of [51,48,55,60])for(const lane of [0,-3.36,3.36]){
        const j:Journey={route:r,s:n.s,direction:1,rank:.5,side:lane}
        if(!graph.advance(j,lead,false,seed))continue
        const pt=along(j.route,j.s,j.side,scratchPoint())
        if(graph.solid(pt.x,pt.z)||cars.some(c=>!routeClear(c,pt,4.8)))continue
        const run=new Pursuit(graph,j,notify,witness,exit)
        run.measure(origin)
        return run
      }
    }
    return null
  }
  private constructor(private graph:StreetGraph,j:Journey,
      private notify:(kind:PursuitEvent,at:PursuitView)=>void,
      private witness:(at:PursuitView,safe:boolean)=>void,
      private exit:(plan:ExitPlan)=>void) {
    const p=along(j.route,j.s,j.side,this.point)
    const y=deckHeight(p.x,p.z,j.route.road)+.013
    this.van={...j,id:-392137,kind:3,x:p.x,y,z:p.z,yaw:Math.atan2(-p.dx,-p.dz),pitch:0,roll:0,
      length:5.60,width:2.07,paint:0xf55715,parked:false,flashTime:0,brake:0,flash:1,wheel:0,speed:12}
  }
  private measure(player:Vector3) {
    const car=this.van,v=this.view
    v.x=car.x;v.y=car.y;v.z=car.z;v.speed=car.speed
    const dx=v.x-player.x,dz=v.z-player.z
    v.range=Math.hypot(dx,dz,v.y+.2-player.y)
    v.inReach=v.phase==='chase'&&v.range<=v.reach
    if(!v.inReach)return
    // The lane can be approached from above, but not through a city block.
    const n=Math.ceil(Math.hypot(dx,dz)/1.25)
    for(let i=1;i<n;i++){
      if(this.graph.solid(player.x+dx*i/n,player.z+dz*i/n)){v.inReach=false;break}
    }
  }
  private beat(ready:boolean,seconds:number) {
    this.view.ready=ready
    this.timer=this.view.next=seconds
    this.view.window=1
  }
  catchWeb(cars:readonly Obstacle[],assisted=false){
    const v=this.view
    if(v.phase!=='chase'||this.lockout>0)return false
    if(!v.ready||!v.inReach){
      if(!assisted){
        this.lockout=.24
        this.pendingMiss=true
      }
      return false
    }
    this.pendingMiss=false
    v.lastPerfect=!assisted&&Math.abs(v.window-.5)<=.22
    if(v.lastPerfect)v.perfect++
    v.catches++
    // A retained fan of webbing makes a wider target on later catches.
    v.reach=reach+9*Math.min(2,v.catches)
    this.hitAge=0
    this.lockout=.32
    this.beat(false,v.lastPerfect?1.74:2.04)
    if(v.catches===v.required) {
      v.phase='braking';v.inReach=false
      this.stop=this.pickStop(cars)
      this.stoppingTime=this.stop.distance*2/Math.max(1,this.van.speed)
      v.next=this.stoppingTime
    }
    this.notify('caught',v)
    return true
  }

  // Reserve the closest clear patch of curb on either side of the avenue.
  // A real sidewalk on the same route receives the escaping driver.
  private pickStop(cars:readonly Obstacle[]):Stop {
    const car=this.van
    const sign=car.side>0?1:-1
    for(let d=Math.max(20,car.speed*1.26);d<66;d+=2)for(const side of [sign,-sign]){
      const j:Journey={...car}
      if(!this.graph.advance(j,d,false,seed)||j.route.walk<1)continue
      const r=j.route,lane=side*(r.curb-1.59)
      const p=along(r,j.s,lane,this.point)
      const a=r.nodes[p.node],b=r.nodes[p.node+1]
      if(Math.min(a.from+j.s-a.s,b.to+b.s-j.s)<8)continue
      if(Math.abs(lane-car.side)>d*.48||cars.some(c=>!routeClear(c,p,5.65)))continue
      const ex=walkOffset(r)*side
      const end=along(r,j.s,ex,scratchPoint())
      if(this.graph.solid(end.x,end.z)||this.graph.solid(p.x,p.z))continue
      // A clear destination is insufficient when a parked car sits on the
      // approach. Sample the entire merging arc before committing to it.
      const parked=cars.filter(c=>c.parked&&!routeClear(c,car,d+12))
      let merge=-1
      for(const begin of [.16,.36,.54]){
        if(Math.abs(lane-car.side)>d*(1-begin)*.46)break
        let safe=true
        for(let s=0;s<d;s+=1.25){
          const sample:Journey={...car}
          if(!this.graph.advance(sample,s,false,seed)){safe=false;break}
          const sideAt=mix(car.side,lane,smooth(begin,.98,s/d))
          const at=along(sample.route,sample.s,sideAt,scratchPoint())
          for(const c of parked){
            const x=c.x-at.x,z=c.z-at.z
            if(Math.abs(x*at.dx+z*at.dz)<3.3+c.length*.5&&
               Math.abs(z*at.dx-x*at.dz)<1.67+c.width*.5){safe=false;break}
          }
          if(!safe)break
        }
        if(safe){merge=begin;break}
      }
      if(merge<0)continue
      const scale=1.22/Math.max(1.24,Math.hypot(end.x-p.x,end.z-p.z))
      return {distance:d,lane,merge,initial:car.side,traveled:0,exit:{route:r,s:j.s,side:ex,id:-97117-Math.round(p.x*317),
        doorX:mix(p.x,end.x,scale),doorZ:mix(p.z,end.z,scale),x:end.x,z:end.z,
        y:deckHeight(end.x,end.z,r.road)}}
    }
    return {distance:Math.max(20,car.speed*1.3),lane:car.side,initial:car.side,traveled:0,merge:0,exit:null}
  }

  // Select a real through lane. Penalize closing on a slower vehicle,
  // retaining a preference for the current lane when costs are similar.
  private chooseLane(cars:readonly Obstacle[]) {
    const car=this.van
    const p=along(car.route,car.s,0,this.point)
    const step=2*car.route.half/car.route.road.lanes
    const wanted=Math.sin(this.distance*.047)>.31?step:Math.sin(this.distance*.047)<-.31?-step:0
    let best=Infinity
    for(const lane of [0,-step,step]){
      if(Math.abs(lane)+1.34>car.route.half)continue
      let score=Math.abs(lane-wanted)+.43*Math.abs(lane-this.lane)
      for(const c of cars){
        const x=c.x-p.x,z=c.z-p.z,forward=x*p.dx+z*p.dz
        if(forward< -5||forward>44||Math.abs(c.y-car.y)>4)continue
        const across=z*p.dx-x*p.dz
        const time=forward/Math.max(7,car.speed)
        const projected=across+(Math.sin(c.yaw)*p.dz-Math.cos(c.yaw)*p.dx)*(c.speed??0)*time
        if(Math.abs(projected-lane)<2.45)score+=60-forward
      }
      if(score<best){this.lane=lane;best=score}
    }
  }

  private result(saved:boolean){
    const v=this.view
    if(v.phase==='saved'||v.phase==='lost')return
    v.phase=saved?'saved':'lost';v.inReach=v.ready=false
    v.window=0;v.next=0
    this.settle=saved?6:3
    if(saved){
      this.van.speed=v.speed=0;this.van.parked=true
      if(this.stop?.exit)this.exit(this.stop.exit)
      this.witness(v,true)
    }
    this.notify(saved?'saved':'lost',v)
  }
  update(dt:number,player:Vector3,cars:readonly Obstacle[],held:boolean) {
    if(this.finished)return
    const car=this.van,v=this.view
    this.age+=dt;this.hitAge+=dt;this.lockout=Math.max(0,this.lockout-dt)
    this.held=held?this.held+dt:0
    // Let early taps become an assisted hold without playing a false miss.
    if(this.pendingMiss&&(!held||this.held>=.15)){
      this.pendingMiss=false
      if(!held)this.notify('miss',v)
    }
    car.flash=Math.sin(this.age*11)>0?1:0
    if(v.phase==='saved'||v.phase==='lost'){
      this.settle-=dt
      if(this.settle<=0)this.finished=true
      if(v.phase==='saved'){this.measure(player);return}
    }
    if(!this.graph.has(car.route)){this.result(false);return}
    if(v.phase==='chase'){
      v.remaining=Math.max(0,v.remaining-dt)
      this.outside=v.range>166?this.outside+dt:0
      if(v.remaining<=0||this.outside>3.5){this.result(false);return}
      v.next-=dt
      if(v.next<=0)this.beat(!v.ready,v.ready?1.17:1.28)
      v.window=clamp(v.next/this.timer)
      if((this.scan-=dt)<=0){this.chooseLane(cars);this.scan=.22}
    }
    const lastSpeed=car.speed
    if(this.stop){
      const stop=this.stop
      const time=Math.max(.001,this.stoppingTime)
      this.stoppingTime=Math.max(0,time-dt)
      car.speed*=this.stoppingTime/time
      v.next=this.stoppingTime
      v.window=clamp(this.stoppingTime/(time+this.hitAge))
    }else{
      // Each web compresses the suspension and cuts speed before the
      // stuck throttle takes over. Perfect timing applies a stronger tug.
      const tug=(v.lastPerfect?8.2:5.8)*(1-smooth(.21,1.09,this.hitAge))
      const desired=19.5+2.4*smooth(1,4,this.age)-v.catches*.85-tug
      car.speed+=clamp(desired-car.speed,-dt*21,dt*3.8)
    }
    const ds=dt*(lastSpeed+car.speed)*.5
    const previous=car.side
    if(!this.graph.advance(car,ds,false,seed)){this.result(false);return}
    this.distance+=ds
    const stop=this.stop
    const laneChange=stop?mix(stop.initial,stop.lane,smooth(stop.merge,.98,(stop.traveled+=ds)/stop.distance))-previous:
      clamp(this.lane-previous,-dt*4.6,dt*4.6)
    car.side=previous+laneChange
    const p=along(car.route,car.s,car.side,this.point)
    const y=deckHeight(p.x,p.z,car.route.road)+.013
    const yaw=Math.atan2(car.x-p.x,car.z-p.z)
    if(ds>.01)car.yaw=approachAngle(car.yaw,yaw,1-Math.exp(-dt*8))
    const brake=clamp((lastSpeed-car.speed)/Math.max(.001,dt*8))
    car.brake=this.stop?1:brake
    const slope=Math.atan2(y-car.y,Math.max(ds,.1))
    car.pitch=mix(car.pitch,clamp(slope,-.12,.12)-brake*.052,1-Math.exp(-dt*12))
    car.roll=mix(car.roll,-laneChange/Math.max(dt,.001)*.011,1-Math.exp(-dt*7))
    car.wheel+=ds/.387
    car.x=p.x;car.z=p.z;car.y=y
    this.measure(player)
    if(v.phase==='lost')return
    if(this.stop&&this.stoppingTime<=0){car.pitch=car.roll=0;this.result(true);return}
    if(!this.stop&&(this.warning-=ds)<=0){
      this.warning=26
      this.witness(v,false)
    }
    if(v.ready&&v.inReach&&this.held>.15)this.catchWeb(cars,true)
  }
}
