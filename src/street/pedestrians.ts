import * as THREE from 'three'
import type { Building } from '../geo/types'
import { sweep } from '../motion/geometry'
import { lightCycle, type Quality } from '../environment'
import { terrain } from '../terrain'
import { approachAngle, clamp, distanceSq, hash, key2, mix, random, smooth, segmentSq } from './math'
import { along, cellDist2, scratchPoint, type Route, type RoadCell } from './network'
import { canWalk, crossing, signalAge, walkOffset, walkerHeight, type Journey, type StreetGraph } from './paths'
import { BENCH, CART, type Site } from './sites'
import { commuterPalette, PeopleMesh, type Gesture, type WalkerPose } from './peopleMesh'
import type { StreetContact, StreetEvent, StreetListener, StreetPhoto } from './events'
import type { ContactShadows } from './shadows'
import type { StreetIncident,ExitPlan } from './roadside'
import { seatedDrop, strideLength } from './walkerGait'

const NAMES = ['Alex','Esme','Adrian','Mina','Leo','Tess','Nico','Priya','Drew','Zuri','Jay','Olivia',
  'Jonah','Rae','Malik','Nora','Jules','Inez','Sam','Maya','Vic','Camille','Evan','Ashley','Riley','Dani',
  'Omar','Lara','Dev','Robin','Elliot','Naomi','Micah','Kim','Ari','Sasha','Ben','Simone','Diego','Leah']
const GREETINGS = [
  'How’s the view up there?', 'Hey! Watch the traffic.', 'My brother won’t believe this.',
  'You picked a good day to fly.', 'Good to see you.', 'You make that look easy.',
  'I almost walked right past you.', 'Hey, stay safe up there.', 'You’re the one on the news!',
  'Hi! I can’t believe you stopped.', 'Thanks for looking out for us.', 'Have a good one!',
]
const PHOTOS = ['Right there. Hold still!', 'One for the group chat.', 'Look this way!', 'My sister’s never going to believe this.', 'Okay, give me a pose.']
const RAIN = ['Aren’t those rooftops slippery?', 'Stay dry up there!', 'Did you swing all the way here in this?']
const NIGHT = ['Another late shift?', 'Thanks for walking with me.', 'Do you ever get any sleep?']
const CART_LINES = ['Same as last time?', 'You’ve got time for a coffee, right?', 'How do you take your coffee?']
const RUNNER = ['Trying to keep up with you!', 'Quick hello. I’m on the clock.', 'I’ll take the long way. You take the rooftops.']
const RESPONSE = ['Back already?', 'Hey again!', 'I was just telling someone I met you.', 'See you around, neighbor.']
const LANDING = ['Do your knees ever get used to that?', 'I felt that one under my feet!', 'You came out of nowhere!']
const WITNESS = ['I saw you get that driver out. Nice work.', 'I thought that car was about to go up!', 'That driver owes you a ride.']

type Civilian = WalkerPose & Journey & {
  counter?:Site
  bench?:Site
  furniture?:Site[]
  escape?:ExitPlan
  witness?:StreetIncident
  grateful?:boolean
  sawRescue?:number
  sawLanding?:number
  mark?:{
    pose:StreetPhoto
    x:number; y:number; z:number; s:number; room:number
    nextS:number; nextRoom:number; travel:number
  }
  cruise: number
  voice: number
  notice: number
  hold: number
  duration: number
  gaze: number
  cool: number
  stress: number
  reaction: number
  room: number
  lane: number
  visits: number
  manual: boolean
  clicked: boolean
  friend: Civilian | undefined
  dist: number
  cameraDist: number
  patience: number
  attention: number
  nextIdle: number
  next: Civilian | undefined
}

function contact(p:Civilian,gesture:StreetContact['gesture'],time:number): StreetContact {
  const key=hash(p.id+89*p.visits)
  const rescue=time-(p.sawRescue??-100)<32
  const landing=time-(p.sawLanding??-100)<8
  let set=p.visits>1?RESPONSE:p.counter?CART_LINES:
    lightCycle.storm.value>.56?RAIN:p.cruise>2.2?RUNNER:lightCycle.night.value>.68?NIGHT:GREETINGS
  if(gesture==='selfie'){
    set=p.mark?.pose.paired?['Lean in a little.','Let’s get both of us in this one.','Ready? Three, two…']:PHOTOS
  }else if(p.grateful){
    set=p.visits>1?['I’m okay now. My ride’s coming.', 'My hands finally stopped shaking.']:['You got me out. Thank you.']
  }else if(rescue)set=p.visits>1?['Someone’s already called for help.']:WITNESS
  else if(landing)set=p.visits>1?['Mind giving me a little warning next time?']:LANDING
  return {
    id:p.id,x:p.x,y:p.y,z:p.z,
    name:NAMES[(hash(p.id+102)%20)*2+(p.model%2)],
    voice:p.voice,gesture,line:set[key%set.length],
    pose:gesture==='selfie'?p.mark?.pose:undefined,
  }
}
function faceToward(x:number,z:number,tx:number,tz:number) {return Math.atan2(x-tx,z-tz)}
const crowdKey=(x:number,z:number)=>x*524288+z

const walkingRoom=(route:Route)=>route.road.kind==='trail'?.52+route.footfall*.67:Math.max(.2,route.walk*.5-.26)

