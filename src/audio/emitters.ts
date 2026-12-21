import { Vector3 } from 'three'
import { random, key2 } from '../street/math'
import { castTime } from '../motion/cast'
import type { MotionState } from '../motion/types'
import type { Enemy, EnemyKind } from '../combat/types'
import type { SoundFrame, RoadSource } from './types'
import type { Site } from './site'
import { Mixer, clamp } from './mixer'

const pitch:Record<EnemyKind,number>={sentry:1,murmuration:1.22,switchback:.96,tempest:1.15,doom:.79}

/** Persistent selection makes a bus stable against nearly equidistant traffic.
 * Score loudness and distance in 3D so a busy street under a high roof costs
 * only the existing distant sound bed. */
export class TrafficPair {
  first?:RoadSource
  second?:RoadSource
  select(cars:readonly RoadSource[]|undefined,ear:Vector3) {
    const a=this.first,b=this.second
    this.first=this.second=undefined
    if(!cars)return
    let nearest=Infinity,next=Infinity
    for(const car of cars) {
      if(car.parked)continue
      const d=(car.x-ear.x)**2+(car.y-ear.y)**2+(car.z-ear.z)**2
      if(d>56**2)continue
      const bonus=(car===a||car===b)?.69:1
      const weight=car.kind===4?.68:car.kind===3?.8:1
      const rank=d*bonus*weight/(.73+.33*clamp((car.speed??0)/12))
      if(rank<nearest){
        this.second=this.first;next=nearest
        this.first=car;nearest=rank
      } else if(rank<next) {
        this.second=car;next=rank
      }
    }
  }
}

export class Emitters {
  readonly pair=new TrafficPair()
  private readonly velocity=new Vector3()
  private readonly grass=new Vector3()
  private readonly along=new Vector3()
  private readonly at=new Vector3()
  constructor(private readonly mixer:Mixer){}

  update(frame:SoundFrame,site:Site,urban:number) {
    const {cars,motion,incident,pursuit,combat,ground,water}=frame
    const p=motion.pos
    const rain=clamp(frame.storm??0)
    const wet=clamp(frame.wet??rain)
    this.flight(motion)
    this.pair.select(cars,p)
    if(this.pair.first)this.car(this.pair.first,wet)
    if(this.pair.second)this.car(this.pair.second,wet)
    if(pursuit&&pursuit.phase!=='lost'&&pursuit.phase!=='saved'&&p.distanceToSquared(pursuit)<95**2){
      this.mixer.track('pursuit','diesel',{at:pursuit,height:.68,seed:731,range:20,gain:.41,
        rate:.75+.69*clamp(pursuit.speed/21),hz:4700})
    }
    if(incident&&p.distanceToSquared(incident)<55**2){
      const stress=1-clamp(incident.remaining/32)
      this.mixer.track('steam','steam',{at:incident,height:1.1,seed:137,range:11,
        gain:.29+.097*stress,rate:.81+.27*stress,hz:10300})
    }

    let foe:Enemy|undefined
    for(const e of combat?.enemies??[]){
      if(e.hp<=0||e.distance>(e.engaged?52:13))continue
      if(!foe||e.distance<foe.distance)foe=e
    }
    this.foe(combat?.warning?.enemy??foe)

    const vegetation=Math.max(site.green,(1-urban)*.63)
    const insects=clamp(frame.night??0)*vegetation*(1-rain)**2*clamp(1-(p.y-ground)/24)
    if(!water&&insects>.03){
      // Emit from stable mapped trunks where possible. In treeless fields two
      // interleaved world-space cells prevent a chirp from following the camera.
      for(let i=0;i<2;i++) {
        const x=Math.round((p.x+18*i)/36)*36-18*i
        const z=Math.round((p.z+18*i)/36)*36-18*i
        const at=!i&&site.tree?site.treeAt:this.grass.set(x,ground+.31,z)
        const seed=key2(Math.round(at.x),Math.round(at.z))
        this.mixer.track('insect'+seed,'crickets',{at,seed,range:13,
          gain:insects*(.134+.045*i),rate:.87+.22*random(seed),hz:10000})
      }
    }
  }

