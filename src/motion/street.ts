import {Vector3} from 'three'
import {sweep} from './geometry'
import {mainBridge} from '../bridges'
import type {MotionWorld,StreetObstacle,StreetVault} from './types'

const clamp=(x:number,a:number,b:number)=>Math.min(b,Math.max(a,x))
const up=new Vector3(0,1,0)
const post=(o:StreetObstacle)=>o.kind==='tree'||o.kind==='post'

/** Traffic on a span may be tens of metres above the river bed. This
 * upper bound is only for culling road objects. Keep each obstacle's
 * real base, the terrain and the bridge underside separate for contact. */
export function trafficLevel(world:MotionWorld,x:number,z:number){
  return Math.max(world.floor(x,z),mainBridge(x,z))
}

/** Horizontal signed distance to an oriented vehicle or piece of street
 * furniture. For the inside case use the nearest exit plane. This also
 * lets newly streamed or moving objects push a stationary player clear. */
export function streetGap(o:StreetObstacle,x:number,z:number,normal:Vector3){
  const a=x-o.x,b=z-o.z
  if(post(o)){
    const r=Math.hypot(a,b)
    normal.set(r>1e-8?a/r:1,0,r>1e-8?b/r:0)
    return r-o.halfWidth
  }
  const u=a*o.dx+b*o.dz,v=b*o.dx-a*o.dz
  const along=Math.abs(u)-o.halfLength,across=Math.abs(v)-o.halfWidth
  let i=(u<0?-1:1),j=(v<0?-1:1)
  if(along<=0||across<=0){
    if(along>=across)j=0
    else i=0
    normal.set(i*o.dx-j*o.dz,0,i*o.dz+j*o.dx)
    return Math.max(along,across)
  }
  const r=Math.hypot(along,across)
  i*=along/r;j*=across/r
  normal.set(i*o.dx-j*o.dz,0,i*o.dz+j*o.dx)
  return r
}

function projection(o:StreetObstacle,x:number,z:number){
  return post(o)?o.halfWidth:Math.abs(x*o.dx+z*o.dz)*o.halfLength+Math.abs(x*o.dz-z*o.dx)*o.halfWidth
}

/** Separating axes of the running segment and the swept obstacle.
 * Work in the vehicle frame, including its forward travel during the pass.
 * A centre projection alone can miss either corner of a diagonal vehicle. */
function crosses(o:StreetObstacle,p:Vector3,f:Vector3,distance:number,time:number,r:number){
  const x=o.x-p.x,z=o.z-p.z
  const dx=f.x*distance-o.speed*o.dx*time,dz=f.z*distance-o.speed*o.dz*time
  const reach=Math.hypot(dx,dz)
  if(post(o)){
    const t=clamp((x*dx+z*dz)/(reach*reach||1),0,1)
    return Math.hypot(x-t*dx,z-t*dz)<o.halfWidth+r
  }
  const a=dx*o.dx+dz*o.dz,b=dz*o.dx-dx*o.dz
  if(Math.abs(x*o.dx+z*o.dz-a*.5)>o.halfLength+r+.5*Math.abs(a)||
     Math.abs(z*o.dx-x*o.dz-b*.5)>o.halfWidth +r+.5*Math.abs(b))return false
  return Math.abs(x*dz-z*dx)<=o.halfLength*Math.abs(b)+o.halfWidth*Math.abs(a)+r*reach
}

interface Pass extends StreetVault {
  id:number
  direction:Vector3
  ground:number
  landing:number
}

/** This layer uses the very same transforms as streamed fixtures and
 * traffic. The building sweep retains all wall-grip and anchor decisions. */
export class StreetTravel {
  private readonly start=new Vector3()
  private readonly work=new Vector3()
  private readonly next=new Vector3()
  private readonly palm=new Vector3()
  private readonly normal=new Vector3()
  private readonly aim=new Vector3()
  private steeringId=NaN
  private steeringSide=0
  private bankId=NaN
  private bankSide=0
  lean=0
  private supportId=NaN
  private carryX=0
  private carryZ=0
  active?:Pass
  dodge=0

  cancel(){this.active=undefined}
  reset(){
    this.cancel()
    this.resetBank()
    this.steeringId=this.supportId=NaN
    this.steeringSide=this.dodge=this.carryX=this.carryZ=0
  }

  resetBank(){
    this.bankId=NaN
    this.bankSide=this.lean=0
  }