export class Pedestrians {
  readonly ready: Promise<void>
  private draw:PeopleMesh
  private people:Civilian[]=[]
  private present=new Set<number>()
  private visible:Civilian[]=[]
  private lanes=new Map<number,Civilian>()
  private furniture=new Map<RoadCell,Site[]>()
  private projection=new THREE.Matrix4()
  private frustum=new THREE.Frustum()
  private sphere=new THREE.Sphere(new THREE.Vector3(),1.34)
  private point=scratchPoint()
  private previous=new THREE.Vector3()
  private velocity=new THREE.Vector3()
  private player=new THREE.Vector3()
  private active?:Civilian
  private lastEvent=-5
  private time=0
  private refresh=0
  private populated=false
  private capacity:number
  private radius:number
  constructor(scene:THREE.Scene, private graph:StreetGraph, private quality:Quality, private emit:StreetListener) {
    this.draw=new PeopleMesh(scene,quality)
    this.ready=this.draw.ready
    this.capacity=quality==='low'?36:quality==='medium'?94:162
    this.radius=quality==='low'?85:quality==='medium'?138:190
  }
  add(cell:RoadCell,objects:Site[]) {
    this.center.x=Infinity
    // Forecourt seating may arrive after its road cell or be exchanged
    // when a neighbouring cell streams in. Keep the live fixture list.
    this.furniture.set(cell,objects)
  }
  remove(cell:RoadCell) {
    this.center.x=Infinity
    const sites=this.furniture.get(cell)
    if(sites)for(const p of this.people)if(p.furniture===sites)p.furniture=undefined
    this.furniture.delete(cell)
  }

  /** Small local bins used both for pedestrian passing and for drivers yielding. */
  occupied(x:number,y:number,z:number,radius:number) {
    const cx=Math.floor(x/3),cz=Math.floor(z/3)
    for(let ix=cx-1;ix<=cx+1;ix++) for(let iz=cz-1;iz<=cz+1;iz++) {
      let person=this.lanes.get(crowdKey(ix,iz))
      while(person) {
        if(Math.abs(y-person.y)<2 && distanceSq(x,z,person.x,person.z)<radius*radius) return true
        person=person.next
      }
    }
    return false
  }

  private camera = new THREE.Vector3()
  private screen = new THREE.Vector3()
  private sightStart = new THREE.Vector3()
  private sightEnd = new THREE.Vector3()
  private nearBuildings: Building[]=[]
  private center = new THREE.Vector3(Infinity,Infinity,Infinity)
  private recentLanding = -100
  private falling = false

  /** Cache a small set of polygons only when there is someone nearby.
   * An exact sweep catches thin walls, courtyards and elevated sections
   * even if the opposing footprint belongs to a neighboring map tile. */
  private buildings() {
    if(this.center.distanceToSquared(this.player)<8**2)return this.nearBuildings
    this.center.copy(this.player)
    this.nearBuildings.length=0
    for(const cell of this.graph.cells.values()){
      const left=cell.tile.tx*512, top=cell.tile.tz*512
      if(Math.abs(left+256-this.player.x)>452 || Math.abs(top+256-this.player.z)>452)continue
      for(const b of cell.tile.buildings){
        const a=b.points
        let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity
        for(let i=0;i<a.length;i+=2){
          x0=Math.min(x0,a[i]);x1=Math.max(x1,a[i])
          z0=Math.min(z0,a[i+1]);z1=Math.max(z1,a[i+1])
        }
        if(x1<this.center.x-42||x0>this.center.x+42||z1<this.center.z-42||z0>this.center.z+42)continue
        this.nearBuildings.push(b)
      }
    }
    return this.nearBuildings
  }

  private sees(p:Civilian,camera=false){
    this.sightStart.set(p.x,p.y+1.66*p.height+seatedDrop(p),p.z)
    this.sightEnd.copy(this.player).y+=1.65
    const buildings=this.buildings()
    if(sweep(buildings,this.sightStart,this.sightEnd,.025))return false
    return !camera || !sweep(buildings,this.sightStart,this.camera,.025)
  }

  private rank(p:Civilian,limit:number) {
    const d=distanceSq(p.x,p.z,this.player.x,this.player.z)
    if(p.escape||p.stress>0||d>limit*limit||Math.abs(p.y-this.player.y)>2.3)return Infinity
    if(p.seated && Math.sin(p.yaw)*(p.x-this.player.x)+Math.cos(p.yaw)*(p.z-this.player.z)<-.1)return Infinity
    // Use the projected upper torso, rather than proximity alone. A closer
    // person behind the camera must not steal a greeting meant for a face.
    const q=this.screen.set(p.x,p.y+1.37*p.height+seatedDrop(p),p.z).applyMatrix4(this.projection)
    if(q.z< -1||q.z>1||Math.abs(q.x)>.985||Math.abs(q.y)>1.04)return Infinity
    if(!this.sees(p,true))return Infinity
    return Math.sqrt(d)+3.9*q.x*q.x+1.52*q.y*q.y-(p.manual?1.45:0)-(p.grateful?.48:0)
  }

