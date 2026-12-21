import { cadence } from '../hero/movement'
import { Variants } from './cues'
import type { Play } from './cues'
import { Mixer, clamp, rand } from './mixer'
import { Emitters } from './emitters'
import { Site } from './site'
import { StrandAudio } from './strand'
import { BodyAudio, airExposure } from './body'
import { FoliageAudio } from './foliage'
import type { SoundFrame, UICue } from './types'

const approach=(value:number,target:number,dt:number,time:number)=>
  value+(target-value)*(1-Math.exp(-dt/time))

/** Continuous effects driven by actual movement, cable geometry and the city. */
export class SceneAudio {
  private readonly variants=new Variants()
  private readonly site=new Site()
  private readonly emitters:Emitters
  private stride=0
  private climbing=false
  private nextAmbient=rand(5,17)
  private readonly strands:StrandAudio
  private readonly body:BodyAudio
  private readonly foliage:FoliageAudio
  private nextSpray=0
  private stroke=1
  private combat=0
  private speed=0
  private stingerEnd=0
  private lastMix=-1
  private lastPause=false
  private time=0
  private mixDelta=0

  constructor(private readonly mixer:Mixer,private readonly play:Play) {
    this.emitters=new Emitters(mixer)
    this.strands=new StrandAudio(mixer,play)
    this.body=new BodyAudio(play)
    this.foliage=new FoliageAudio(mixer)
  }

  ui(cue:UICue) {
    const full=cue==='level'||cue==='victory'||cue==='defeat'
    if(full || cue==='travel' || cue==='start') {
      this.stingerEnd=Math.max(this.stingerEnd,this.mixer.ctx.currentTime+(full ? 3.25 : 1.21))
    }
  }

  update(dt:number,frame:SoundFrame) {
    const {motion:m,paused}=frame
    const elapsed=paused ? 0 : clamp(dt,0,0.25)
    this.time+=elapsed
    this.mixDelta+=elapsed
    const wall=m.mode==='wallrun'
    const speed=wall ? m.vel.length() : Math.hypot(m.vel.x,m.vel.z)
    const height=Math.max(0,m.pos.y-frame.ground)
    const airborne=clamp((m.vel.length()-3)/54)
    if(!paused)this.site.update(frame,this.time)

    // Same phase and cadence as the two-foot IK cycle, including the free leg
    // coming back into contact with a vertical wall.
    const climb=wall&&!!m.clinging
    const before=climb&&!this.climbing?.18:this.stride
    const stepPhase=climb?frame.pose?.wallPhase:frame.pose?.stride
    this.stride=stepPhase??(before+elapsed*(climb?speed/.944:cadence(speed)))%1
    this.climbing=climb
    if (elapsed>0&&(wall||m.mode==='run')&&speed>.46&&!m.wallKick&&!frame.combat?.hero.action) {
      const phase=wall?(climb?.008:.018):.013
      const leg=(x:number)=>(x+phase)%1<0.5
      if(leg(before)!==leg(this.stride)) {
        const side=(leg(this.stride)!==wall?1:-1)*this.mixer.handPan
        const ground=!wall&&height<1.2
        const loose=ground?this.site.loose:0
        const wet=ground&&frame.water?1:clamp(frame.wet??frame.storm??0)
        const face=wall?this.mixer.field.surfaces.find(s=>s.strength>0&&s.normal.dot(m.wallNormal)>.72):undefined
        const hz=wall?clamp((face?.cutoff??10000)*.85,3800,12300):7000-4350*loose
        const gain=wall?(climb?.153:.285):(.153+.124*clamp(speed/11))*(1-.48*loose)
        this.play(this.variants.pick(wall?'wall':'step',6),{
          key:'foot',repeat:.107,hz,pan:side*.165,gain,rate:rand(.89,1.05)+.08*clamp(speed/11),
        })
        if(loose>.05)this.mixer.contact('grit',{pan:side*.26,rate:.85+.19*Math.sin(this.time*7),
          gain:loose*(.16+.067*clamp(speed/8)),delay:.022,repeat:.107})
        if(wet>.05&&!wall)this.mixer.contact('spray',{pan:side*.23,rate:1.08+.22*Math.cos(this.time*9),
          gain:wet*(.084+.12*clamp(speed/9))*(1-.35*loose),delay:.014,repeat:.107})
      }
    }

    // Sample short contacts even between mixer ticks. A fast latch and
    // release can both happen before the next loop parameter update.
    const now=this.mixer.ctx.currentTime
    const mix=now-this.lastMix>=1/32||this.lastPause!==!!paused
    if(!paused){
      if(m.braced||!mix&&m.anchors.length)this.mixer.listen(frame)
      this.body.update(frame,airborne,!elapsed)
      this.foliage.update(frame,this.time,elapsed)
      if(!mix&&m.anchors.length)this.strands.update(m,airborne,frame,false)
    }
    if(!mix)return
    this.lastMix=now
    this.lastPause=!!paused
    const step=this.mixDelta
    this.mixDelta=0

    const urban=clamp(frame.urban??(1-Math.hypot(m.pos.x,m.pos.z)/37000))
    const active=!!frame.combat?.active
    this.speed=approach(this.speed,airborne,step,airborne>this.speed ? 0.35 : 1.65)
    this.combat=approach(this.combat,active?1:0,step,active?0.27:2.16)
    if(!paused)this.emitters.update(frame,this.site,urban)
    this.mixer.update(frame,urban,this.combat)
    if(paused)return
    this.traversal(frame,step,airborne)
    this.world(frame,step,urban,height)
    this.score(height,now<this.stingerEnd)
  }

