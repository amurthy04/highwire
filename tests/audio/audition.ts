import {PerspectiveCamera,Vector3} from 'three'
import {Mixer} from '../../src/audio/mixer'
import {Cues} from '../../src/audio/cues'
import {SceneAudio} from '../../src/audio/scene'
import {DEFAULT_SOUND} from '../../src/audio/types'
import type {CombatState,Enemy} from '../../src/combat/types'
import type {RoadSource,SoundFrame} from '../../src/audio/types'
import {actionBank} from '../../src/audio/actionBank'
import {worldBank} from '../../src/audio/worldBank'
import {musicBank} from '../../src/audio/musicBank'
import {Motion} from '../../src/motion'
import {avenue,city,north} from '../motion/fixtures'
import type {GeoTile} from '../../src/geo/types'

const ms=(n:number)=>Math.round(n*1000)/1000
const db=(x:number)=>Math.round(10*Math.log10(Math.max(x,1e-14))*100)/100
const p=(x:number,y:number,z:number)=>new Vector3(x,y,z)
const dt=1/60
const impulsePoints=[p(-10,0,0),p(10,0,0),p(0,0,-10),p(0,0,10),p(0,10,-.5),p(0,0,-44),p(0,0,-4)]

/** Deterministic listening fixture. Positions are in the same game metres as
 * the live street simulation. This uses the production banks and mixer. */