  /** Find a reachable mark on the same sidewalk. A vendor, someone on the
   * opposite curb or someone too far away can photograph the hero in place. */
  private photoMark(p:Civilian) {
    const h=this.player
    const ax=this.camera.x-h.x,az=this.camera.z-h.z
    const distance=Math.hypot(ax,az)
    const fx=distance>.01?ax/distance:0,fz=distance>.01?az/distance:1
    let x=p.x,y=p.y,z=p.z,s=p.s,room=p.room
    let yaw=p.seated?p.yaw:faceToward(p.x,p.z,h.x,h.z)
    let paired=false
    const origin=along(p.route,p.s,p.side,this.point)
    const dx=origin.dx,dz=origin.dz
    const edge=p.route.road.kind==='trail'?Math.max(.1,p.route.half-.26):Math.max(.13,p.route.walk*.5-.22)
    const route=p.route
    if(!p.counter&&!p.seated&&Math.abs(p.y-h.y)<.45&&p.dist<3.16**2&&crossing(p,origin.node)>1.3){
      const prefer=(p.x-h.x)*fz-(p.z-h.z)*fx<0?-1:1
      const plus=this.sightStart.set(p.x,p.y+.92,p.z)
      let best=Infinity
      for(const side of [prefer,-prefer]) for(const offset of [0,.34,-.33]){
        const tx=h.x+side*.76*fz+offset*fx,tz=h.z-side*.76*fx+offset*fz
        const nextS=p.s+(tx-p.x)*dx+(tz-p.z)*dz
        if(nextS<.4||nextS>route.length-.4)continue
        const node=along(route,nextS,p.side,this.point)
        const extra=clamp((tz-node.z)*dx-(tx-node.x)*dz,-edge,edge)
        const goal=along(route,nextS,p.side+extra,this.point)
        const gap=distanceSq(p.x,p.z,goal.x,goal.z),sep=distanceSq(h.x,h.z,goal.x,goal.z)
        if(gap>2.08**2||sep<.61**2||sep>1.08**2||this.graph.solid(goal.x,goal.z))continue
        if(segmentSq(h.x,h.z,p.x,p.z,goal.x,goal.z)<.52**2)continue
        if(this.propAt(goal.x,goal.z)||this.propAt((p.x+goal.x)*.5,(p.z+goal.z)*.5))continue
        const height=walkerHeight(route,nextS,goal.x,goal.z,goal.node)
        if(Math.abs(height-p.y)>.27)continue
        if(this.people.some(other=>other!==p && Math.abs(other.y-p.y)<1.9 &&
          segmentSq(other.x,other.z,p.x,p.z,goal.x,goal.z)<.55**2))continue
        const end=this.sightEnd.set(goal.x,height+.92,goal.z)
        if(sweep(this.buildings(),plus,end,.27,.78,.88))continue
        const score=gap+.48*offset*offset+4*distanceSq(tx,tz,goal.x,goal.z)
        if(score>=best)continue
        best=score
        x=goal.x;y=height;z=goal.z;s=nextS;room=extra
        yaw=Math.atan2(-fx,-fz)-side*.22
        paired=true
      }
    }
    p.phoneSide=paired&&((h.x-x)*Math.cos(yaw)-(h.z-z)*Math.sin(yaw)<0)?-1:1
    const right=.218*p.width*p.phoneSide, forward=.48*p.width
    const pose:StreetPhoto={x,y,z,yaw,paired,shutter:1.55,
      phoneX:x+Math.cos(yaw)*right-Math.sin(yaw)*forward,
      phoneY:y+1.79*p.height+seatedDrop(p),phoneZ:z-Math.sin(yaw)*right-Math.cos(yaw)*forward}
    return {pose,x:p.x,y:p.y,z:p.z,s:p.s,room:p.room,nextS:s,nextRoom:room,
      travel:paired?clamp(.27+Math.hypot(x-p.x,z-p.z)*.49,.32,1.06):0}
  }

  private respond(p:Civilian,dt:number) {
    const t=p.gestureTime, mark=p.mark
    const hero=this.player
    const face=faceToward(p.x,p.z,hero.x,hero.z)
    let heading=face
    let pitch=Math.atan2(hero.y+1.64-p.y-1.67*p.height-seatedDrop(p),Math.max(.42,Math.sqrt(p.dist)))
    let gaze=face
    if(mark) {
      const {pose}=mark
      const move=mark.travel?smooth(.09,.09+mark.travel,t):1
      const x=mix(mark.x,pose.x,move),z=mix(mark.z,pose.z,move)
      const step=Math.hypot(x-p.x,z-p.z)
      p.x=x;p.z=z;p.y=mix(mark.y,pose.y,move)
      p.s=mix(mark.s,mark.nextS,move)
      p.room=mix(mark.room,mark.nextRoom,move)
      p.speed=clamp(step/Math.max(dt,.001),0,2.2)
      p.stride=(p.stride+step/strideLength(p))%1
      const align=smooth(.12+.42*mark.travel,.49+.7*mark.travel,t)
      const approach=step>.0001?faceToward(mark.x,mark.z,pose.x,pose.z):face
      heading=approachAngle(approach,pose.yaw,align)
      const cameraLook=faceToward(x,z,pose.phoneX,pose.phoneZ)
      gaze=approachAngle(face,cameraLook,smooth(.17,.68,t))
      pitch=mix(pitch,.157,smooth(.27,.82,t))
    }else p.speed=0
    if(p.counter){
      const home=p.counter.yaw+Math.PI
      const angle=heading-home
      heading=home+clamp(Math.atan2(Math.sin(angle),Math.cos(angle)),-1.02,1.02)
    }
    // The eyes lead, the shoulders follow, then a planted foot accepts weight.
    const turn=p.seated?0:heading-p.yaw
    const rate=smooth(.025,.16,t)*dt*6.1
    p.yaw+=clamp(Math.atan2(Math.sin(turn),Math.cos(turn)),-rate,rate)
    const glance=gaze-p.yaw
    p.eyeYaw=Math.atan2(Math.sin(glance),Math.cos(glance))
    p.eyePitch=pitch
    p.look=mix(p.look,clamp(p.eyeYaw,-1.13,1.13),1-Math.exp(-dt*13))
    p.pitch=mix(p.pitch,clamp(pitch,-.48,.61),1-Math.exp(-dt*9.5))
    if(p.gesture==='selfie'&&!p.clicked&&mark&&t>=mark.pose.shutter){
      p.clicked=true
      if(this.sees(p)&&p.dist<9.3**2)this.cue(p,'shutter',.78,true)
    }
  }