  /** Look through the pull into the trough. A straight ray here can
   * predict the wrong side of a trunk as the cable turns a steep dive
   * into horizontal motion. Sample the acceleration before our own bank. */
  bank(world:MotionWorld,p:Vector3,v:Vector3,incoming:Vector3,dt:number){
    const horizon=.32,h=Math.hypot(v.x,v.z)
    if(!world.obstacles||h<4||v.lengthSq()<100||
       p.y+Math.min(0,v.y*horizon)>trafficLevel(world,p.x,p.z)+12){
      this.resetBank()
      return
    }
    const fx=v.x/h,fz=v.z/h
    const ax=(v.x-incoming.x)/dt,az=(v.z-incoming.z)/dt
    const lift=clamp((v.y-incoming.y)/dt,-16,108)
    const drive=clamp(fx*ax+fz*az,0,110)
    const lateral=clamp(fx*az-fz*ax,-53,53)
    const reach=horizon*(h+.5*horizon*drive)
    const list=world.obstacles(p.x+.5*reach*fx,p.z+.5*reach*fz,.5*reach+2)
    let closest=horizon,side=0,height=0
    let target:StreetObstacle|undefined
    for(const o of list){
      if(!post(o))continue
      const x=o.x-p.x,z=o.z-p.z,along=fx*x+fz*z
      if(along<=0||along>reach)continue
      // Solve h*t + drive*t²/2 = along, including the constant-speed case.
      const t=2*along/(h+Math.sqrt(h*h+2*drive*along))
      if(t>closest)continue
      const y=p.y+t*(v.y+.5*lift*t)
      if(y>o.height+.24||y+1.87<o.base)continue
      // A turn made early in the pull also rotates the remaining thrust.
      const bend=.5*lateral*t*t*(1+.62*Math.min(1.85,drive*t/h))
      const offset=fx*z-fz*x-bend
      if(Math.abs(offset)>o.halfWidth+.69+(o.id===this.bankId?.16:0))continue
      closest=t;side=offset;height=y;target=o
    }
    if(!target){
      this.bankId=NaN
      this.lean*=Math.exp(-dt*13)
      return
    }
    // Keep the chosen shoulder even when the steering input crosses the
    // centre line. Test the exit against walls and adjacent street fixtures.
    const same=this.bankId===target.id
    let sign=same?this.bankSide:Math.abs(side)>.01?-Math.sign(side):target.id%2?1:-1
    const width=target.halfWidth+.69
    const near=world.query((p.x+target.x)*.5,(p.z+target.z)*.5,
      .5*Math.hypot(target.x-p.x,target.z-p.z)+width+.5)
    const clear=(direction:number)=>{
      const end=this.next.set(target.x-direction*fz*width,height,target.z+direction*fx*width)
      if(sweep(near,p,end,.43,0,1.85))return false
      for(const other of list){
        if(other===target||other.base>height+1.85||other.height<=height)continue
        if(streetGap(other,end.x-other.dx*other.speed*closest,
           end.z-other.dz*other.speed*closest,this.normal)<.46)return false
      }
      return true
    }
    if(!clear(sign)){
      if(same||!clear(-sign)){this.lean*=Math.exp(-dt*13);return}
      sign=-sign
    }
    this.bankSide=sign
    this.bankId=target.id
    // Close the predicted shortfall with a bounded turn. Preserve speed
    // and vertical lift. Late appearances still meet the normal sweep.
    const room=Math.max(0,width+sign*side)
    const force=Math.min(36,2.35*h,2.4*room/Math.max(.0016,closest*closest))
    const angle=sign*force*dt/h,c=Math.cos(angle),s=Math.sin(angle)
    v.set(v.x*c-v.z*s,v.y,v.x*s+v.z*c)
    const load=sign*Math.min(1,.42+force/32)
    this.lean+=(load-this.lean)*(1-Math.exp(-dt*18))
  }

