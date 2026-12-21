import {Vector4} from 'three'
import {castTime} from '../motion/cast'
import type {MotionState} from '../motion/types'
import type {Clock} from './movement'
import {saturate,smooth} from './pose'

interface Arm {
  compression:Vector4
  height:number
  elevation:number
  protraction:number
}

function follow(a:number,b:number,dt:number,attack:number,release:number){
  return b+(a-b)*Math.exp(-dt*(b>a?attack:release))
}

/** The raised shoulder blade glides up and out. As the elbow bends under
 * load the lat draws it back down and the pec shortens toward the sternum.
 * Use the blended arm and clavicle, including the angular speed limits. */
function engage(out:Vector4,arm:Arm,load:number,dt:number){
  const bent=smooth(.018,.55,arm.compression.z)
  const draw=.69*bent+.31*(1-arm.height)
  const reach=.52*arm.elevation+.48*arm.height
  const force=load*(1.62-.62*load)
  out.x=follow(out.x,force*(.18+.82*reach)*(1-.51*bent),dt,31,12)
  out.y=follow(out.y,force*(.51+.49*draw),dt,22,8.6)
  out.z=follow(out.z,force*(.27+.37*arm.protraction+.36*bent),dt,26,10)
}

export class Torso {
  readonly left=new Vector4(0,0,0,0)
  readonly right=new Vector4(0,0,0,0)
  private exertion=0
  private phase=0

  update(dt:number,s:MotionState,c:Clock,snap:boolean,left:Arm,right:Arm){
    let l=0,r=0
    for(const line of s.anchors){
      const flight=line.flight??castTime(line.length)
      const force=saturate((line.tension-.024)/.976)*smooth(flight,flight+.054,line.age)
      // A balancing hand does no work until the second grasp actually
      // closes. Two separate strands retain their individual tensions.
      const share=s.mode==='swing'&&s.anchors.length===1?.44*smooth(.735,.991,c.handover??0):0
      l+=force*(line.side<0?1-share:share)
      r+=force*(line.side>0?1-share:share)
    }
    engage(this.left,left,saturate(l),snap?Infinity:dt)
    engage(this.right,right,saturate(r),snap?Infinity:dt)

    // Integrate the extra respiratory rate. Multiplying the running clock
    // by a variable frequency would make the chest jump on every catch.
    const legs=s.mode==='run'||s.mode==='wallrun'?smooth(2,13,s.vel.length()):0
    const work=Math.max(legs,saturate((l+r)*(.84+.16*smooth(2,11,s.reelSpeed??0))))
    if(snap)this.exertion=this.phase=0
    const prior=this.exertion
    this.exertion=follow(prior,work,dt,.96,.39)
    this.phase+=2.21*dt*(prior+this.exertion)*.5
    // Settle back into the idle spine animation on the shortest phase arc.
    const rest=smooth(.28,.025,this.exertion)
    this.phase=Math.atan2(Math.sin(this.phase),Math.cos(this.phase))*Math.exp(-dt*.34*rest)
    const t=c.time*1.861+.14*Math.sin(c.time*.71)+this.phase
    const volume=.82*Math.sin(t)+.18*Math.sin(2*t-.52)
    const brace=Math.max(this.left.y,this.right.y)
    this.left.w=this.right.w=volume*(1+.88*this.exertion)*(1-.23*brace)
  }
}

/** Fitted A-pose centres, radii and peak travel in mm. +Z faces the back.
 * Only the sternum crosses X=0, and its bilateral breath is identical.
 * The two blade fields slide in opposing directions on reach and pull. */
export const torsoFields=[
  [[  0,1302,-133],[246,244,196],'w',[    0, 1.41,-2.56]],
  [[161,1246, -19],[ 86,190,228],'w',[ 1.83,  .67, -.27]],
  [[112,1431, 135],[111,132,125],'x',[ 3.46, 4.34, 3.85]],
  [[101,1410, 134],[ 99,131,101],'y',[-2.42,-2.85, 2.14]],
  [[166,1307,  77],[ 81,193,143],'y',[ 4.74, 1.12, 3.65]],
  [[113,1394,-134],[112,115,122],'z',[-1.19, 2.17,-4.24]]
] as const

// The cubic compact support has zero slope and curvature at its boundary.
// Differentiate it once for the cofactor normal transform, independent of
// UV charts or mesh resolution. Depth and velocity only consume the offset.
const metres=(v:readonly number[])=>'vec3('+v.map(x=>(x/1000).toFixed(5)).join(',')+')'
export const torsoGLSL=`
  void hField(vec3 delta,vec3 radius,vec3 motion,inout vec3 offset,inout mat3 J){
    vec3 q=delta/radius;
    float w=max(0.,1.-dot(q,q));
    offset+=motion*(w*w*w);
    J+=outerProduct(motion,(-6.*w*w)*q/radius);
  }
  vec3 hTorso(vec3 p,vec4 activity,inout mat3 J){
    vec3 side=vec3(p.x<0.?-1.:1.,1.,1.);
    vec3 offset=vec3(0.);
    ${torsoFields.map(([center,radius,channel,motion])=>
      `hField(p-side*${metres(center)},${metres(radius)},side*${metres(motion)}*activity.${channel},offset,J);`
    ).join('\n    ')}
    return offset;
  }
`
