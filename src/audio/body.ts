import { Vector3 } from 'three'
import { turnFraction } from '../hero/tumble'
import type { MotionMode } from '../motion/types'
import { contactTone } from './acoustics'
import { Variants, type Play } from './cues'
import { clamp, handAxis, rand } from './mixer'
import type { SoundFrame } from './types'

/** Short movements follow the simulation, including moves that never earn
 * completion credit. No timer keeps playing a combo after a collision. */
export class BodyAudio {
  private readonly variants=new Variants()
  private readonly right=new Vector3()
  private readonly velocity=new Vector3()
  private mode?:MotionMode
  private arrival?:number
  private phase=0
  private chain=0
  private braced=false
  private draw=0
  constructor(private readonly play:Play){}

  update(frame:SoundFrame,air:number,prime:boolean){
    const {motion:m}=frame
    const t=m.phase
    const fresh=this.mode!==m.mode||this.chain!==(m.trickChain??0)||this.phase>t+.45
    const prev=fresh?0:this.phase
    const skip=prime||this.arrival!==m.arrivalId||frame.combat?.hero.action
    const braced=!!m.braced&&(m.braceGap??1)<.46
    const closing=braced&&!this.braced?-this.velocity.dot(m.wallNormal):0
    const dive=m.mode==='dive'&&this.mode!==m.mode&&m.age<.12
    this.braced=braced
    this.arrival=m.arrivalId
    this.velocity.copy(m.vel)
    this.mode=m.mode
    this.chain=m.trickChain??0
    this.phase=t
    const draw=m.mode==='swing'?m.webDraw??0:0
    const tightening=draw>=.28&&this.draw<.28
    this.draw=draw
    if(skip)return

    if(tightening&&m.anchors[0]){
      // The short cloth compression happens before the loaded strand
      // lets go, even if the launch itself is interrupted by a wall.
      const right=this.right.set(1,0,0).applyQuaternion(frame.camera.quaternion)
      const pan=m.anchors[0].side*handAxis(m.forward,right)
      this.play('fold',{key:'webDraw',gain:.107+.13*m.anchors[0].tension,
        rate:1.045+.19*air,pan:pan*.26,sweep:{pan:pan*.052,seconds:.082},repeat:.16})
    }

    if(closing>3){
      // A passive catch has no wallrun event. Wait until the palms and
      // loaded knee actually reach the plane, past the anticipated pose.
      const at=m.pos.clone().addScaledVector(m.wallNormal,-m.braceGap!)
      at.y+=1.43
      const tone=contactTone(frame.world,at)
      this.play(this.variants.pick('wall',6),{at,key:'palmStop',range:4,repeat:.3,
        gain:.136+.35*clamp(closing/24),hz:tone.cutoff,rate:rand(.86,1.02)*tone.rate})
    }
    if(dive)this.play('sleeve',{key:'dive',gain:.137+.139*air,rate:rand(.8,1.06),repeat:.62})
    const banking=m.mode==='evade'&&m.airRollPitch!==undefined
    const rollout=m.grounded&&m.rollout
    if(!banking&&m.mode!=='trick'&&!rollout)return
    const right=this.right.set(1,0,0).applyQuaternion(frame.camera.quaternion)
    const hand=handAxis(m.forward,right)
    if(banking){
      // The far elbow opens first as the shoulders come upright. Sample
      // this crossing live so a collision can end the roll before it opens.
      if(prev<.634&&t>=.634&&t<.85){
        const side=(m.evadeSide??1)*hand
        this.play('sleeve',{key:'bankOut',pan:.18*side,gain:.128+.109*air,
          rate:rand(.96,1.06)+.12*air,sweep:{pan:-.34*side,seconds:.158},repeat:.32})
      }
      return
    }
    if(rollout){
      const pan=rollout.side*hand*.27
      if(prev<.2&&t>=.2&&t<.46)this.play('fold',{key:'shoulder',repeat:.27,pan,
        gain:.153+.185*clamp(rollout.speed/29),rate:rand(.77,.94),sweep:{pan:-pan,seconds:.23}})
      if(prev<.617&&t>=.617&&t<.85)this.play(this.variants.pick('step',6),{
        key:'foot',repeat:.107,gain:.149+.084*clamp(rollout.exit/10),pan:-pan,rate:rand(.87,1.11)})
      return
    }

    const open=m.trickForm==='layout'||m.trickForm==='star'
    const spin=m.trickSpin??0
    const pitch=m.trickAxis==='forward'?1:m.trickAxis==='back'?-1:0
    const pan=clamp(spin*hand*.43+pitch*m.forward.dot(right)*.34,-.5,.5)
    if(prev<.066&&t>=.066&&t<.27&&!m.wallKick){
      const side=(spin||((this.chain%2)?1:-1))*hand
      this.play(open?'sleeve':'fold',{key:'gather',pan:.21*side,gain:.121+.083*air,
        rate:rand(.92,1.14),sweep:{pan:-.08*side,seconds:.18},repeat:.26})
    }
    // The recorded cloth and air crest 95 ms after the sample starts.
    // A quicker tuck needs less time to get from here to the half-turn.
    if(prev<.314&&t>=.314&&t<.57){
      const rate=rand(.955,1.065)*(open?.856:m.trickForm==='roll'?1.136:1)
      this.play('flip',{key:'rotation',pan:-pan,sweep:{pan,seconds:.352/rate},repeat:.32,
        gain:.356+.167*air+(open?.048:0),rate,hz:open?11500:7800})
    }
  }
}

/** Brief changes in exposed area shape the existing stereo air recording.
 * Use the nonuniform spin of the rig, so a tuck shadows the ear while a
 * fully extended layout crosses the air twice during a revolution. */
export function airExposure({motion:m,pose}:SoundFrame){
  if(m.mode==='trick'){
    const extended=m.trickForm==='layout'||m.trickForm==='star'
    const angle=2*Math.PI*turnFraction(m)
    return 1+(extended?.24:.12)*Math.sin(angle)**2-(extended?.08:.31)*Math.sin(angle*.5)**2
  }
  if(m.mode!=='swing')return 1
  const arc=m.anchors[0]?.tension??0
  const atBottom=1-clamp(Math.abs(m.vel.y)/14)
  const curl=pose?.curl??0
  return 1+.18*arc*atBottom-.26*curl
}
