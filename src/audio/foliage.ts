import { random } from '../street/math'
import { clamp, type Mixer } from './mixer'
import type { SoundFrame } from './types'

interface Pass {
  last:number
  gust:boolean
  leaves:boolean
  twig:boolean
}

/** A wake reaches the loose leaves first. A deeper pass through the same
 * crown can still catch a twig. Overlapping trees can trade the strongest
 * response several times, so remember each until the player clears it. */
export class FoliageAudio {
  private readonly passes=new Map<number,Pass>()
  private arrival?:number
  constructor(private readonly mixer:Mixer){}

  update(frame:SoundFrame,time:number,dt:number){
    const {brush,motion}=frame
    if(this.arrival!==motion.arrivalId){
      this.arrival=motion.arrivalId
      this.passes.clear()
      return
    }
    if(this.passes.size)for(const [id,p] of this.passes){
      if(time-p.last>.31)this.passes.delete(id)
    }
    if(!dt||!brush||brush.strength<.045)return
    const speed=motion.vel.length()
    if(speed<2)return
    const {id,x,y,z,depth}=brush
    const strength=clamp(brush.strength)
    const wet=clamp(frame.wet??frame.storm??0)
    let pass=this.passes.get(id)
    if(!pass){
      pass={last:time,gust:false,leaves:false,twig:false}
      this.passes.set(id,pass)
    }
    pass.last=time
    const gust=!pass.gust
    const leaves=!pass.leaves&&depth>0&&strength>.1
    const twig=!pass.twig&&depth>.28&&strength>.48&&wet<.8&&speed>9
    if(!gust&&!leaves&&!twig)return

    // Sample the ear between mixer ticks. Each displaced spray stays at its
    // world position while the listener passes it, including on a steep dive.
    // The pass above already debounces each tree. A mixer-wide cooldown
    // would mute a second crown brushed within the same fraction of a second.
    this.mixer.listen(frame)
    const at={x,y,z},elapsed=clamp(brush.elapsed,0,dt)
    const flow=Math.sqrt(clamp((speed-2)/47))
    if(gust){
      pass.gust=true
      this.mixer.contact('leafGust',{at,elapsed,range:4.7,repeat:0,
        gain:(.022+.052*flow+.032*strength)*(1-.22*wet),
        rate:.69+.24*flow+.17*random(id),hz:4900+2650*flow-2400*wet})
    }
    if(leaves){
      pass.leaves=true
      this.mixer.contact('leaves',{at,elapsed,range:3.8,repeat:0,
        gain:(.038+.092*flow+.055*strength)*(1-.28*wet),
        rate:.75+.23*flow+.21*random(id+1),hz:8600+4200*strength-5400*wet})
    }
    if(twig){
      pass.twig=true
      this.mixer.contact('twig',{at,elapsed,range:3,repeat:0,
        gain:(.035+.055*strength)*(1-wet),delay:.004+.012*random(id+2),
        rate:.84+.37*random(id+3),hz:11600-5100*wet})
    }
  }
}
