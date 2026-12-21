import {Vector3,type Group,type Quaternion,type Skeleton} from 'three'
import {smooth} from './pose'

/**
 * Distributed segment masses with the proximal fractions of an adult
 * upper arm, forearm, thigh and shin. Collapse the segment integrals to
 * one weight per joint. Use the last measured stance of the bones, after
 * rotation limits, instead of the authored endpoints of the pose.
 */
const trunk={
  pelvis:.115,spine03:.077,spine01:.219,neck01:.086,head:.081
}
const limb={
  upperarm:.028*(1-.436),
  lowerarm:.028*.436+.016*(1-.43),
  wrist:.016*.43+.006*.25,
  'finger3-1':.006*.75,
  upperleg:.1*(1-.433),
  lowerleg:.1*.433+.0465*(1-.433),
  foot:.0465*.433+.0145*.5,
  toe:.0145*.5
}
const neutralHeight=1.04
const weights=[
  ...Object.entries(trunk),
  ...['_L','_R'].flatMap(s=>Object.entries(limb).map(([k,w])=>[k+s,w] as const))
]

export class AirBalance {
  private readonly segments
  private readonly left
  private readonly right
  private readonly local=new Vector3()
  private readonly release=new Vector3()
  private age=0
  private settle=0
  constructor(skeleton:Skeleton) {
    this.left=skeleton.getBoneByName('foot_L')!.matrixWorld
    this.right=skeleton.getBoneByName('foot_R')!.matrixWorld
    this.segments=weights.map(([key,weight])=>({
      matrix:skeleton.getBoneByName(key)!.matrixWorld,weight
    }))
  }

  /** Armature matrices are relative to the detached suit, independent of
   * the camera and the actor's distance from the map origin. */
  private offset(origin:Vector3,orientation:Quaternion) {
    const p=this.local.set(0,0,0)
    for(const {matrix,weight} of this.segments){
      const e=matrix.elements
      p.x+=weight*e[12]
      p.y+=weight*e[13]
      p.z+=weight*e[14]
    }
    // Bone centres sit high and behind the volume enclosed by the
    // surface. Mean offset from signed triangle volumes of the fitted
    // suit over tuck, extension, roll, twist and bank poses, in metres.
    // In a pike, both heavy calves are extended in front of the
    // pelvis. Use their visible reach, including a partial interruption.
    const extension=origin.z-.5*(this.left.elements[14]+this.right.elements[14])
    const pike=smooth(.27,.837,extension)
    p.y+=.0186*pike-.0176
    p.z-=.0292+.0234*pike
    return p.sub(origin).applyQuaternion(orientation)
  }

  /** Start on the last visible center. A hanging body may have been led
   * by either wrist. Preserve that offset in world coordinates while the
   * shoulders turn. Begin a chain only once, even when its axis changes. */
  begin(base:Vector3,origin:Vector3,frame:Group,heading:Quaternion,snap:boolean){
    this.age=0
    if(snap)this.release.set(0,0,0)
    else {
      this.release.copy(base).add(this.offset(origin,frame.quaternion)).applyQuaternion(heading)
      this.release.y-=neutralHeight
    }
    // A small offset from the controller centre survives the whole
    // sequence. Bring a long reach from a loaded web inside the normal
    // clearance envelope once during the first part of the spin.
    const d=this.release.length()
    this.settle=d>.125?1-.125/d:0
  }

  /** Keep the mass on the flight path. The pelvis travels opposite the
   * tucking limbs and moves back as the athlete opens. Solve before wall
   * and floor clearance, which always have final say on the body. */
  place(frame:Group,origin:Vector3,heading:Quaternion,dt:number){
    this.age+=dt
    const offset=this.offset(origin,frame.quaternion)
    const coast=1-this.settle*smooth(0,.37,this.age)
    const p=frame.position.copy(this.release).multiplyScalar(coast)
    // Inverse heading is a pure rotation about world up.
    const sn=2*heading.y*heading.w,cs=1-2*heading.y*heading.y
    p.set(cs*p.x-sn*p.z,p.y+neutralHeight,sn*p.x+cs*p.z).sub(offset)
  }
}
