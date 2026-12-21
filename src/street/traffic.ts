import * as THREE from 'three'
import type { Quality } from '../environment'
import { lightCycle } from '../environment'
import { approachAngle, clamp, distanceSq, hash, mix, random, smooth } from './math'
import { along, cellDist2, scratchPoint, type Route } from './network'
import { crossing, laneOffset, signalAge, type Journey, type StreetGraph } from './paths'
import { deckHeight } from './bridge'
import { paintColor, VEHICLES, Vehicles, type TrafficVisual, type VehicleKind } from './vehicleMesh'
import type { StreetListener, StreetEvent } from './events'
import type { Pedestrians } from './pedestrians'
import type { IncidentCar, StreetIncident } from './roadside'
import type { Pursuit } from './pursuit'
import type { ContactShadows } from './shadows'

interface Vehicle extends TrafficVisual,Journey {
  id:number
  cruise:number
  speed:number
  idle:number
  blocked:number
  distant:boolean
  parked:boolean
  flashTime:number
  honk:number
  camera:number
  length:number
  width:number
  next:Vehicle|undefined
}

function bodyType(id:number,route:Route,parked:boolean,x:number,z:number):VehicleKind {
  const t=random(id+912)
  if (!parked && t<.048 && route.road.lanes>=3 && route.length>67) return 4
  if (t<.155) return 3
  const metro=x>-3200 && x<4800 && z> -11700 && z<6200
  if (t<.155+(metro&&!parked?.34:metro?.042:.018)) return 1
  return t<.67?2:0
}

const trafficKey=(x:number,z:number)=>x*65536+z

/** A local right-hand traffic simulation. Lane choices and parking occupancy
 * depend on the real OSM carriageway, not a repeating city-block layout. */
export class Traffic {
  incident:StreetIncident|null=null
  runaway:Pursuit['van']|null=null
  get cars():readonly (IncidentCar & {speed:number})[]{return this.vehicles}
  get ready(){return this.draw.ready}
  private draw:Vehicles
  private pools:Headlights
  private vehicles:Vehicle[]=[]
  private active=new Set<number>()
  private passages=new Map<number,Vehicle>()
  private point=scratchPoint()
  private cameraCars:Vehicle[]=[]
  private player=new THREE.Vector3()
  private projection=new THREE.Matrix4()
  private frustum=new THREE.Frustum()
  private sphere=new THREE.Sphere(new THREE.Vector3(),3.)
  private nextSpawn=0
  private lastSound=-4
  private time=0
  private radius:number
  private parkedCount=0
  private initialized=false
  private maxMoving:number
  private maxParked:number
  constructor(scene:THREE.Scene, private graph:StreetGraph, private people:Pedestrians,
    private quality:Quality, private emit:StreetListener, panorama:THREE.Texture,decals:THREE.Texture) {
    this.draw=new Vehicles(scene,quality,panorama,decals)
    this.pools=new Headlights(scene)
    this.radius=quality==='low'?136:quality==='medium'?230:333
    this.maxMoving=quality==='low'?40:quality==='medium'?98:159
    this.maxParked=quality==='low'?40:quality==='medium'?122:189
  }