  private cue(p:Civilian,kind: StreetEvent['kind'],energy:number,force=false) {
    if(!force && (p.dist>23*23 || this.time-this.lastEvent<.49)) return
    this.lastEvent=this.time
    this.emit({kind,x:p.x,y:p.y+1.55*p.height+seatedDrop(p),z:p.z,voice:p.voice,energy:clamp(energy)})
  }

  private partWays(p:Civilian) {
    const partner=p.friend
    if(partner?.friend===p) {
      partner.friend=undefined
      partner.hold=Math.min(partner.hold,.34)
      partner.duration=Math.min(partner.duration,partner.gestureTime+.34)
    }
    p.friend=undefined
  }

  private perform(p:Civilian,gesture:Gesture,duration:number,stop=true) {
    this.partWays(p)
    p.gesture=gesture
    p.gestureTime=0
    p.duration=duration
    p.clicked=false
    p.manual=false
    p.phoneSide=1
    p.mark=undefined
    p.hold=stop?duration:0
    p.witness=undefined
    p.cool=duration+4+9*random(p.id+this.time*43)
    p.intensity=0
  }

  get nearby():StreetContact|null {
    const p=this.active
    return p ? contact(p,'wave',this.time) : null
  }

  greet(selfie=false):StreetContact|null {
    let p=this.active
    if(!p||!Number.isFinite(this.rank(p,6.3))){
      p=undefined
      let best=Infinity
      for(const q of this.people) {
        const rank=this.rank(q,9.2)
        if(rank<best){best=rank;p=q}
      }
    }
    if(!p) return null
    const gesture=selfie?'selfie':p.patience>.82?'cheer':p.attention<.18?'nod':'wave'
    this.perform(p,gesture,selfie?2.54:1.97)
    if(selfie)p.mark=this.photoMark(p)
    if(this.time-this.recentLanding<6.4&&p.dist<6.8**2)p.sawLanding=this.recentLanding
    p.manual=true
    p.visits++
    p.gaze=p.duration+.58
    p.hold=p.gaze
    p.speed=0
    this.active=p
    this.cue(p,gesture==='cheer'?'cheer':gesture==='selfie'?'chatter':'wave',.91,true)
    return contact(p,gesture,this.time)
  }

  react(x:number,y:number,z:number,energy:number) {
    const radius=7+clamp(energy,0,2)*13
    for(const p of this.people) {
      const dist2=distanceSq(x,z,p.x,p.z)+(y-p.y-1)**2
      if(dist2>radius*radius || (p.manual && energy<.7)) continue
      p.stress=Math.max(p.stress,1.1+3.5*(1-Math.sqrt(dist2)/radius)+p.patience)
      const q=along(p.route,p.s,p.side,this.point)
      p.direction=(p.x-x)*q.dx+(p.z-z)*q.dz<0?-1:1
      p.reaction=.09+random(p.id+42)*.34
      this.perform(p,'flinch',.7+.55*p.attention,false)
      p.hold=p.reaction
      p.gaze=0
      this.cue(p,energy>.8?'shout':'gasp',energy)
    }
  }

  witness(at:StreetIncident,saved:boolean) {
    for(const p of this.people){
      const d=distanceSq(p.x,p.z,at.x,at.z)
      if(d>17**2 || Math.abs(p.y-at.y)>2.5 || p.manual || p.escape || p.stress>0)continue
      if(saved) {
        if(!this.sees(p))continue
        p.sawRescue=this.time
        if(p.attention<.48)continue
        this.perform(p,p.attention>.8?'cheer':'wave',1.37+p.patience)
        p.gaze=p.duration
        this.cue(p,'cheer',.82)
      } else {
        if(d<4.3**2) {
          const q=along(p.route,p.s,p.side,this.point)
          p.direction=(p.x-at.x)*q.dx+(p.z-at.z)*q.dz<0?-1:1
          p.stress=2.4+p.patience
          this.perform(p,'flinch',.71,false)
          this.cue(p,'gasp',.79)
        } else if(p.attention>.29) {
          this.perform(p,p.patience>.66?'phone':'point',2.8+p.attention*4)
          p.witness=at
          this.cue(p,'warn',.84)
        }
      }
    }
  }

  evacuate(plan:ExitPlan) {
    this.spawn(plan.route,plan.s,plan.id,undefined,plan)
  }

  private propAt(x:number,z:number) {
    return this.graph.cells.get(Math.floor(x/512)+Math.floor(z/512)*65536)?.barriers.objectNear(x,z,.24)
  }