  private flight(m:MotionState) {
    for(const line of m.anchors) {
      if(line.age<(line.flight??castTime(line.length))||line.tension<.08)continue
      const direction=this.along.subVectors(line.point,m.pos)
      direction.y-=1.34
      const length=direction.length()
      if(length<.12)continue
      direction.multiplyScalar(1/length)
      const transverse=Math.sqrt(Math.max(0,m.vel.lengthSq()-m.vel.dot(direction)**2))
      const crosswind=clamp(transverse/54)
      const stretch=clamp((line.stretch??0)/1.25)
      // For a fixed linear density, string frequency scales as sqrt(T)/L.
      // The recorded hand foley stays at the wrist while these resonances
      // track the first free span, including a change in direction at a bend.
      const rate=clamp(Math.sqrt(line.tension/.62)*40/Math.max(3,line.length),.51,1.82)
      const at=this.at.copy(m.pos)
      at.y+=1.34
      at.addScaledVector(direction,Math.min(length*.42,6.3))
      this.mixer.track('line'+line.side,'line',{
        at,group:'effects',seed:line.side,range:11,rate,
        gain:line.tension*(.063+.14*crosswind+.075*stretch),hz:2050+4100*crosswind,
      })
    }
    if(m.mode!=='glide')return
    const flow=clamp((m.vel.length()-5)/56)
    const lean=Math.sin(m.roll)
    for(const side of [-1,1]){
      const forward=m.forward
      const at=this.at.copy(m.pos).addScaledVector(forward,-.37)
      at.x-=forward.z*side
      at.z+=forward.x*side
      at.y+=1.23+.8*lean*side
      this.mixer.track('wing'+side,'wing',{
        at,velocity:m.vel,group:'effects',seed:side*11,range:3,
        gain:flow*(.11+.047*lean*side),rate:.75+.63*flow+side*(.047+.13*lean),
        hz:2600+5500*flow,
      })
    }
  }

  private car(car:RoadSource,wet:number) {
    const speed=Math.max(0,car.speed??0)
    const velocity=this.velocity.set(-Math.sin(car.yaw)*speed,0,-Math.cos(car.yaw)*speed)
    const heavy=car.kind>=3
    const pedal=1-.52*clamp(car.brake??0)
    const variation=.93+.14*random(car.id)
    const motion=clamp(speed/17)
    // Firing frequency follows shaft speed, with a short drop after upshift.
    const rev=speed<6?.52+.089*speed:speed<13?.76+.047*(speed-6):.87+.034*(speed-13)
    const gain=(heavy?.26:.19)*(.61+motion*.8)*pedal
    this.mixer.track('motor'+car.id,heavy?'diesel':'engine',{at:car,height:heavy?.9:.55,velocity,seed:car.id,
      gain,rate:clamp(rev*variation,.51,1.72),range:heavy?11:9,hz:2120+4100*motion})
    if(speed>1.4){
      this.mixer.track('tread'+car.id,'rubber',{at:car,height:.21,velocity,seed:car.id+31,
        gain:(.13+.14*wet)*motion**.72*(heavy?1.18:1),rate:(.72+.42*motion)*variation,
        range:8,hz:3050+2100*motion+5900*wet})
    }
  }

  private foe(e?:Enemy) {
    if(!e||e.hp<=0||e.distance>66)return
    const rotor=e.kind==='sentry'||e.kind==='murmuration'
    const power=clamp(e.charge??0)
    const seed=e.id?.length??0
    this.mixer.track('foe'+(e.id??e.kind),rotor?'rotors':'reactor',{
      at:e.position,seed,group:'effects',range:rotor?12:19,
      gain:(e.engaged?.185:.084)*(e.behavior==='stunned'?.24:1)+.115*power+.07*clamp(e.shield??0),
      rate:pitch[e.kind]*(1+.29*power+.045*((e.phase??1)-1)),hz:3260+4940*power,
    })
  }
}