  private cue(car:Vehicle,kind:StreetEvent['kind'],energy:number) {
    if(this.time-this.lastSound<.48 || distanceSq(this.player.x,this.player.z,car.x,car.z)>40**2 || Math.abs(car.y-this.player.y)>25) return
    this.emit({kind,x:car.x,y:car.y+.81,z:car.z,energy:clamp(energy),voice:random(car.id+436),
      vx:-Math.sin(car.yaw)*car.speed,vz:-Math.cos(car.yaw)*car.speed})
    this.lastSound=this.time
  }
  react(x:number,y:number,z:number,energy:number) {
    const reach=12+Math.min(2,energy)*16
    for(const v of this.vehicles) {
      if(distanceSq(x,z,v.x,v.z)+(y-v.y)**2>reach*reach) continue
      v.flashTime=Math.max(v.flashTime,1.1+random(v.id+38)*3.5)
      v.blocked=Math.max(v.blocked,1.0+random(v.id+392)*2.0)
      if(v.parked) continue
      if(v.speed>5) this.cue(v,'skid',.75)
      else this.cue(v,'honk',.66)
    }
  }
  private align(car:Vehicle) {
    const d=VEHICLES[car.kind].axle, si=Math.sin(car.yaw), co=Math.cos(car.yaw)
    const road=car.route.road
    const a=deckHeight(car.x-d*si,car.z-d*co,road)
    const b=deckHeight(car.x+d*si,car.z+d*co,road)
    const side=deckHeight(car.x+co,car.z-si,road)
    car.y=(a+b)*.5+.013
    car.pitch=clamp(Math.atan2(a-b,d*2),-.34,.34)
    car.roll=clamp(Math.atan(side-car.y+.013),-.14,.14)
  }
  private spawn(route:Route,s:number,id:number,parked:boolean,side=1) {
    if(this.active.has(id)) return
    if(!parked && random(id+925)<lightCycle.night.value*(route.highway?.14:.32))return
    const dir=route.road.oneWay?1:parked?(side>0?1:-1):random(id+31)<.5?-1:1
    const rank=random(id+15)
    const offset=parked?side*(route.curb-1.095):laneOffset(route,dir,rank)
    const pt=along(route,s,offset,this.point)
    const {x,z}=pt
    if(this.runaway&&distanceSq(this.runaway.x,this.runaway.z,x,z)<36**2)return
    if (this.initialized && distanceSq(x,z,this.player.x,this.player.z)<(parked?66:52)**2) return
    if (this.graph.solid(x,z) || (distanceSq(x,z,this.player.x,this.player.z)<3.9**2 &&
        Math.abs(this.player.y-deckHeight(x,z,route.road))<2.5)) return
    const kind=bodyType(id,route,parked,x,z)
    const profile=VEHICLES[kind]
    const a=route.nodes[pt.node],b=route.nodes[pt.node+1]
    const gap=Math.min(a.from+s-a.s,b.to+b.s-s)
    if(gap<(parked?6.1:4.6)+profile.length*.5) return
    const heading=Math.atan2(-pt.dx*dir,-pt.dz*dir)
    for(const item of this.vehicles){
      const extent=(item.length+profile.length)*.5+(parked?.67:2.2)
      const ox=x-item.x,oz=z-item.z
      if(ox*ox+oz*oz>extent*extent+7)continue
      if(Math.abs(ox*pt.dx+oz*pt.dz)<extent && Math.abs(oz*pt.dx-ox*pt.dz)<(item.width+profile.width)*.54) return
    }
    const cruise=parked?0:route.speed*(.86+.25*random(id+61))*(kind===4?.82:1.)
    const red=signalAge(x,z,pt.dx,pt.dz,this.time)>11
    const car:Vehicle={
      route,id,s,side:offset,rank,direction:dir,x,y:0,z,yaw:heading,pitch:0,roll:0,
      wheel:random(id+691)*6.2,brake:0,flash:0,kind,paint:paintColor(kind,id),cruise,
      speed:red && gap<20 ? 0:cruise,idle:0,blocked:0,distant:true,parked,
      honk:0,flashTime:0,camera:Infinity,length:profile.length,width:profile.width,next:undefined,
    }
    this.align(car)
    this.active.add(id)
    this.vehicles.push(car)
    if(parked) this.parkedCount++
  }

  private populate() {
    const {x,z}=this.player
    const stock:{route:Route,s:number,id:number,d2:number,park:boolean,side:number}[]=[]
    this.graph.slots(x,z,this.radius,false,(route,s,id,px,pz,d2)=>{
      if(!this.active.has(id)) stock.push({route,s,id,d2,park:false,side:0})
    })
    const pRadius=this.radius*.89
    for (const cell of this.graph.cells.values()) {
      if(cellDist2(cell,x,z)>pRadius*pRadius) continue
      for(const route of cell.routes) {
        if(route.curb-route.half<1.48 || route.highway || route.road.bridge || !route.drive) continue
        const spots=Math.floor(route.length/6.64)
        for(let j=0;j<spots;j++) for(const side of [-1,1]) {
          const id=hash(route.seed+11041*(j+1)+side*43)
          if(this.active.has(id) || random(id)>.56)continue
          const s=(j+.5)*route.length/spots
          const pt=along(route,s,side*(route.curb-1.095),this.point)
          const d2=distanceSq(x,z,pt.x,pt.z)
          if(d2<=pRadius*pRadius) stock.push({route,s,id,d2,park:true,side})
        }
      }
    }
    stock.sort((a,b)=>a.d2-b.d2)
    for(const slot of stock) {
      if(slot.park?this.parkedCount>=this.maxParked:this.vehicles.length-this.parkedCount>=this.maxMoving) continue
      this.spawn(slot.route,slot.s,slot.id,slot.park,slot.side)
    }
    this.initialized=this.vehicles.length>0
  }