  private spawn(route:Route,s:number,id:number,fixture?:Site,exit?:ExitPlan,alongside?:Civilian):Civilian|undefined {
    if(this.present.has(id) || this.people.length>=this.capacity+(exit?12:fixture?9:0)) return
    const bench=fixture?.kind===BENCH?fixture:undefined
    const counter=fixture?.kind===CART?fixture:undefined
    // Evening footfall falls more slowly in nightlife and campus corridors.
    // Apply only to new arrivals, so weather never despawns visible walkers.
    if(!exit&&!fixture) {
      const night=lightCycle.night.value*(.52-.38*clamp(route.footfall))
      if(random(id+833)<night+.17*lightCycle.storm.value)return
    }
    const dir=alongside?.direction??(random(id+1)>.5?1:-1)
    const side=exit?.side??alongside?.side??walkOffset(route)*(random(id+2)<.5?1:-1)
    // Keep a little lateral variation at walking speed, avoiding the perfectly
    // aligned columns created by always using the centre of the sidewalk.
    const lane=fixture||exit?0:alongside?alongside.lane+(alongside.lane>0?-1.11:1.11):
      (random(id+143)*2-1)*Math.min(walkingRoom(route)*.42,.41)
    const point=along(route,s,side+lane,this.point)
    // Hardware faces local -X. Choose a place between the two armrests,
    // leaving a few centimetres between the back slats and the coat.
    const lateral=bench?(random(id+21)-.5)*.477:0
    const x=bench?bench.x-.054*Math.cos(bench.yaw)+lateral*Math.sin(bench.yaw):
      counter?counter.x-.836*Math.sin(counter.yaw):point.x
    const z=bench?bench.z+.054*Math.sin(bench.yaw)+lateral*Math.cos(bench.yaw):
      counter?counter.z-.836*Math.cos(counter.yaw):point.z
    const a=route.nodes[point.node],b=route.nodes[point.node+1]
    if(!exit&&!fixture&&Math.min(a.from+s-a.s,b.to+b.s-s)<.64)return
    if(!exit&&(this.graph.solid(x,z)||(!fixture&&this.propAt(x,z))))return
    const d2=distanceSq(this.player.x,this.player.z,x,z)
    // Leave room for the hero after travel. A driver stepping out of a real
    // rescue vehicle and staff working a fixed stall have explicit marks.
    if(!exit&&!counter&&d2<(bench?1.23**2:this.populated?Math.min(49,this.radius*.43)**2:4.8**2))return
    if(!exit)for(const q of this.people) if (distanceSq(x,z,q.x,q.z)<1.15) return
    const y=fixture?fixture.y:walkerHeight(route,s,x,z,point.node)
    const model=hash(id+29)%4, height=(model%2?.87:.93)+random(id+31)*.124
    const speed=random(id+32)
    const cruise=alongside?.cruise??(fixture?0:speed>.956 ? 2.65+.65*random(id+3):1.02+speed*.64)
    const p:Civilian={
      route,id,s,side,direction:dir,rank:0,model,x,y,z,counter,bench,staff:!!counter,seated:!!bench,
      yaw:bench?bench.yaw+Math.PI/2:counter?counter.yaw+Math.PI:Math.atan2(-point.dx*dir,-point.dz*dir),look:0,pitch:0,
      height,width:height*(.91+random(id+53)*.18),palette:commuterPalette(id,model),
      cruise,speed:cruise,stride:random(id+9),voice:((model%2)+random(id+11))*.5,
      gesture:'none',gestureTime:0,intensity:0,duration:0,clicked:false,
      notice:0,hold:0,gaze:0,cool:0,stress:0,reaction:0,room:lane,lane,visits:0,
      manual:false,dist:d2,cameraDist:Infinity,patience:random(id+7),attention:random(id+8),
      nextIdle:this.time+1+random(id+64)*26,friend:undefined,next:undefined,
    }
    if(exit) {
      p.x=exit.doorX;p.z=exit.doorZ;p.y=exit.y
      p.yaw=faceToward(p.x,p.z,exit.x,exit.z)
      p.grateful=true
      p.escape=exit
      this.perform(p,'flinch',.64,false)
      this.cue(p,'gasp',.82,true)
    } else if(counter)p.palette[4]=0xebe2d0
    else if(bench) {
      p.nextIdle=this.time+4+random(id+39)*9
      if(random(id+55)<.47)this.perform(p,'phone',5+random(id+56)*9)
    }else if(!alongside&&random(id+55)<.126) this.perform(p,'phone',2.8+random(id+56)*6)
    this.present.add(id)
    this.people.push(p)
    return p
  }

  private replenish() {
    const {x,z}=this.player
    const seats:{site:Site,route:Route,objects:Site[],distance:number}[]=[]
    let available=this.quality==='low'?2:this.quality==='medium'?5:9
    for(const p of this.people)if(p.seated)available--
    for(const [cell,objects] of this.furniture) {
      if(!objects.length||cellDist2(cell,x,z)>(this.radius+12)**2)continue
      const route=cell.routes.find(canWalk)
      if(!route)continue
      for(const site of objects){
        if(site.kind!==CART && site.kind!==BENCH)continue
        const distance=distanceSq(x,z,site.x,site.z)
        if(distance>this.radius**2)continue
        if(site.kind===CART)this.spawn(route,0,key2(Math.round(site.x*37),Math.round(site.z*37)),site)
        else if(available>0)seats.push({site,route,objects,distance})
      }
    }
    seats.sort((a,b)=>a.distance-b.distance)
    for(const {site,route,objects} of seats) {
      if(available<=0)break
      const id=hash(key2(Math.round(site.x*100),Math.round(site.z*100))^BENCH)
      if(this.present.has(id))continue
      const paved=site.y-terrain(site.x,site.z)>.09
      const probability=(paved?.50:.29)*(1-.75*lightCycle.storm.value)*(1-.51*lightCycle.night.value)
      if(random(id+473)>probability)continue
      const p=this.spawn(route,0,id,site)
      if(p){p.furniture=objects;available--}
    }
    const candidates:{route:Route,s:number,id:number,d2:number}[]=[]
    this.graph.slots(x,z,this.radius,true,(route,s,id,_x,_z,d2)=>{
      if(!this.present.has(id)) candidates.push({route,s,id,d2})
    })
    candidates.sort((a,b)=>a.d2-b.d2)
    for(const {route,s,id} of candidates) {
      const lead=this.spawn(route,s,id)
      // Friends sharing a broad walkway arrive together at the same pace,
      // still free to part ways for a crossing, a greeting, or a hazard.
      if(lead&&!lead.hold&&lead.cruise<2&&walkingRoom(route)>1.11&&
          random(id+75)<.14+.22*route.footfall) {
        const at=clamp(s+random(id+546)*.49-.245,0,route.length)
        const other=this.spawn(route,at,hash(id+8493),undefined,undefined,lead)
        if(other) {
          const seconds=2.4+lead.patience*2.2
          this.perform(lead,'chat',seconds,false)
          this.perform(other,'nod',seconds,false)
          lead.gestureTime=other.gestureTime=.71*random(id+345)
          lead.friend=other;other.friend=lead
          lead.nextIdle=other.nextIdle=this.time+seconds+12+lead.attention*25
        }
      }
      if(this.people.length>=this.capacity) break
    }
    this.populated=this.people.length>0
  }