export async function audition(opts:{rate:number;headphones:boolean;probe:boolean;banks:Record<string,string>}){
 let seed=0x31571
 Math.random=()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296
 const {rate,probe,headphones}=opts
 const duration=probe?impulsePoints.length*.65+.2:24
 const offline=new OfflineAudioContext(2,Math.ceil(rate*duration),rate)
 const panners:PannerNode[]=[]
 if(offline.createPanner){
    const make=offline.createPanner.bind(offline)
    offline.createPanner=()=>{const p=make();panners.push(p);return p}
 }
 const mix=new Mixer(offline as unknown as AudioContext,{...DEFAULT_SOUND,master:probe?.5:.82,music:probe?0:.26,headphones})
 if(probe){
   const pulse=offline.createBuffer(1,Math.floor(rate*.075),rate)
   const x=pulse.getChannelData(0)
   x[0]=.8
   for(let i=1;i<x.length;i++)x[i]=Math.exp(-i/(rate*.014))*(Math.random()-.5)*.5
   mix.add({pulse:[0,Math.floor(.07*44100)]},pulse)
 }else for(const [key,map] of Object.entries({action:actionBank,world:worldBank,music:musicBank})){
   const raw=Uint8Array.from(atob(opts.banks[key]),v=>v.charCodeAt(0))
   mix.add(map,await offline.decodeAudioData(raw.buffer))
 }
 const events:string[]=[]
 const play=(k:string,o:any={})=>{if(!mix.shot(k,o))throw Error('Missing '+k);events.push(k)}
 const scene=new SceneAudio(mix,play),cues=new Cues(play)
 const camera=new PerspectiveCamera()
 const blocks=avenue(24,56)
 const open=city()
 const motion=new Motion(blocks)
 motion.teleport(new Vector3(),north)
 const frame:SoundFrame={motion,camera,ground:0,water:false,urban:1}
 const bus={id:15,kind:4,parked:false,x:-4,y:0,z:0,speed:10,yaw:Math.PI}
 const sedan={id:19,kind:1,parked:false,x:3,y:0,z:0,speed:16,yaw:0}
 const fleet:RoadSource[]=[bus,sedan]
 const sampleTile=(woods:boolean):GeoTile=>({
   tx:-1,tz:-1,size:512,lod:'detail',buildings:[],trees:[],roads:woods?[]:[{
     id:10,kind:'primary',points:[-1,-150,-1,0],width:15,lanes:3,oneWay:false,bridge:false,tunnel:false,
   }],
   areas:woods?[{kind:'woods',points:[-150,-140,0,-140,0,0,-150,0]}]:[],
 })
 const avenueTile=sampleTile(false),woods=sampleTile(true)
 const marker={point:p(-12,49,-109),side:-1 as const,tension:.7,age:0,length:57,buildingId:2}
 const foe={kind:'sentry',position:p(0,5,-60),threat:'bolt',id:'first',hp:64,engaged:true,distance:0,charge:0} as Enemy
 const encounter={active:true,hero:{action:null},enemies:[foe],target:foe,warning:null} as unknown as CombatState
 const pulseTime:number[]=[]
 let next=0
 const start=performance.now()
 function step(i:number) {
   const t=i*dt
   const at=(s:number)=>i===Math.round(s/dt)
   if(probe) {
     mix.update(frame,0,0)
     if(next<impulsePoints.length&&at(.135+.65*next)){
       pulseTime.push(offline.currentTime)
       play('pulse',{group:'ambience',range:16,at:impulsePoints[next++].clone().add(p(0,1.34,0))})
     }
     return
   }
   motion.pos.set(-8.2,0,-34)
   motion.vel.set(0,0,0)
   motion.mode='idle'
   frame.world=blocks
   frame.tile=avenueTile
   if(t<6){
     frame.cars=fleet
     bus.z=-34+10*(t-2.1)
     sedan.z=-34-16*(t-4.32)
     if(at(1.16))cues.street({kind:'pass',voice:.62,energy:.78,x:bus.x,y:.85,z:bus.z,vz:10})
     if(at(3.78))cues.street({kind:'honk',voice:.45,energy:.89,x:sedan.x,y:.78,z:sedan.z,vz:-16})
     if(at(5.1))cues.street({kind:'shutter',voice:.4,energy:.77,x:-10,y:1.65,z:-37})
   }else if(t<12){
     frame.cars=[]
     const u=t-6
     motion.vel.set(1,0,-20)
     motion.pos.set(-8+u,0,-34-u*20)
     motion.mode='run'
     if(u>.56){
       motion.vel.y=35*Math.cos((u-.56)*.59)
       motion.pos.y=59*Math.sin((u-.56)*.59)
       motion.mode='fall'
     }
     if(at(6.52))cues.motion({type:'jump',strength:.64},motion)
     if(at(6.92))cues.motion({type:'attach',strength:.79},motion)
     const armed=u>=.92&&u<3.22
     if(armed) {
       marker.age=u-.92
       marker.length=marker.point.distanceTo(motion.pos)
       motion.mode='swing'
     }
     ;(motion.anchors as typeof marker[]).length=0
     if(armed)(motion.anchors as typeof marker[]).push(marker)
     if(at(9.22))cues.motion({type:'release',strength:.78},motion)
     if(at(9.98))cues.motion({type:'attach',strength:.88},motion)
     if(at(11.45))cues.motion({type:'glide',strength:.62},motion)
     if(t>=11.45)motion.mode='glide'
   }else if(t<18.2) {
     frame.world=open
     frame.tile=woods
     frame.urban=0
     motion.pos.set(-8.2-.82*(t-12),0,-35)
     motion.vel.set(-.82,0,0)
     motion.mode='run'
     frame.night=Math.min(1,Math.max(0,t-13.9))
     frame.storm=.87*Math.min(1,Math.max(0,t-15.7))
     frame.wet=frame.storm
     if(at(16.78))cues.thunder(-.4,.73)
   }else if(t<22.9) {
     frame.water=true
     frame.world=open
     frame.tile=undefined
     frame.combat=encounter
     const s=(t-18.2)*1.41
     foe.position.set(-8.2+8*Math.cos(s),3+Math.sin(2*s),-34-8*Math.sin(s))
     foe.distance=foe.position.distanceTo(motion.pos)
     if(at(18.4))cues.combat({type:'engage',enemy:foe})
     if(at(19.31))cues.combat({type:'charge',enemy:foe})
     encounter.warning=t>19.4&&t<20.72?{enemy:foe,threat:'bolt',seconds:20.72-t}:null
     if(at(20.21))cues.combat({type:'fire',enemy:foe})
     if(at(20.63))cues.combat({type:'perfect'})
     if(at(20.91))cues.combat({type:'snare'})
     if(at(21.68))cues.combat({type:'hit',enemy:foe,heavy:true,amount:38,combo:2})
     if(at(22.59))cues.combat({type:'defeat',enemy:foe,xp:50})
   }else {
     frame.combat=null
     frame.paused=true
     if(at(23.2))mix.settings({...DEFAULT_SOUND,headphones,muted:true})
   }
   scene.update(dt,frame)
 }
 let pending:Promise<AudioBuffer>|undefined
 for(let i=0;i<Math.ceil(duration/dt);i++){
   step(i)
   if((i+1)*dt>=duration-.003)break
   const tick=offline.suspend((i+1)*dt)
   if(!pending)pending=offline.startRendering()
   else await offline.resume()
   await tick
 }
 await offline.resume()
 const audio=await pending!
 const elapsed=ms((performance.now()-start)/1000)
 const left=audio.getChannelData(0),right=audio.getChannelData(1)
 function segment(start:number,end:number) {
   const lo=Math.floor(start*rate),hi=Math.min(Math.floor(end*rate),left.length)
   let l=0,r=0,lr=0,firstL=-1,firstR=-1
   for(let i=lo;i<hi;i++){
     l+=left[i]**2;r+=right[i]**2;lr+=left[i]*right[i]
     if(firstL<0&&Math.abs(left[i])>.001)firstL=i
     if(firstR<0&&Math.abs(right[i])>.001)firstR=i
   }
   return {from:ms(start),dbL:db(l/(hi-lo)),dbR:db(r/(hi-lo)),correlation:ms(lr/Math.sqrt(Math.max(l*r,1e-17))),
      ...(probe?{firstL:ms((firstL-lo)*1000/rate),firstR:ms((firstR-lo)*1000/rate),onsetLagUs:Math.round((firstR-firstL)*1e6/rate)}:{})}
 }
 const stats=probe?pulseTime.map(t=>segment(t,t+.5)):[[0,1.99],[2,5.9],[6,12],[12,15.8],[16,18.2],[18.2,22.9],[23.72,24]].map(([t,k])=>segment(t,k))
 const output=new Int16Array(audio.length*2)
 let peak=0,nonfinite=0
 for(let i=0;i<audio.length;i++){
    for(let ch=0;ch<2;ch++){
      const x=(ch?right:left)[i]
      if(!Number.isFinite(x))nonfinite++
      peak=Math.max(peak,Math.abs(x))
      output[2*i+ch]=Math.round(Math.max(-1,Math.min(x,1))*32767)
    }
 }
 const bytes=new Uint8Array(output.buffer)
 let raw=''
 for(let i=0;i<bytes.length;i+=16384)raw+=String.fromCharCode(...bytes.subarray(i,i+16384))
 mix.dispose()
 return {elapsed,rate,headphones,frames:audio.length,peak:ms(peak),
   hrtfNodes:panners.filter(p=>p.panningModel==='HRTF').length,nonfinite,events,stats,pcm:btoa(raw)}
}