  private drive(car:Vehicle,dt:number) {
    car.flashTime=Math.max(0,car.flashTime-dt)
    car.flash=car.flashTime>0 && Math.sin(this.time*9+car.id%69)>0?1:0
    if(car.parked)return
    car.honk=Math.max(0,car.honk-dt)
    car.blocked=Math.max(0,car.blocked-dt)
    const route=car.route
    const current=along(route,car.s,car.side,this.point)
    const dx=current.dx*car.direction,dz=current.dz*car.direction
    const half=car.length*.5
    let target=car.cruise*(1.-lightCycle.storm.value*.17)
    let gap=Infinity, leader=0
    const van=this.runaway
    if(van&&Math.abs(van.y-car.y)<3) {
      const x=van.x-car.x,z=van.z-car.z
      const ahead=x*dx+z*dz,cross=z*dx-x*dz
      const alongLane=-Math.sin(van.yaw)*dx-Math.cos(van.yaw)*dz
      if(ahead>0&&ahead<50&&Math.abs(cross)<2.62) {
        gap=Math.max(0,ahead-half-4.1)
        leader=alongLane>.7?van.speed:0
      }
      if(Math.abs(alongLane)<.53&&ahead>half+5&&ahead<30&&Math.abs(cross)<58){
        // Cross traffic queues at the stop line for the emergency van.
        gap=Math.min(gap,Math.max(0,ahead-half-8.9))
        leader=0
      }
      if(alongLane>.79&&ahead<0&&ahead> -66&&route.road.lanes>=4&&route.road.oneWay) {
        // Roll out of the through lane, even during a red signal. The van
        // independently chooses a gap rather than tracking a fixed spline.
        const edge=route.half-car.width*.5-.54
        const side=car.side>.01?1:car.side<-.01?-1:cross<0?1:-1
        const slip=clamp(edge*side-car.side,-dt*3,dt*3)
        car.side+=slip
        car.x-=dz*slip;car.z+=dx*slip
        car.flashTime=Math.max(car.flashTime,.8)
      }
    }
    // Drivers slow and flash hazards upstream of an active breakdown,
    // without braking on parallel roads or the deck above the scene.
    if(this.incident && Math.abs(this.incident.y-car.y)<2.1) {
      const ix=this.incident.x-car.x,iz=this.incident.z-car.z
      const ahead=ix*dx+iz*dz, across=Math.abs(iz*dx-ix*dz)
      if(ahead> -4&&ahead<30&&across<7) {
        target=Math.min(target,3.2+smooth(7,30,ahead)*car.cruise)
        car.flashTime=Math.max(car.flashTime,.6)
      }
    }
    const crossingGap=crossing(car,current.node)
    if(crossingGap<68 && crossingGap>half+3.5) {
      const phase=signalAge(car.x+dx*crossingGap,car.z+dz*crossingGap,dx,dz,this.time)
      if(phase>10.52 && (phase>12.68||crossingGap>half+6+car.speed*.63)) {
        gap=crossingGap-half-4.85
      }
    }
    const cx=Math.floor(car.x/22),cz=Math.floor(car.z/22)
    for(let i=cx-1;i<=cx+1;i++) for(let j=cz-1;j<=cz+1;j++) {
      let other=this.passages.get(trafficKey(i,j))
      while(other) {
        if(other!==car && Math.abs(other.y-car.y)<2.9) {
          const ox=other.x-car.x,oz=other.z-car.z
          const ahead=ox*dx+oz*dz
          if(ahead>.22 && ahead<33 && Math.abs(oz*dx-ox*dz)<(other.width+car.width)*.505) {
            const safe=ahead-half-other.length*.5-1.41
            if(safe<gap) {
              gap=safe
              const alignment=-Math.sin(other.yaw)*dx-Math.cos(other.yaw)*dz
              leader=alignment>.72?other.speed:0
            }
          }
        }
        other=other.next
      }
    }
    const px=this.player.x-car.x,pz=this.player.z-car.z
    const d2=px*px+pz*pz
    const forward=px*dx+pz*dz
    if(forward>=-.25 && forward<46 && Math.abs(this.player.y-car.y)<2.32 && Math.abs(pz*dx-px*dz)<car.width*.5+.75) {
      gap=Math.min(gap,forward-half-1.52)
      leader=0
      if(forward<15 && !car.honk) {
        this.cue(car,car.speed>8.4&&forward<8?'skid':'honk',.74)
        car.honk=4+random(car.id+41)*5
      }
    }
    if(d2<70**2 && (crossingGap<19||this.incident)) {
      const reach=clamp(car.speed*.76,2.4,9.4)
      // Sample the swept stopping corridor, rather than a point beyond
      // the front bumper that a crossing pedestrian can step behind.
      for(let ahead=.82;ahead<=reach+1.15;ahead+=1.6){
        const offset=half+ahead
        if(!this.people.occupied(car.x+dx*offset,car.y,car.z+dz*offset,1.52))continue
        gap=Math.min(gap,Math.max(0,ahead-1.85));leader=0
        break
      }
    }
    if(Number.isFinite(gap)) {
      const stop=Math.sqrt(Math.max(0,2*4.6*gap+leader*leader))
      target=Math.min(target,stop,Math.max(0,leader+gap*.92))
      if(gap<.27 && leader<.3) target=0
    }
    if (car.blocked>0) target=0
    if(car.distant && d2<13**2 && car.speed>5) this.cue(car,'pass',.32+car.speed*.026)
    car.distant=d2>21**2
    const decel=gap<2.3?16.7:6.7
    const before=car.speed
    car.speed=clamp(target,before-decel*dt,before+2.9*dt)
    car.brake=mix(car.brake,(target+.35<before || target<.5)?1:0,1-Math.exp(-dt*15))
    if(car.speed<.09) car.idle+=dt
    else car.idle=0
    if (car.idle>18 && d2>45**2) {car.idle=1000;return}
    if (before>7 && car.speed<before-12*dt) this.cue(car,'brake',.6)
    if(car.speed<.005) return
    // Footprint-safe displacement even if the hero lands inside the
    // stopping distance. Preserve a moving leader's forward progress.
    const travel=Math.min(car.speed*dt,Math.max(0,gap)+leader*dt)
    if(travel<car.speed*dt&&dt>0)car.speed=travel/dt
    if(!this.graph.advance(car,travel,false,car.id+Math.floor(this.time*.15))) {
      car.speed=0
      car.blocked=3
      if(d2>54**2) car.idle=1000
      return
    }
    const point=along(car.route,car.s,car.side,this.point)
    const newYaw=Math.atan2(-point.dx*car.direction,-point.dz*car.direction)
    const diff=Math.atan2(Math.sin(newYaw-car.yaw),Math.cos(newYaw-car.yaw))
    if(Math.abs(diff)>.68 && !car.route.highway) {
      car.speed=Math.min(car.speed,5.8)
      car.flashTime=1.35
    }
    car.yaw=approachAngle(car.yaw,newYaw,1-Math.exp(-dt*6.5))
    const ax=point.x-car.x,az=point.z-car.z
    const amount=Math.min(1,(travel+dt*2.15)/Math.max(.0001,Math.hypot(ax,az)))
    car.x+=ax*amount
    car.z+=az*amount
    car.wheel+=travel/VEHICLES[car.kind].wheel
    if(route!==car.route) car.cruise=car.route.speed*(.86+.25*random(car.id+61))
    this.align(car)
  }