  private traversal(frame:SoundFrame,dt:number,air:number) {
    const {motion:m,combat}=frame
    const mixer=this.mixer
    this.strands.update(m,air,frame)
    mixer.loop('coil','effects',m.charge*0.37,0.61+0.92*m.charge,4100,0,0.041)

    const drop=clamp(-m.vel.y/48)
    const bank=clamp(m.roll,-0.8,0.8)
    const speed=clamp((m.vel.length()-7)/81)
    const exposure=airExposure(frame)
    let pan=bank*.46,pressure=0
    if(m.mode==='evade'&&m.airRollPitch!==undefined){
      // The derivative of the smooth bank peaks halfway through the turn.
      // Carry the existing wind across the listener, then resume its bank.
      const t=m.phase,turn=4*t*(1-t)
      const side=(m.evadeSide??1)*mixer.handPan
      pan+=turn*(.89*side*(2*t-1)-pan)
      pressure=turn*turn
    }
    const volume=(.071*air+.338*speed+.051*drop)*exposure+pressure*(.062+.103*air)
    mixer.loop('rush','effects',volume,.69+speed*.75+drop*.12+.16*pressure,
      (2600+speed*5400+drop*1550)*exposure+1800*pressure,pan,pressure?.036:m.mode==='trick'?.054:.115)

    // A separate wind layer lives on the nearest side of the street. It
    // gets brighter and louder in a close pass, with no synthetic trigger.
    const field=mixer.field
    const pass=field.proximity**1.35*air**1.28
    mixer.loop('rush','effects',.32*pass,1.31+.65*air,3450+8200*pass,field.pan,.054,'facadeWind')
    const waterSpeed=m.mode==='skim'?Math.hypot(m.vel.x,m.vel.z):0
    if(waterSpeed<.32)this.nextSpray=0
    else if((this.nextSpray-=dt)<=0){
      // Alternate arm entries in a crawl, then a continuous wake as the
      // character planes. The river bed alone plays when treading water.
      const swim=clamp((waterSpeed-.32)/2.05),plane=clamp((waterSpeed-2.57)/9.33)
      this.stroke=-this.stroke
      this.nextSpray=rand(.92,1.05)*((1-plane)*.5/(.65+.265*swim)+.129*plane)
      mixer.contact('spray',{key:'wake',repeat:.095,gain:.103*swim+.065*plane+.127*air,
        rate:rand(.86,1.12)+.17*plane+.32*speed,
        pan:mixer.handPan*(bank*.39+this.stroke*(.28-.18*plane))})
    }
    const warning=combat?.warning
    const imminent=warning ? 1-clamp(warning.seconds/1.5) : 0
    const direction=warning?.enemy?mixer.panAt(warning.enemy.position):0
    mixer.loop('threat','effects',imminent**2*0.42,0.83+imminent*0.78,5400,direction*.58,0.053)
  }

