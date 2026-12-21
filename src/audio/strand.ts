import { castTime } from '../motion/cast'
import type { MotionAnchor, MotionState } from '../motion/types'
import { contactTone } from './acoustics'
import { Variants, type Play } from './cues'
import { clamp, rand, type Mixer } from './mixer'
import type { SoundFrame } from './types'

interface Span {
  flight:number
  age:number
  length:number
  load:number
  bends:number
  pivot:MotionAnchor['point']
  caught:boolean
  taut:boolean
  lastLoad:number
  braced:boolean
  posture:'upright'|'folding'|'inverted'|'opening'
  descending:boolean
  winding:number
  motor:number
}

/** Sample the same attachments that carry the body. An anchor survives a
 * change of pivot at an edge, while recasting starts a fresh history. */
export class StrandAudio {
  private readonly spans=new WeakMap<MotionAnchor,Span>()
  private readonly variants=new Variants()
  constructor(private readonly mixer:Mixer,private readonly play:Play){}

  update(m:MotionState,air:number,frame?:SoundFrame,mix=true) {
    const pair=m.anchors.length>1
    const transfer=pair&&m.mode==='swing'
    const twin=pair&&!transfer
    const zip=m.mode==='zip'
    const rub=.033+.058*air
    let tension=0,extension=0,speed=0,drive=0,pan=0
    let balance=0,weight=0,takeUp=0,takeUpPan=0
    for(const line of m.anchors) {
      const rest=line.length-(line.stretch??0)
      const bends=line.bends?.length??0
      let prev=this.spans.get(line)
      if(!prev||line.age<prev.age) {
        prev={flight:line.flight??castTime(line.length),age:line.age,length:rest,load:0,
          bends,pivot:line.point,caught:false,taut:false,lastLoad:-1,braced:false,
          posture:'upright',descending:false,winding:0,motor:0}
        this.spans.set(line,prev)
      }
      const since=line.age-prev.flight
      if(since<0){
        prev.age=line.age
        continue
      }
      const dt=line.age-prev.age
      const first=!prev.caught
      const stale=first&&since>=.22
      const load=clamp(line.tension)
      const stretch=clamp((line.stretch??0)/1.25)
      const hand=.23*this.mixer.handPan*line.side+.19*this.mixer.panAt(line.point)
      const sign=line.side<0?'L':'R'
      if(first&&since<.22) {
        // Wait for actual contact so a short tap cannot leave a phantom
        // latch. A delayed frame has already consumed some propagation time.
        const end=line.bends?.at(-1)??line.point
        const fixture=zip&&(m.pointTarget?.kind==='fixture'||m.pointTarget?.kind==='rail')
        const tone=contactTone(frame?.world,end,line.buildingId,fixture)
        this.play('latch',{at:end,elapsed:since,key:'latch'+sign,repeat:.126,
          range:57,gain:twin?.554:.87,hz:tone.cutoff,rate:tone.rate*rand(.94,1.053)+(twin?.079*line.side:0)})
        if(m.mode!=='charge')this.play('grip',{key:'grip'+sign,repeat:.119,pan:hand,
          delay:Math.max(0,.029-since),gain:(.178+.12*load)*(twin?.76:1),rate:rand(.91,1.16)})
      }
      if(bends>prev.bends) {
        this.play('grip',{key:'edge',at:line.point,range:27,hz:7900,rate:1.29+.28*air,
          gain:.23+.25*load,repeat:.17})
      }else if(bends<prev.bends&&load>.13){
        this.play('pluck',{key:'clearEdge',at:prev.pivot,range:31,rate:1.07+.31*load,
          gain:.122+.19*load,repeat:.19})
      }
      const primary=line===m.anchors[0]&&m.mode!=='charge'
      // A pivot change moves metres into or out of a fixed tail. Stretch
      // changes the total length too. Only the free fibres turn the spool.
      const samePivot=bends===prev.bends&&line.point===prev.pivot
      const windingSpeed=!first&&samePivot&&dt>0?(prev.length-rest)/dt:0
      if(transfer){
        // Keep the old grip audible throughout the reach. Only move the
        // shared friction sound across as the opposite wrist takes weight.
        const level=rub*load+.078*stretch
        balance+=hand*level
        weight+=level
        if(!primary){
          // Closing on the new hook takes up metres of slack without a
          // heavy tug. The pawl seats after the glove has closed.
          takeUp=Math.sqrt(clamp((windingSpeed-.45)/37))
          takeUpPan=hand
          if(takeUp>.16&&since>=.086&&prev.age<prev.flight+.086)
            this.play('clutch',{key:'takeUp'+sign,pan:hand,repeat:.24,
              rate:.88+.39*takeUp,gain:.108+.086*takeUp})
        }
      }
      if(primary||transfer){
        // A point pull loads both hands together. A switch can tension
        // either strand independently, even before the first one lets go.
        const surge=dt>0?clamp((load-prev.load)/(dt*6)):0
        if(load<.145)prev.taut=false
        const retension=prev.load<.69&&load>=.69&&surge>.33&&line.age-prev.lastLoad>.39
        if((!prev.taut&&load>.275)||retension){
          prev.taut=true
          prev.lastLoad=line.age
          if(!stale)this.play(this.variants.pick('load'),{key:twin?'load':'load'+sign,repeat:.39,
            gain:.162+.123*air+.138*load+.101*surge+.078*stretch,pan:twin?0:hand*(transfer?.92:.54),
            rate:rand(.91,1.065)+.14*air-.12*stretch})
        }
      }
      if(primary){
        speed=windingSpeed
        drive=zip?0:m.reelSpeed??speed
        pan=twin?0:hand
        if(zip&&prev.load>.55&&load<=.55)this.play('pluck',{gain:.18,rate:1.23,repeat:.18})
        // Hysteresis keeps a feathered input or a nearly blocked feed
        // from clicking on every physics step.
        const windingIn=drive>(prev.motor>0?1:3.4)
        const payingOut=drive<(prev.motor<0?-1:-2.7)&&speed<-.45
        const motor=windingIn?1:payingOut?-1:0
        if(motor!==prev.motor&&samePivot){
          if(!stale)this.play('clutch',{pan,rate:rand(.94,1.09)+motor*.16,repeat:.19,
            gain:(motor===0?.111:.183)+.067*load})
          prev.motor=motor
        }
        // On a single line the second hand follows as the body swings
        // underneath. A deliberate pull brings that grip forward.
        prev.winding=drive>4?prev.winding+dt:0
        const ahead=(line.point.x-m.pos.x)*m.forward.x+(line.point.z-m.pos.z)*m.forward.z
        const join=frame?.pose?.handover
        const closed=join===undefined?line.age>.405&&load>.14&&
          (prev.winding>.17||line.age>.94||ahead<.045*line.length):join>.843
        if(!pair&&!prev.braced&&closed){
          prev.braced=true
          if(!stale)this.play('grip',{key:'brace',repeat:.27,gain:.137+.172*load,
            pan:-hand*.58,rate:rand(.72,.89)})
        }
        if(!pair){
          const curl=frame?.pose?.curl??0
          // The winch can run without lifting the hips. Wait for the
          // actual fold, then let the boots swing out of the inversion.
          if(curl<.035)prev.posture='upright'
          else if(prev.posture==='upright'&&curl>.16){
            prev.posture=curl>.76?'inverted':'folding'
            if(!stale)this.play('fold',{key:'reelTuck',pan:-hand*.62,gain:.205+.136*load,
              rate:rand(.84,.98),sweep:{pan:hand*.43,seconds:.217}})
          }else if(prev.posture==='folding'&&curl>.76)prev.posture='inverted'
          else if(prev.posture==='inverted'&&curl<.69){
            prev.posture='opening'
            this.play('flip',{key:'reelOpen',pan:hand*.78,gain:.192+.155*air,
              rate:rand(.84,1),sweep:{pan:-hand,seconds:.353}})
          }
          // A leg drive at the bottom of a loaded arc. Require a real
          // descent before each pass to avoid flickering at low speed.
          if(m.vel.y< -6)prev.descending=true
          if(prev.descending&&m.vel.y> -1.9){
            prev.descending=false
            if(prev.posture==='upright'&&load>.24&&air>.35&&line.age>.36)
              this.play('sleeve',{key:'arcDrive',repeat:.63,pan:-hand*.6,rate:rand(.78,.96),
                gain:.081+.147*load*air,sweep:{pan:hand*.68,seconds:.168}})
          }
        }
      }
      tension=Math.max(tension,load)
      extension=Math.max(extension,stretch)
      prev.age=line.age
      prev.length=rest
      prev.load=load
      prev.bends=bends
      prev.pivot=line.point
      prev.caught=true
    }

    if(!mix)return
    // A commanded pull under resistance sounds lower and darker than free
    // rotation. Letting line out is passive and stops at the clearance limit.
    const movement=clamp((Math.abs(speed)-.45)/(zip?57:16))
    const feed=speed<-.45
    const powered=clamp((drive-.48)/10.5)
    // The clutch can slip outwards against a winding motor on a fast
    // catch. That feeds the rubbing sound, but cannot spin the motor up.
    const rotation=feed&&powered>0?0:movement
    const winding=zip?movement*tension:powered*(.37+.63*rotation)
    const unwind=feed&&!zip?movement*clamp(-drive/6):0
    const spool=winding*(.169+.072*tension)+.156*unwind
    const fast=powered*clamp((speed-16.45)/11.55)
    // Keep one motor loop at the louder wrist during the brief overlap.
    if(.14*takeUp>spool)this.mixer.loop('spool','effects',.14*takeUp,.78+.86*takeUp,
      2450+4800*takeUp,takeUpPan,.02)
    else this.mixer.loop('spool','effects',spool,.57+.67*rotation+.29*powered-.19*unwind+.17*fast,
      1830+4200*rotation+1420*powered+840*fast,pan,.02)
    const friction=rub*tension+.078*extension+movement*(feed?.098:.067)
    this.mixer.loop('fray','effects',friction,.63+.58*movement+.38*tension+.17*extension,
      2620+4380*tension+1320*movement,weight?balance/weight:pan,.043)
  }
}