  update(dt:number,position:THREE.Vector3,camera:THREE.PerspectiveCamera,shadows:ContactShadows) {
    if(this.player.distanceToSquared(position)>this.radius*this.radius) {
      this.initialized=false
      this.nextSpawn=0
    }
    this.player.copy(position)
    this.time+=dt
    this.passages.clear()
    let count=0
    this.parkedCount=0
    for(const car of this.vehicles) {
      if(car.idle>950 || !this.graph.has(car.route) || distanceSq(position.x,position.z,car.x,car.z)>(this.radius+42)**2) {
        this.active.delete(car.id)
        continue
      }
      const k=trafficKey(Math.floor(car.x/22),Math.floor(car.z/22))
      car.next=this.passages.get(k)
      this.passages.set(k,car)
      this.vehicles[count++]=car
      if(car.parked)this.parkedCount++
    }
    this.vehicles.length=count
    if((this.nextSpawn-=dt)<=0 || !count) {
      this.populate()
      this.nextSpawn=.61
    }
    this.frustum.setFromProjectionMatrix(this.projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    this.cameraCars.length=0
    for(const car of this.vehicles) {
      this.drive(car,dt)
      this.sphere.center.set(car.x,car.y+1.0,car.z)
      this.sphere.radius=car.length*.5+.59
      if(!this.frustum.intersectsSphere(this.sphere)) continue
      car.camera=camera.position.distanceTo(this.sphere.center)
      this.cameraCars.push(car)
    }
    this.cameraCars.sort((a,b)=>a.camera-b.camera)
    this.draw.begin()
    this.pools.begin()
    if(this.runaway) {
      const car=this.runaway
      const distance=camera.position.distanceTo(this.sphere.center.set(car.x,car.y+1,car.z))
      this.draw.draw(car,distance,'pursuit')
      shadows.add(car.x,car.y,car.z,car.yaw,car.width*.89,car.length*.696,.93)
      if(!car.parked)this.pools.add(car)
    }
    for(const car of this.cameraCars) {
      const incident=this.incident
      const trapped=car.parked&&!!incident&&car.x===incident.x&&car.z===incident.z
      this.draw.draw(car,car.camera,trapped?'rescue':undefined)
      if(car.camera<154) shadows.add(car.x,car.y,car.z,car.yaw,car.width*.89,car.length*.696,.93)
      if(!car.parked && car.camera<143) this.pools.add(car)
    }
    this.draw.end()
    this.pools.end()
  }
  dispose(){
    this.draw.dispose()
    this.pools.dispose()
    this.vehicles.length=this.cameraCars.length=0
    this.passages.clear()
    this.active.clear()
  }
}

class Headlights {
  private material=new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,polygonOffset:true,polygonOffsetUnits:-2,
    uniforms:{light:{value:0}},
    vertexShader:/* glsl */`
      varying vec2 vBeam;
      void main() {
        vBeam=uv;
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
      }`,
    fragmentShader:/* glsl */`
      varying vec2 vBeam;
      uniform float light;
      void main(){
        float d=vBeam.y;
        float x=abs(vBeam.x-.5);
        float e=(x-.104-d*.063)/(.09+.16*d);
        float power=smoothstep(0.,.085,d)*(1.-smoothstep(.06,1.,d))*exp(-e*e*2.);
        gl_FragColor=vec4(.52,.63,.81,power*light*.42);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
  private mesh:THREE.InstancedMesh
  private matrix=new THREE.Matrix4()
  private offset=new THREE.Vector3()
  private euler=new THREE.Euler()
  constructor(scene:THREE.Scene) {
    this.mesh=new THREE.InstancedMesh(new THREE.PlaneGeometry(7.5,12).rotateX(-Math.PI*.5),this.material,128)
    this.mesh.visible=false
    this.mesh.frustumCulled=false
    this.mesh.name='Headlight pools'
    this.mesh.renderOrder=3
    scene.add(this.mesh)
  }
  begin(){
    this.mesh.count=0
    this.material.uniforms.light.value=clamp(lightCycle.night.value+.55*lightCycle.storm.value)
  }
  add(car:TrafficVisual & {length:number}) {
    if(this.material.uniforms.light.value<.02 || this.mesh.count>=128) return
    this.matrix.makeRotationFromEuler(this.euler.set(car.pitch,car.yaw,car.roll,'YXZ'))
    this.offset.set(0,.054,-6-car.length*.48).applyMatrix4(this.matrix)
    this.matrix.setPosition(car.x+this.offset.x,car.y+this.offset.y,car.z+this.offset.z)
    this.mesh.setMatrixAt(this.mesh.count++,this.matrix)
  }
  end() {
    this.mesh.visible=this.mesh.count>0
    if(this.mesh.count) this.mesh.instanceMatrix.needsUpdate=true
  }
  dispose() {
    this.mesh.removeFromParent()
    this.mesh.geometry.dispose()
    this.material.dispose()
    this.mesh.dispose()
  }
}