  /** Lean round narrow vertical obstacles early. The player can override
   * the planned shoulder with a turn. Keep walking close to a door precise. */
  plan(world:MotionWorld,p:Vector3,v:Vector3,target:Vector3,dt:number,canVault:boolean){
    const speed=Math.hypot(v.x,v.z)
    const want=target.length()
    this.dodge*=Math.exp(-dt*11)
    if(!world.obstacles||want<.1||p.y>trafficLevel(world,p.x,p.z)+9)return false
    const f=this.aim.copy(target).multiplyScalar(1/want)
    const reach=Math.max(1.25,.43*want+.65)
    // Include the far end of the entire stride, not only the takeoff.
    const scan=canVault&&speed>=6?Math.max(reach,.78*speed+.68):reach
    const list=world.obstacles(p.x,p.z,scan)
    let closest=reach,avoid:StreetObstacle|undefined,off=0
    for(const o of list){
      if(o.height<p.y+.06||o.base>p.y+1.77)continue
      const x=o.x-p.x,z=o.z-p.z
      const along=x*f.x+z*f.z,side=z*f.x-x*f.z
      const width=projection(o,-f.z,f.x)
      const depth=projection(o,f.x,f.z)
      if(along<0||along-depth>closest||Math.abs(side)>width+.62)continue
      const rise=o.height-p.y
      if(post(o)){
        if(along<.03)continue
        closest=along
        avoid=o
        off=side
      }else if(o.kind==='fixture'&&rise>.4&&rise<1.26&&depth<=.87&&
        canVault&&speed>=6&&v.dot(f)>.966*speed&&Math.abs(side)<width-.035){
        const takeoff=.257+.057*rise+.047*depth
        if(along>speed*takeoff)continue
        if(along-depth>=.66+.41*rise&&this.vault(world,p,f,speed,o,list,side,along,rise))return true
      }
      if(!post(o)&&Math.abs(side)<width+.19&&along>depth&&along-depth<1.7){
        // Take the last step short at a parked car. Diagonal movement
        // retains its tangent so walking alongside a vehicle never sticks.
        const d=streetGap(o,p.x,p.z,this.normal)
        const into=-target.dot(this.normal)
        if(into>0){
          const limit=Math.sqrt(2*40*Math.max(0,d-.45))
          if(into>limit)target.addScaledVector(this.normal,into-limit)
        }
      }
    }
    if(!avoid){this.steeringId=NaN;return false}
    const sign=this.steeringId===avoid.id?this.steeringSide:Math.abs(off)>.02?Math.sign(off):avoid.id%2?1:-1
    this.steeringId=avoid.id
    this.steeringSide=sign
    const room=avoid.halfWidth+.59-sign*off
    if(room<=0)return false
    const angle=-sign*Math.min(.94,Math.atan2(1.65*room,Math.max(.43,closest-.22)))
    const pace=Math.min(want,target.length())
    const side=Math.sin(angle)*pace,along=Math.cos(angle)*pace
    target.set(along*f.x-side*f.z,0,along*f.z+side*f.x)
    this.dodge+=Math.sin(angle)*Math.min(1,dt*16)
    this.dodge=clamp(this.dodge,-1,1)
    return false
  }

  private vault(world:MotionWorld,p:Vector3,f:Vector3,speed:number,o:StreetObstacle,list:readonly StreetObstacle[],
    lateral:number,along:number,rise:number){
    let side:1|-1=lateral<0?-1:1
    const surface=this.palm.copy(p).addScaledVector(f,along)
    surface.x-=f.z*side*.28
    surface.z+=f.x*side*.28
    // Restrict the planted glove to the actual oriented contact patch.
    const x=surface.x-o.x,z=surface.z-o.z
    const h=o.handhold
    const a=h?h.length??0:Math.max(0,o.halfLength-.103)
    const b=h?h.width??0:Math.max(0,o.halfWidth-.103)
    let u=x*o.dx+z*o.dz,v=z*o.dx-x*o.dz
    const cu=(h?.along??0)*(h?.pair&&u<0?-1:1),cv=h?.across??0
    if(h?.ring){
      const r=Math.hypot(u-cu,v-cv)
      if(r<.005){u=cu;v=cv+h.ring}
      else {u=cu+h.ring*(u-cu)/r;v=cv+h.ring*(v-cv)/r}
    }else{
      const across=clamp(v,cv-b,cv+b)
      // Intersect the hand's path with a backrest or rail. Sliding the
      // target along the approach axis keeps the contact over one shoulder.
      const denom=f.z*o.dx-f.x*o.dz
      if(Math.abs(denom)>.37)u+=(across-v)*(f.x*o.dx+f.z*o.dz)/denom
      u=clamp(u,cu-a,cu+a)
      v=across
    }
    surface.set(o.x+o.dx*u-o.dz*v,o.height,o.z+o.dz*u+o.dx*v)
    const delta=this.work.subVectors(surface,p)
    const offset=delta.z*f.x-delta.x*f.z
    if(Math.abs(offset)>.448)return false
    if(Math.abs(offset)>.015)side=offset>0?1:-1
    const distance=f.dot(delta)
    const time=distance/speed
    if(time<.25||time>.39)return false
    const end=this.next.copy(p).addScaledVector(f,2*distance)
    const landing=world.floor(end.x,end.z)
    if(Math.abs(landing-p.y)>.38||world.water(end.x,end.z))return false
    const near=world.query((end.x+p.x)*.5,(end.z+p.z)*.5,distance+.55)
    const start=this.work.copy(p).addScaledVector(up,.16)
    end.y+=.16
    if(sweep(near,start,end,.52,0,1.82+.59*rise))return false
    for(const other of list){
      if(other.id===o.id||other.height<p.y+.06||other.base>p.y+1.8+rise)continue
      if(crosses(other,p,f,2*distance,2*time,.58))return false
    }
    this.active={id:o.id,palm:surface.clone(),side,age:0,duration:2*time,contact:time,rise,speed,
      direction:f.clone(),ground:p.y,landing}
    return true
  }