  private world(frame:SoundFrame,dt:number,urban:number,height:number) {
    const mixer=this.mixer
    const {water,motion:m}=frame
    const storm=clamp(frame.storm??0)
    const night=clamp(frame.night??0)
    const street=1/(1+height/24)
    const site=this.site
    const town=Math.max(site.road*.91,urban*(1-.57*site.green))*(water?.45:1)
    const parks=Math.max(site.green,1-town)*(1-night*.91)*(1-storm*.87)*(water?.21:1)
    const shore=water?1:site.water
    const shelter=mixer.field.ceiling.strength
    const clear=1-this.speed*0.26
    const gust=Math.sin(this.time*0.49)*0.5+Math.sin(this.time*0.218)*0.5
    const filter=800+street*8100
    const traffic=town*(.173+street*.246)*(1-night*.29)*clear*(this.emitters.pair.first?.81:1)
    mixer.loop('traffic','ambience',traffic,.98+.024*gust,filter,
      site.road?.33*site.road*mixer.panAt(site.roadAt):0,.66)
    mixer.loop('market','ambience',town*urban*street**1.6*(.244-night*.131)*(1-storm*.64),1,filter,0,.42)
    mixer.loop('songbirds','ambience',.26*parks*street,1,13900,site.tree?.27*mixer.panAt(site.treeAt):0,.62)
    mixer.loop('breeze','ambience',(0.088+0.057*storm+0.118*(1-street)+0.028*gust)*clear,
      0.93+0.091*gust+0.17*storm,6300,0.25*gust,0.72)
    mixer.loop('rain','ambience',.341*storm*(1-.67*shelter),.94+.06*storm,10700-9200*shelter,0,.47)
    mixer.loop('river','ambience',shore*(.103+.31*street),1,filter,
      !water&&shore?.57*mixer.panAt(site.waterAt):0,.46)

    this.nextAmbient-=dt
    if(this.nextAmbient>0)return
    this.nextAmbient=rand(10,23)
    if(Math.random()>town || this.combat>0.42 || height>190 || frame.tile&&!site.remote)return
    const dir=rand(0,Math.PI*2)
    const metres=rand(58,113)
    const at=site.remote?site.remoteAt:{x:m.pos.x+Math.sin(dir)*metres,y:frame.ground+1.5,z:m.pos.z+Math.cos(dir)*metres}
    const velocity=site.remote?site.heading:{x:Math.cos(dir),z:-Math.sin(dir)}
    this.play(Math.random()<0.37 ? 'farSiren' : Math.random()<0.5 ? 'hornA' : 'hornB',{
      group:'ambience',gain:rand(0.39,0.64),at,range:36,hz:6300,rate:rand(0.88,1.09),key:'distant',repeat:5,
      velocity:{x:velocity.x*13,y:0,z:velocity.z*13},
    })
  }

  private score(height:number,stinger:boolean) {
    const mixer=this.mixer
    const c=this.combat
    const speed=this.speed
    const flight=clamp((height-8)/90)
    // Give quiet sightseeing stretches room to breathe. The four loops share
    // one downbeat, so even rapid transitions preserve the current harmony.
    const breathe=0.5+0.5*Math.cos(this.time*Math.PI/57)
    const focus=stinger ? 0.17 : 1
    const sky=0.142+0.15*breathe+0.275*speed+0.127*flight
    const rise=(0.013+0.413*speed+0.118*flight+0.084*breathe)*(1-c*0.78)
    const action=c*0.58
    const drums=(0.31*speed**1.55)*(1-c)+0.61*c
    mixer.loop('horizon','music',focus*sky*(1-0.18*c),1,16400,0,stinger ? 0.11 : 1.4)
    mixer.loop('rise','music',focus*rise,1,16700,0,stinger ? 0.12 : 0.82)
    mixer.loop('pressure','music',focus*action,1,15600,0,0.24)
    mixer.loop('percussion','music',focus*drums,1,14800,0,0.32)
  }
}