  private noticeHero(p:Civilian,dt:number) {
    const up=this.player.y-p.y
    const airborne=up>2.2, close=p.dist<26
    if(p.stress>0 || p.cool>0 || up< -2.4 || up>38 || p.dist>900 || (!airborne && !close && p.attention<.46)) {
      p.notice=0
      return
    }
    const gap=Math.sqrt(p.dist)
    const inRange=gap<(airborne?13+p.attention*15:2.6+p.attention*7.4)
    if(!inRange) {p.notice=0;return}
    const forward=-(Math.sin(p.yaw)*(this.player.x-p.x)+Math.cos(p.yaw)*(this.player.z-p.z))
    const fast=this.velocity.lengthSq()>85
    if(forward<-.43*gap && !(close||fast)) return
    p.notice+=dt
    if(p.notice<.08+p.patience*.39) return
    if(!this.sees(p)){p.notice=0;p.cool=.6;return}
    p.gaze=.84+p.attention*1.35
    p.cool=5+p.patience*9
    p.notice=0
    if (p.attention<.26 || p.cruise>2.2) return
    if(fast && gap<4.2 && up<3.2) {
      this.perform(p,'flinch',.78)
      this.cue(p,'gasp',.66)
    } else if (airborne && p.attention>.72) {
      this.perform(p,p.patience>.53?'selfie':'point',2.6)
      this.cue(p,'cheer',.62)
    } else if(close && p.attention>.66) {
      this.perform(p,p.patience>.66?'cheer':'wave',1.85)
      this.cue(p,'wave',.69)
    } else if(close && p.attention>.48) this.perform(p,'nod',1.0,false)
  }