  /** Drive the feet along the vault. The hips separately compress over
   * the palm so the centre of mass follows a much shallower arc. */
  advance(p:Vector3,v:Vector3,dt:number){
    const a=this.active!
    a.age=Math.min(a.duration,a.age+dt)
    const t=a.age/a.duration
    const push=Math.pow(Math.max(0,Math.sin(Math.PI*t)),1.22)
    const ground=a.ground+(a.landing-a.ground)*t
    const y=ground+(a.palm.y-ground)*push
    v.copy(a.direction).multiplyScalar(a.speed)
    v.y=(y-p.y)/dt
  }

  /** Street contacts must not push the capsule through a wall when
   * traffic or a recently streamed object squeezes it against a facade. */
  private shift(world:MotionWorld,p:Vector3,dx:number,dz:number){
    const target=this.next.copy(p)
    target.x+=dx;target.z+=dz
    const near=world.query(p.x+dx*.5,p.z+dz*.5,.405+Math.hypot(dx,dz)*.5)
    const wall=sweep(near,p,target,.4,0,1.85)
    p.copy(wall?.point??target)
  }

  begin(world:MotionWorld,pos:Vector3,dt:number){
    this.start.copy(pos)
    if(this.carryX||this.carryZ)this.shift(world,pos,dt*this.carryX,dt*this.carryZ)
    this.carryX=this.carryZ=0
  }

  /** Clip against street furniture after the building sweep. Use travel
   * slices shorter than the actor radius even at maximum boost. */
  contact(world:MotionWorld,p:Vector3,v:Vector3,dt:number,grounded:boolean){
    const a=this.start
    const previous=this.supportId
    this.supportId=NaN
    if(!world.obstacles||Math.min(p.y,a.y)>trafficLevel(world,p.x,p.z)+11)return grounded
    const dx=p.x-a.x,dz=p.z-a.z,dy=p.y-a.y
    const length=Math.hypot(dx,dz)
    const list=world.obstacles((p.x+a.x)*.5,(p.z+a.z)*.5,.856+length*.5)
    const pass=this.active
    if(pass&&pass.age>=pass.duration)this.cancel()
    if(!list.length)return grounded
    const steps=Math.max(1,Math.ceil(length/.282))
    let ox=0,oz=0
    for(let k=1;k<=steps;k++){
      const t=k/steps
      const x=a.x+dx*t,z=a.z+dz*t
      let y=a.y+dy*t
      for(const o of list){
        if(o.base>y+1.82||o.height<y-.016||o.id===pass?.id)continue
        const n=this.normal
        const gap=streetGap(o,x+ox,z+oz,n)
        const radius=o.kind==='vehicle'?.449:.415
        if(gap>=radius)continue
        // Land on a roof, bench or fixture from above. Rounding a post
        // near the upper tip does not create an invisible platform.
        if(!post(o)&&(a.y>=o.height-.041||previous===o.id)){
          if(v.y<=0&&gap<.084&&k===steps){
            this.supportId=o.id
            this.carryX=o.dx*o.speed
            this.carryZ=o.dz*o.speed
            y=p.y=o.height
            v.y=0
            grounded=true
          }
          continue
        }
        if(y>=o.height-.001)continue
        const amount=radius-gap+.0001
        ox+=n.x*amount;oz+=n.z*amount
        const into=v.dot(n)-Math.max(0,o.speed*(o.dx*n.x+o.dz*n.z))
        if(into<0)v.addScaledVector(n,-into)
        if(pass)this.cancel()
      }
    }
    if(ox||oz)this.shift(world,p,ox,oz)
    return grounded
  }
}
