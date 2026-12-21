import {Vector3} from 'three'

const G=9.81

/** Integral of smoothstep, followed by coasting at the exit velocity. */
function distance(t:number) {
  return t<1 ? t*t*t*(1-.5*t) : t-.5
}

/** R release. Keep the incoming motion while the legs extend or the
 * loaded strands recoil. Only add the new portion of the impulse so
 * steering and contact forces applied during the push stay in effect. */
export class LaunchPulse {
  private readonly impulse=new Vector3()
  private duration=0
  private elapsed=0
  private fraction=1
  get active(){return this.fraction<1}

  begin(v:Vector3,exit:Vector3,planted:boolean,wall:boolean,taut:number,clearance:number) {
    // The crouch needs a longer stroke than a wall kick. A fully loaded
    // pair is already pulling when the hands let go.
    this.duration=wall ? .056 : (planted ? .092 : .068)-.008*taut
    this.elapsed=this.fraction=0
    // The entry velocity contributes exactly half a stroke of travel.
    // Arrest only as much descent as needed to keep the boots off the
    // surface. A planted toe gets a small lift even on very short steps.
    const room=(planted?0:Math.max(0,clearance))-.032
    v.y=Math.max(v.y,-2*room/this.duration)
    // A fast dive can eat two metres of height during the turn. Spread
    // that loss over the estimated flight time by pitching the shot up
    // slightly, preserving the chosen heading and the available speed.
    this.impulse.copy(exit)
    if(v.y<0&&!wall){
      const flight=(exit.y+Math.sqrt(exit.y**2+2*G*clearance))/G
      this.impulse.y-=v.y*.5*this.duration/flight
      this.impulse.setLength(exit.length())
    }
    this.impulse.sub(v)
  }

  /** Average drive over this substep. The area, including the substep
   * straddling full extension, is independent of the display rate. */
  step(v:Vector3,dt:number) {
    if(!this.active||dt<=0)return this.fraction
    const start=this.elapsed/this.duration
    this.elapsed+=dt
    const end=this.elapsed/this.duration
    if(end===start)return this.fraction
    const next=start>=1 ? 1 : (distance(end)-distance(start))/(end-start)
    v.addScaledVector(this.impulse,next-this.fraction)
    return this.fraction=next
  }
}