  private walk(p:Civilian,dt:number) {
    const decay=1-Math.exp(-dt*5.4)
    p.hold=Math.max(0,p.hold-dt)
    p.gaze=Math.max(0,p.gaze-dt)
    p.cool=Math.max(0,p.cool-dt)
    p.stress=Math.max(0,p.stress-dt)
    p.reaction=Math.max(0,p.reaction-dt)
    if(p.dist<1000&&!p.escape) this.noticeHero(p,dt)
    if(p.gesture!=='none') {
      p.gestureTime+=dt
      const remain=p.duration-p.gestureTime
      const delay=p.manual?(p.mark?.pose.paired?.25+.38*p.mark.travel:.15):0
      p.intensity=smooth(delay,delay+(p.gesture==='flinch'?.12:.43),p.gestureTime)*smooth(0,.42,remain)
      if (p.gesture==='selfie' && !p.manual && !p.clicked && p.gestureTime>1.43) {
        p.clicked=true
        this.cue(p,'shutter',.78,p.manual)
      }
      if(remain<=0) {p.gesture='none';this.partWays(p);p.witness=undefined;p.manual=false;p.mark=undefined}
      if(p.manual){
        if(p.dist<10**2 && Math.abs(p.y-this.player.y)<2.6){this.respond(p,dt);return}
        p.manual=false;p.mark=undefined;p.hold=p.gaze=p.duration=p.intensity=0;p.gesture='none'
      }
    }
    if(p.escape) {
      const q=p.escape
      const gap=Math.hypot(q.x-p.x,q.z-p.z)
      const ds=Math.min(gap,2.05*dt)
      if(gap>.02) {
        p.x=mix(p.x,q.x,ds/gap)
        p.z=mix(p.z,q.z,ds/gap)
        p.speed=2.05
        p.stride=(p.stride+ds/strideLength(p))%1
        p.y=mix(p.y,q.y+.078,decay)
      } else {
        p.escape=undefined
        this.perform(p,'wave',3.2)
        p.gaze=3.4;p.speed=0
        this.cue(p,'wave',.89,true)
      }
      return
    }
    if(p.seated) {
      if(this.time>p.nextIdle && !p.stress && !p.hold && !p.gaze && p.gesture==='none'){
        p.nextIdle=this.time+14+random(p.id+this.time*13)*17
        this.perform(p,'phone',5.8+8*random(p.id+this.time*21))
      }
      const reading=p.gesture==='phone'?p.intensity:0
      const phase=this.time*.59+p.id%113
      const actor=p.witness??this.player
      const glancing=p.gaze>0||!!p.witness
      const turn=faceToward(p.x,p.z,actor.x,actor.z)-p.yaw
      const pitch=Math.atan2(actor.y+(p.witness?.92:1.64)-p.y-1.67*p.height-seatedDrop(p),Math.max(.5,Math.sqrt(p.dist)))
      const direction=glancing?clamp(Math.atan2(Math.sin(turn),Math.cos(turn)),-1.17,1.17):
        .31*Math.sin(phase)+.19*Math.cos(.427*phase)
      p.look=mix(p.look,mix(direction,-.10,reading),decay)
      p.pitch=mix(p.pitch,mix(glancing?clamp(pitch,-.55,.65):-.065+.063*Math.sin(phase*.87),-.43,reading),decay)
      p.speed=0
      return
    }
    if(p.counter) {
      const moving=p.gaze>0||p.manual
      const orientation=p.counter.yaw+Math.PI
      const gaze=moving?faceToward(p.x,p.z,this.player.x,this.player.z):orientation
      const sweep=Math.atan2(Math.sin(gaze-orientation),Math.cos(gaze-orientation))
      p.yaw=approachAngle(p.yaw,orientation+clamp(sweep*.64,-1.02,1.02),decay)
      p.look=mix(p.look,moving?sweep*.36:Math.sin(this.time*1.44+p.id%41)*.17,decay)
      p.pitch=mix(p.pitch,moving?0:-.34+.085*Math.sin(this.time*.83+p.id%63),decay)
      return
    }

    const route=p.route
    const start=along(route,p.s,p.side,this.point)
    let target=p.cruise*(1.+.14*lightCycle.storm.value)
    if(p.stress>0) target=3.1+p.patience*.83
    else if(p.gaze>0&&!p.hold)target*=1-.23*smooth(0,.64,p.gaze)
    let avoid=0
    const dx=start.dx*p.direction,dz=start.dz*p.direction
    const crossingGap=crossing(p,start.node)
    if(p.dist<58*58&&!p.manual&&!p.route.road.bridge) {
      const steer=this.graph.steer(p.x,p.z,dx,dz)
      if(steer)avoid=steer+(p.room-p.lane)*p.direction
    }
    if(crossingGap>-1.2 && crossingGap<1.7 && p.stress<=0) {
      const signal=signalAge(start.x,start.z,dx,dz,this.time)
      if(signal>8.5) target=0
    }

    const cx=Math.floor(p.x/3),cz=Math.floor(p.z/3)
    if(p.dist<70*70) {
      for(let i=cx-1;i<=cx+1;i++) for(let j=cz-1;j<=cz+1;j++) {
        let other=this.lanes.get(crowdKey(i,j))
        while(other) {
          if(other!==p) {
            const ox=other.x-p.x,oz=other.z-p.z
            const forward=ox*dx+oz*dz
            const right=oz*dx-ox*dz
            if(forward>0 && forward<2.47 && Math.abs(right)<.83) {
              avoid+=((right<0 || (Math.abs(right)<.20 && p.id<other.id))?1:-1)*(.88-forward*.25)
              if(forward<.94 && Math.abs(right)<.46) target*=smooth(.25,.94,forward)
            }
            if(this.time>p.nextIdle && !p.hold && !p.stress && !p.gaze && !p.manual && !other.manual &&
               !other.hold && !other.stress && !other.escape && !other.counter && !other.seated && !p.friend && !other.friend &&
               !other.witness && !p.witness && ox*ox+oz*oz<3.8 && crossingGap>3 && p.attention>.35) {
              const length=2.5+p.patience*4
              this.perform(p,'chat',length)
              this.perform(other,'nod',length)
              p.friend=other
              other.friend=p
              p.nextIdle=other.nextIdle=this.time+28+random(p.id+42)*44
              this.cue(p,'chatter',.45)
            }
          }
          other=other.next
        }
      }
    }
    if(p.dist<11 && Math.abs(p.y-this.player.y)<2.1 && !p.manual) {
      const px=this.player.x-p.x,pz=this.player.z-p.z
      const alongPlayer=px*dx+pz*dz,sidePlayer=pz*dx-px*dz
      if (alongPlayer>-.65 && Math.abs(sidePlayer)<1.0) {
        avoid+=(sidePlayer>0?-1:1)*1.35
        if(alongPlayer>.02 && alongPlayer<1.3 && Math.abs(sidePlayer)<.7) target*=smooth(.22,1.3,alongPlayer)
      }
    }
    if(lightCycle.storm.value>.41 && !p.stress && !p.hold && !p.gaze && p.gesture==='none' &&
        p.cool<=0 && p.patience>.29 && p.cruise<2) {
      this.perform(p,'shelter',2.4+p.attention*4.3,false)
    }
    if(this.time>p.nextIdle && !p.stress && !p.hold && !p.gaze && crossingGap>3 && p.cruise<2) {
      p.nextIdle=this.time+11+random(p.id+this.time*33)*38
      if(p.patience>.70) this.perform(p,'phone',2.8+p.attention*3.1)
    }
    if(p.hold>0) target=0
    p.speed=mix(p.speed,target,1-Math.exp(-dt*(target<p.speed?10:5)))
    const distance=p.speed*dt
    p.stride=(p.stride+distance/strideLength(p))%1
    this.graph.advance(p,distance,true,p.id+Math.floor(this.time))
    const edge=walkingRoom(p.route)
    if(p.route!==route){
      p.lane=clamp(p.lane,-edge*.42,edge*.42)
      this.partWays(p)
    }
    // Hold a completed portrait mark until taking a step. Sidewalk
    // avoidance otherwise drags both planted feet away at the same time.
    // Still make room if the hero walks directly into the photographer.
    const planted=p.clicked && p.hold>0 && p.speed<.025 && p.dist>.58**2
    if(!planted)p.room=mix(p.room,clamp(p.lane+avoid*p.direction,-edge,edge),decay)
    const lateral=p.room+.065*Math.sin(this.time*.83+p.id%341)
    const point=along(p.route,p.s,p.side+lateral,this.point)
    if(!p.manual && !planted && (distance>.0001 || Math.abs(avoid)>.12)) {
      const gap=Math.hypot(point.x-p.x,point.z-p.z)
      const sidestep=p.clicked && p.dist>.58**2
        ?Math.min(distance*.62,dt*.71):.042+dt*Math.abs(avoid)*1.03
      const jump=Math.min(1,(distance+sidestep)/Math.max(.0001,gap))
      const x=mix(p.x,point.x,jump), z=mix(p.z,point.z,jump)
      if(p.dist>48*48 || !this.graph.solid(x,z)) {
        p.x=x; p.z=z
        if(p.clicked && !p.hold && p.gesture==='none' && gap<distance+.015)p.clicked=false
      } else {
        p.direction=p.direction===1?-1:1
        p.side=-p.side
        p.speed=.33
      }
    }
    p.y=mix(p.y,walkerHeight(p.route,p.s,p.x,p.z,point.node),1-Math.exp(-dt*19))
    let desiredYaw=Math.atan2(-point.dx*p.direction,-point.dz*p.direction)
    let head=0, pitch=p.gesture==='phone'?-.47:p.gesture==='shelter'?-.24*p.intensity:0
    if (p.gaze>0 || p.manual || p.friend || p.witness) {
      const target=p.friend??p.witness??this.player
      const heading=faceToward(p.x,p.z,target.x,target.z)
      const turn=heading-p.yaw
      if(p.hold>0 || p.manual) desiredYaw=heading
      head=clamp(Math.atan2(Math.sin(turn),Math.cos(turn)),-1.02,1.02)
      if(p.friend&&!p.hold)head*=.55+.28*Math.sin(p.gestureTime*2+p.id%41)
      const gap=Math.hypot(target.x-p.x,target.z-p.z)
      const targetHeight=target.y+(p.friend?1.69*p.friend.height:p.witness?1.15:1.65)
      pitch=clamp(Math.atan2(targetHeight-p.y-1.69*p.height,Math.max(.6,gap)),-.51,1.24)
    }
    p.yaw=approachAngle(p.yaw,desiredYaw,1-Math.exp(-dt*(p.manual?8:5.3)))
    if(!p.gaze&&!p.manual&&!p.friend&&!p.witness&&!p.stress&&p.gesture==='none') {
      // Glance across an intersection or briefly into a storefront. Independent
      // timing keeps a crowd walking in company from moving in unison.
      const phase=(this.time+p.id%31)%(4.2+p.patience*4.1)
      const glance=smooth(.0,.36,phase)*(1.-smooth(1.24,1.66,phase))
      head=glance*(p.id&1?1:-1)*(crossingGap<3?.68:.22)
    }
    p.look=mix(p.look,head,1-Math.exp(-dt*7.3))
    p.pitch=mix(p.pitch,pitch,decay)
  }

  update(dt:number,position:THREE.Vector3,camera:THREE.PerspectiveCamera,shadows:ContactShadows) {
    this.time+=dt
    this.player.copy(position)
    if(this.previous.distanceToSquared(position)>this.radius*this.radius) {
      this.populated=false
      this.refresh=0
    }
    if(dt>.00001) this.velocity.subVectors(position,this.previous).multiplyScalar(1/dt)
    if(this.falling&&Math.abs(this.velocity.y)<2.2)this.recentLanding=this.time
    this.falling=this.velocity.y< -7.5&&this.velocity.lengthSq()<95**2
    this.previous.copy(position)
    this.camera.setFromMatrixPosition(camera.matrixWorld)
    let remaining=0
    this.lanes.clear()
    for(const p of this.people) {
      p.dist=distanceSq(position.x,position.z,p.x,p.z)
      if(p.dist>(this.radius+25)**2 || !this.graph.has(p.route) || (p.bench&&!p.furniture?.includes(p.bench))) {
        this.partWays(p)
        this.present.delete(p.id)
        continue
      }
      const k=crowdKey(Math.floor(p.x/3),Math.floor(p.z/3))
      p.next=this.lanes.get(k)
      this.lanes.set(k,p)
      this.people[remaining++]=p
    }
    this.people.length=remaining
    if((this.refresh-=dt)<=0 || !remaining) {
      this.replenish()
      this.refresh=.43
    }
    this.visible.length=0
    const previous=this.active
    this.active=undefined
    let best=Infinity
    this.projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
    this.frustum.setFromProjectionMatrix(this.projection)
    for(const p of this.people) {
      this.walk(p,dt)
      const score=this.rank(p,6.3)-(p===previous?.29:0)
      if(score<best){best=score;this.active=p}
      this.sphere.center.set(p.x,p.y+.9,p.z)
      if(!this.frustum.intersectsSphere(this.sphere)) continue
      p.cameraDist=camera.position.distanceTo(this.sphere.center)
      if(p.cameraDist<(this.quality==='low'?117:235)) this.visible.push(p)
    }
    this.visible.sort((a,b)=>a.cameraDist-b.cameraDist)
    this.draw.begin()
    for (const p of this.visible) {
      this.draw.draw(p,p.cameraDist,this.time,shadows)
      if(p.cameraDist<91) shadows.add(p.x,p.y,p.z,p.yaw,.52,.72,.69)
    }
    this.draw.end()
  }
  dispose() {
    this.draw.dispose()
    this.people.length=this.visible.length=0
    this.lanes.clear()
    this.present.clear()
    this.furniture.clear()
  }
}
