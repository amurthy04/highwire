import {registerActor} from '../engine/flow'
import {CrowdHistory} from './crowdHistory'
import * as THREE from 'three'
import type { Quality } from '../environment'
import { approachAngle, clamp, mix, random, smooth, TAU } from './math'
import { streetLight } from './light'
import { PORTRAIT, portraitMaps } from './portrait'
import { WalkerGait } from './walkerGait'
import { attire, fitAccessories, SPECS, HAND, PATTERN, SCARF, COLLAR, HAT, BAG, TRIM } from './commuterDetails'
import type { ContactShadows } from './shadows'

export type Gesture = 'none' | 'wave' | 'selfie' | 'nod' | 'cheer' | 'flinch' | 'chat' | 'phone' | 'point' | 'shelter'
export interface WalkerPose {
  id: number
  staff?: boolean
  seated?: boolean
  manual?: boolean
  phoneSide?: number
  model: number
  x: number
  y: number
  z: number
  yaw: number
  height: number
  width: number
  look: number
  pitch: number
  eyeYaw?: number
  eyePitch?: number
  speed: number
  stride: number
  gesture: Gesture
  intensity: number
  gestureTime: number
  palette: number[]
}

const SKIN=[0x70483c,0x885849,0xa46a53,0xbd8469,0xd2987e,0xdfaa91,0xe4b69d,0xebbfaa]
const HAIR=[0x211b1a,0x30221e,0x271b17,0x563628,0x141313,0x44291c,0x805236,0x8d6848]
const SHOE=[0x252429,0x3b2e2a,0x7a4d2f,0x42372e,0x362624,0xa9a298,0x44312d,0x2f2d2a]
const DENIM=[0x37516a,0x3d4854,0x49474a,0x847259,0x31353e,0x25405c,0x2f3137,0x716256]
const COATS=[0x2a3947,0x59483f,0x88604a,0x9a7845,0x25575a,0x3f5552,0x643939,0x974938,
  0x2c3956,0x72787f,0x383938,0x37302b,0xc39a6f,0x394553,0x95957c,0xb7a991,
  0x5e6b3e,0x464e34,0xa13831,0x805c66,0xbb884d,0x4d4b51,0x262429,0x38516e]
const SHIRTS=[0xcbbdb3,0x423639,0x648a9c,0xa98165,0x8a9da4,0xd5cfbd,0x544f4c,0x272b35]
export function commuterPalette(id:number,model:number) {
  const pick=(a:number[],salt:number)=>a[Math.floor(random(id+salt)*a.length)]
  return [pick(SKIN,44),model===2?pick([0x5d5249,0x8c8278,0xbab5aa,0x43382e],51):pick(HAIR,51),
    pick(SHOE,13),pick(DENIM,24),pick(COATS,35),pick(SHIRTS,66),0xf3efe6,pick(COATS,17),0xffffff]
}

// Facial landmarks in metres. Fit the actual mouth opening and visible
// eyelid margins after simplification, rather than using the jaw pivot.
const EYE_X=[.0296,.0323,.0302,.0313]
const EYE_Y=[1.701,1.6923,1.6944,1.6948]
const LID_Y=[1.6989,1.6918,1.6917,1.6944]
const EYE_Z=[-.1147,-.0941,-.1252,-.0878]
const MOUTH_Y=[1.6280,1.6207,1.6191,1.6269]

/** One-time tailoring in rest space. The same body measurements apply to all
 * distance levels, so the coat and trouser silhouette survives a LOD change. */
function tailor(style:number,lod:number,joints:Float32Array,positions:Float32Array,
                normals:Int8Array,weights:Float32Array,cloth:Float32Array,indices:Uint16Array,
                fullSkin:boolean) {
  const eye=EYE_Y[style], centerZ=EYE_Z[style]+.082
  const shoulder=joints[31], waist=joints[1], wrist=joints[37]
  const female=style===1||style===3
  const total=positions.length/3
  // Relax simplification ridges under the nose, cheekbones and jaw. Only
  // adjacent vertices contribute. Preserve the fitted eyelids and lip seams.
  if(lod===0&&!fullSkin){
    const accum=new Float32Array(normals.length)
    const avg=new Float32Array(normals.length),sum=new Float32Array(total)
    for(let i=0;i<indices.length;i+=3)for(let j=0;j<3;j++){
      const a=indices[i+j]*3,b=indices[i+(j+1)%3]*3
      if(positions[a+1]<1.536 || cloth[a/3*4]!==0)continue
      const weight=1/(.000052+(positions[a]-positions[b])**2+(positions[a+1]-positions[b+1])**2+(positions[a+2]-positions[b+2])**2)
      sum[a/3]+=weight;sum[b/3]+=weight
      for(let k=0;k<3;k++){
        accum[a+k]+=normals[b+k]*weight
        accum[b+k]+=normals[a+k]*weight
        avg[a+k]+=positions[b+k]*weight
        avg[b+k]+=positions[a+k]*weight
      }
    }
    for(let i=0;i<normals.length;i+=3){
      if(!sum[i/3])continue
      const y=positions[i+1],x=Math.abs(positions[i])
      const orbit=Math.hypot(Math.max(0,Math.abs(x-EYE_X[style])-.014),y-LID_Y[style])
      const mouth=Math.hypot(Math.max(0,x-.023),y-MOUTH_Y[style]-.002)
      const amount=smooth(.004,.011,Math.min(orbit,mouth))*smooth(1.55,1.59,y)
      for(let k=0;k<3;k++) {
        positions[i+k]+=amount*.5*clamp(avg[i+k]/sum[i/3]-positions[i+k],-.003,.003)
        normals[i+k]=Math.round(mix(normals[i+k],accum[i+k]/sum[i/3],.56+.116*amount))
      }
    }
  }
  const bell=(x:number)=>Math.exp(-x*x)
  for(let i=0;i<total;i++){
    const k=3*i,x=positions[k],y=positions[k+1],z=positions[k+2],a=Math.abs(x)
    const garment=cloth[4*i],hand=weights[k]===12||weights[k]===15
    if(garment===4) {
      const arm=mix(Number(weights[k]>=10),Number(weights[k+1]>=10),weights[k+2])
      const leg=1-smooth(waist-.14,waist+.06,y)
      const torso=(1-arm)*(1-leg)
      const lower=bell((y-waist-.09)/.208)
      const knee=bell((y-.55)/.12), ankle=bell((y-.175)/.074)
      const elbow=bell((y-joints[34])/.115)
      const girth=style===2?.18:female?.285:.24
      const sleeveCenter=joints[30]+.19*clamp(shoulder-y,0,.28)
      // The clothing template is already padded. Remove the second layer
      // of volume at the belt without compressing the wrists and feet.
      positions[k]-=torso*x*(.032+.07*lower)+arm*Math.sign(x)*(a-sleeveCenter)*.109
      positions[k]-=leg*(x-Math.sign(x)*joints[12])*.135
      positions[k+2]-=torso*(z-.006)*(girth*lower+.065*bell((y-1.27)/.174))
      positions[k+2]-=arm*(z-.005)*.078+leg*(z-.012)*smooth(.128,.35,y)*.123
      // Ease a broad shoulder cap into the sleeve. Tuck the old high
      // neckline under the separate fitted neckband as the head turns.
      const upper=bell((y-shoulder+.026)/.154)*smooth(.082,.197,a)
      positions[k]+=Math.sign(x)*upper*(female?.012:.008)
      positions[k+1]+=.0037*upper
      const tuck=smooth(1.51,1.59,y)*(1.-smooth(.067,.115,a))
      positions[k]*=1.-.12*tuck
      positions[k+1]-=.036*tuck
      positions[k+2]-=.18*tuck*(z-joints[8])
      const wristRoll=bell((y-wrist-.094)/.064)
      const sleeveBias=arm*(1.24*Math.sin(y*16+a*19)+z*33)
      const wrinkle=Math.sin(y*113+a*27+z*22+sleeveBias)*.57+Math.sin(y*162-z*22-a*23)*.28+
        Math.cos(y*87-x*17+z*38)*.15
      const fold=(leg*(knee*.004+ankle*.005)+arm*(elbow*.0024+.0022*wristRoll)+
        torso*(.002+.004*bell((y-waist-.052)/.083)))*wrinkle
      positions[k]+=normals[k]*fold/127
      positions[k+2]+=normals[k+2]*fold/127
      // Let the facing stand proud of the shirt. Use the very same curve
      // as the bound edge in outfit(). Carry its slope into the normal so
      // this shallow fold catches sidelight even between vertex rings.
      if(torso>.2&&z<-.028&&a<.155){
        const s=clamp((y-1.313)/.246)
        const opening=style===1?.024:style===3?.031:.003
        const edge=mix(opening,.085,s*s*(3.-2*s))
        const slope=(.085-opening)*6*s*(1-s)/.246
        const xCoat=positions[k]
        const dist=Math.abs(xCoat)-edge
        const amount=torso*smooth(.028,.084,-z)*smooth(waist-.086,waist+.056,y)
        const lapel=(.0059+.003*s)*bell((dist-.015)/.018)
        const valley=.0021*bell((dist+.006)/.011)
        const drape=.0064*bell((y-1.272)/.114)*bell(xCoat/.101)
        positions[k+2]-=amount*(lapel-valley+drape)
        const grad=amount*(-2*(dist-.015)*lapel/.018**2+2*(dist+.006)*valley/.011**2)
        const nx=normals[k]+Math.sign(xCoat)*grad*normals[k+2]
        const ny=normals[k+1]-slope*grad*normals[k+2]
        const norm=127/Math.max(1,Math.hypot(nx,ny,normals[k+2]))
        normals[k]=Math.round(nx*norm)
        normals[k+1]=Math.round(ny*norm)
        normals[k+2]=Math.round(normals[k+2]*norm)
      }
      // The base shell originally ended at the hand and inherited some
      // wrist twist. Thread it into the turned cuff and leave the whole
      // cuff on the forearm, especially when the hand is bent for a selfie.
      if(lod===0&&arm>.95&&y<wrist+.057) {
        const side=x>0?1:-1,fit=1.-smooth(.002,.055,y-wrist)
        const px=side*(joints[36]-(female?.006:.012)),pz=joints[38]
        positions[k]-=fit*.295*(positions[k]-px)
        positions[k+1]=Math.max(positions[k+1],wrist-.009)
        positions[k+2]-=fit*.295*(positions[k+2]-pz)
        weights[k]=weights[k+1]=x>0?11:14
        weights[k+2]=0
      }
      const shade=1+wrinkle*(leg*(knee+ankle)+arm*elbow+torso*lower)*.065
      cloth[4*i+1]*=shade
    } else if(garment===0 && y>1.49 && y<1.59) {
      // The OBJ neck is cut at varying heights by the clavicles. Extend
      // the cut inside the coat and compress its flared shoulder remnants.
      const shrink=1.-smooth(1.549,1.583,y)
      const center=female?.008:style===0?-.013:-.024
      const r=Math.hypot(x,z-center)
      const fit=mix(1,Math.min(1,(female?.052:.057)/Math.max(.001,r)),shrink)
      positions[k]*=fit
      positions[k+1]-=.036*shrink
      positions[k+2]=center+(z-center)*fit
    } else if(garment===0 && hand && (lod!==0||!fullSkin)) {
      const curl=smooth(.05,.19,wrist-y)
      // Keep a hint of curvature in an open hand. The animated grip adds
      // the remaining curl unless a gesture spreads the fingers.
      positions[k]-=Math.sign(x)*.008*curl
      positions[k+2]+=.012*curl
    } else if(garment===1 && y>eye+.03) {
      // Fit the cap to the temple and soften the exposed ring of curls.
      const fringe=smooth(eye+.03,eye+.063,y)
      const wave=Math.sin(90*x+z*29)*Math.cos(84*z+y*47)
      const scale=style===0?.81:.968
      positions[k]*=mix(1,scale,fringe)
      positions[k+2]=centerZ+(z-centerZ)*mix(1,scale,fringe)
      positions[k+1]+=fringe*(.0034*wave+(style===0?-.024:-.004))
    }
  }
  if(lod!==0)return {positions,normals,weights,cloth,indices}

  // Curved edge midpoints refine the visible facial surface. Share each
  // midpoint across its two neighboring triangles, including the eyelids.
  const p=Array.from(positions), n=Array.from(normals), w=Array.from(weights), c=Array.from(cloth)
  const ids:number[]=[], edges=new Map<number,number>()
  function middle(a:number,b:number){
    const key=Math.min(a,b)*65536+Math.max(a,b)
    const old=edges.get(key)
    if(old!==undefined)return old
    const v=p.length/3
    edges.set(key,v)
    let u=0,t=0
    for(let j=0;j<3;j++){
      const d=p[b*3+j]-p[a*3+j]
      u+=d*n[a*3+j]/127
      t+=d*n[b*3+j]/127
    }
    const nx=n[a*3]+n[b*3],ny=n[a*3+1]+n[b*3+1],nz=n[a*3+2]+n[b*3+2]
    const norm=127/Math.max(1,Math.hypot(nx,ny,nz))
    for(let j=0;j<3;j++){
      const l=a*3+j,r=b*3+j
      p.push((p[l]+p[r])*.5+clamp((n[r]*t-n[l]*u)*.115/127,-.0016,.0016))
      n.push(Math.round((n[l]+n[r])*norm))
      // Interpolate both neck and head influences along the same edge.
      // A nearest-endpoint weight leaves a zigzag seam during a head turn.
      const left=a*3,right=b*3
      if(j<2)w.push(w[l])
      else if(w[left]===w[right]&&w[left+1]===w[right+1])w.push((w[l]+w[r])*.5)
      else if(w[left]===w[right+1]&&w[left+1]===w[right])w.push((w[l]+1-w[r])*.5)
      else w.push(w[l])
    }
    for(let j=0;j<4;j++)c.push((c[4*a+j]+c[4*b+j])*.5)
    return v
  }
  for(let i=0;i<indices.length;i+=3){
    const a=indices[i],b=indices[i+1],d=indices[i+2]
    // Retain the spherical sclera. Replace overlapping disks for the iris,
    // pupil and sparkle with a single continuous surface on each moving eye.
    if(c[4*a]===6&&(c[4*a+1]<.7||c[4*a+1]>.95))continue
    // Hair is refitted below. The brows now follow the expression directly
    // on the face, and the iris is part of the corneal material.
    if(c[4*a]===1||c[4*a]===8)continue
    if(!fullSkin&&!c[4*a]&&p[3*a+1]>1.52){
      const ab=middle(a,b),bd=middle(b,d),da=middle(d,a)
      ids.push(a,ab,da,b,bd,ab,d,da,bd,ab,bd,da)
    }else ids.push(a,b,d)
  }

  // Rounded fabric piping, locks and eyewear share the existing draw and
  // 16-bone palette. Radii and positions are in metres at nominal height.
  type Point=[number,number,number]
  function cord(path:Point[],r:number,shade:number,role=1,bone=3,taper=true,steps=10) {
    const curve=new THREE.CatmullRomCurve3(path.map(k=>new THREE.Vector3(...k)))
    const base=p.length/3
    const sides=6, frames=curve.computeFrenetFrames(steps,false)
    const center=new THREE.Vector3(),out=new THREE.Vector3()
    for(let j=0;j<=steps;j++){
      const f=j/steps
      curve.getPoint(f,center)
      const radius=r*(taper?(.16+.84*Math.sin(Math.PI*(.11+.89*f))**.65):1)
      for(let i=0;i<sides;i++){
        const angle=i*TAU/sides
        out.copy(frames.normals[j]).multiplyScalar(Math.cos(angle)).addScaledVector(frames.binormals[j],Math.sin(angle))
        p.push(center.x+out.x*radius,center.y+out.y*radius,center.z+out.z*radius)
        n.push(Math.round(out.x*127),Math.round(out.y*127),Math.round(out.z*127))
        w.push(bone,0,0)
        const value=shade*(.975+.10*out.y)
        c.push(role,value,value,value)
        if(!j)continue
        const a=base+(j-1)*sides+i,b=base+(j-1)*sides+(i+1)%sides
        ids.push(a,b,a+sides,b,b+sides,a+sides)
      }
    }
  }

  // The rolled neckband overlaps the tucked shirt at the back, descends
  // toward the throat and closes below it even during a head turn.
  const collarY=shoulder+(female?.126:.132)
  const neck=female?.008:style===0?-.013:-.024
  function panel(steps:number,rows:number,bone:number,role:number,reverse:boolean,
        shape:(u:number,v:number)=>[number,number,number,number]){
    const base=p.length/3, stride=steps+1
    for(let j=0;j<=rows;j++)for(let i=0;i<=steps;i++){
      const [x,y,z,shade]=shape(i/steps,j/rows)
      p.push(x,y,z)
      n.push(0,0,0)
      w.push(bone,0,0)
      c.push(role,shade,shade,shade)
      if(!i||!j)continue
      const a=base+(j-1)*stride+i-1,b=a+1,d=b+stride,e=a+stride
      if(reverse)ids.push(a,d,b,a,e,d)
      else ids.push(a,b,d,a,d,e)
    }
    const index=(i:number,j:number)=>3*(base+j*stride+i)
    const du=new THREE.Vector3(),dv=new THREE.Vector3(),a=new THREE.Vector3()
    for(let j=0;j<=rows;j++)for(let i=0;i<=steps;i++){
      const k=index(i,j)
      du.fromArray(p,index(Math.min(i+1,steps),j)).sub(a.fromArray(p,index(Math.max(i-1,0),j)))
      dv.fromArray(p,index(i,Math.min(rows,j+1))).sub(a.fromArray(p,index(i,Math.max(j-1,0))))
      du.cross(dv).normalize().multiplyScalar(reverse?-127:127)
      if(role===8&&(j===0||j===rows))du.set(0,0,j===0?-127:127)
      n[k]=Math.round(du.x); n[k+1]=Math.round(du.y); n[k+2]=Math.round(du.z)
    }
    // The first and last samples of a closed ring share a position. Share
    // the surface normal too, so side lighting leaves no seam on the throat.
    for(let j=0;j<=rows;j++) {
      const first=index(0,j),last=index(steps,j)
      if(du.fromArray(p,first).distanceToSquared(a.fromArray(p,last))>1.e-12)continue
      du.fromArray(n,first).add(a.fromArray(n,last)).normalize().multiplyScalar(127)
      n[first]=n[last]=Math.round(du.x)
      n[first+1]=n[last+1]=Math.round(du.y)
      n[first+2]=n[last+2]=Math.round(du.z)
    }
  }
  // The handset's curved metal edge and broad flats have separate normals.
  // Keep the exact wrist pivot and camera position from the smaller LODs.
  panel(20,5,12,8,false,(u,v)=>{
    const index=Math.round(u*20)%20,corner=Math.floor(index/5)
    const angle=(corner+(index%5)/4)*Math.PI*.5
    const row=Math.round(5*v)
    const depth=[-.0055,-.0055,-.0032,.0032,.0055,.0055][row]
    const radius=row===2||row===3?.009:.0068
    const span=row===0||row===5?0:1
    const x=.029*(corner===0||corner===3?1:-1)+radius*Math.cos(angle)
    const y=.066*(corner<2?1:-1)+radius*Math.sin(angle)
    return [joints[36]-.019+x*span,wrist-.089+y*span,joints[38]+.025+depth,1]
  })
  // hm08 has open lip margins: a thin lining closes the view into the
  // opposite cheek. Recess it behind the lips so a smile still reads in profile.
  panel(14,4,3,5,true,(u,v)=>{
    const x=(u-.5)*.059
    const y=MOUTH_Y[style]-.017+.027*v+.0032*smooth(.003,.024,Math.abs(x))
    const z=[-.130,-.108,-.134,-.111][style]+14*x*x+.006*(1.-v)
    return [x,y,z,1]
  })
  panel(38,8,2,7,true,(u,v)=>{
    const angle=u*TAU,front=Math.cos(angle),side=Math.sin(angle)
    const row=Math.round(v*8)
    const fold=.0027*Math.sin(3*angle+v)+.0013*Math.cos(7*angle-3*v)
    const r=[.058,.085,.080,.076,.078,.078,.075,.068,.046][row]*(female?.91:1)+fold
    const dy=[-.078,-.061,-.024,-.019,-.014,-.009,-.005,-.001,-.012][row]
    const y=collarY+dy-(style===2?.031:.024)*Math.max(0,front)**2+fold
    const shade=[.61,.89,.90,.69,.93,1.,1.03,.88,.52][row]
    return [r*side,y,neck-front*r*(.974+.098*Math.max(0,front)**2),shade]
  })
  // Close the open sleeve ends with a turned cuff. Keep the cuff on the
  // forearm so flexing a wrist to hold the phone never opens a gap.
  for(const arm of [11,14]) {
    const side=arm===11?1:-1,i=(arm+1)*3
    const x=joints[i]-side*(female?.006:.012),z=joints[i+2]
    const levels=[-.015,-.023,-.018,.015,.038]
    const radii=[.001,.036,.046,.046,.032]
    const shades=[.31,.53,.76,.90,.94]
    panel(12,4,arm,4,false,(u,v)=>{
      const row=v*4,r=radii[row]*(female?.95:1)
      const a=u*TAU
      return [x+r*Math.sin(a),wrist+levels[row]+.0019*Math.sin(3*a),z+r*Math.cos(a),shades[row]]
    })
  }
  // Fit hair to the rest skull. Each style has a different part, recession,
  // temple and nape, with locks following the direction of hair growth.
  // The older shell and flat eyebrow polygons are omitted from this LOD.
  function scalp(a:number,v:number,tuft=0,tail=0):[number,number,number,number] {
    const front=Math.cos(a),fringe=Math.max(0,front)
    const temple=bell((Math.abs(a)-.86)/.37)
    const swept=style===1, mature=style===2, gathered=style===3
    const part=swept?-.52:mature?.58:style===0?.18:-.04
    const parting=bell((a-part)/.092)
    const noise=.0013*Math.sin(a*13+.4)+.0008*Math.sin(a*21)
    let edge=-.047+fringe**.62*(swept?.094:mature?.097:gathered?.097:.088)
    edge+=temple*(mature?.033:gathered?.021:.012)+parting*(swept?.011:.003)+noise
    if(swept)edge-=.017*bell((a-.49)/.43)
    if(gathered)edge-=.004*bell((a+.086)/.21)
    // The ear helix sits 7–17 mm behind the centre of the skull. Trim
    // around it, taper behind the ear and dip to the base of the nape.
    // A circular cut here reads as a helmet from the side.
    const back=smooth(.15,.73,-front)
    const ear=bell((Math.abs(a)-(gathered?1.608:1.686))/.273)
    if(!swept){
      edge=mix(edge,.009+noise,ear)
      edge-=back*((gathered?.039:.032)+.0035*Math.sin(a*8)+.0027*Math.cos(a*3))
      edge=mix(edge,gathered?-.013:-.023,.83*bell((Math.abs(a)-1.312)/.10))
    }
    const height=mature?.124:gathered?.119:swept?.123:.121
    const phi=mix(Math.asin(clamp(edge/height,-.94,.94)),Math.PI*.5,v)
    const lift=Math.sin(Math.PI*v),root=smooth(0,.153,v)
    const sweep=swept?-.43:mature?.26:gathered?.05:.16
    const theta=a+sweep*lift*(.36+.64*fringe)
    const wave=(style===0?.0029:.0015)*Math.sin(a*23+v*8)+.0015*Math.cos(a*9+v*3)
    const strand=(wave+tuft-.003*parting)*(.65+.35*lift)
    const long=swept?smooth(1.074,1.4,Math.abs(a)):0
    const nape=swept?0:(1.-smooth(-.072,-.004,height*Math.sin(phi)))*(.6+.4*back)
    const radial=Math.cos(phi)*(.942+.087*mix(root,1,long)-.089*nape)
    const width=gathered?.085:mature?.086:swept?.096:.089
    const x=(width+strand)*Math.sin(theta)*radial+sweep*.025*lift*fringe
    const depth=(mature?.118:.113)-(swept?0:back*(gathered?.012:.008))
    const z=centerZ-(depth+strand)*radial*Math.cos(theta)+.006*v
    const y=eye+.009+(height+strand)*Math.sin(phi)+lift*fringe*(swept?.012:.005)-tail
    const shade=.83+.17*mix(root,1,long)-.15*parting+.042*Math.cos(a*18+v*3)+.055*Math.cos(a*9+v*3)
    return [x,y,z,shade]
  }
  const crownStart=p.length/3
  panel(80,16,3,1,true,(u,v)=>{
    const q=scalp((u-.5)*TAU,Math.max(0,(16*v-1)/15))
    // The first ring curls inward to meet the skull at the temples.
    if(v===0) {
      const tucked=style===1&&Math.abs(u-.5)>=.1875
      const amount=tucked?.99:.807
      return [q[0]*amount,q[1]+(tucked?.004:.0085),centerZ+(q[2]-centerZ)*amount,.73]
    }
    return q
  })
  // Small tapered sections break the silhouette without transparent hair
  // cards. Blended root normals keep them part of the same continuous mass.
  const tressStart=p.length/3
  const locks=style===0?29:style===1?21:style===2?17:16
  for(let j=0;j<locks;j++) {
    const a=(j+.5)*TAU/locks-Math.PI
    if(style===1&&Math.abs(a)>1.22)continue
    const seed=random(j+style*217+37)
    const width=.071+.073*seed
    const len=(.20+.37*random(j+719))*((style===2||style===3)?.82:1)
    const amplitude=(style===0?.0047:.0036)+.002*seed
    const reach=(style===1?.005:style===0?.009:.004)*(.36+.64*seed)
    panel(2,6,3,1,true,(u,v)=>{
      const f=Math.sin(u*Math.PI)
      const angle=a+(u-.5)*width*(.12+.88*v)+(.045+.082*seed)*Math.sin(v*2.84)
      const bump=amplitude*(.18+.82*f)*Math.sin(.39+2.75*v)
      const q=scalp(angle,.012+v*len,bump,reach*(1.-v)**3)
      q[3]*=.74+.31*seed+.13*f
      return q
    })
  }
  // Fine wisps turn across the hairline and into the temples. These share
  // the opaque strand material, including in the shadow pass.
  for(let j=0;j<35;j++) {
    const seed=random(j+style*881+327)
    const length=random(j+style*734+87)
    const start=(j-17)*.078+.049*(seed-.5)
    const turn=(style===1?-.182:style===2?.084:.053)+.069*(seed-.5)
    const edge=(style===1?.0067:.0044)*(.21+.79*length)
    panel(2,4,3,1,true,(u,v)=>{
      const angle=start+(u-.5)*(.0028+(.024+.035*length)*v)+turn*v*(1.5-.5*v)
      const point=scalp(angle,.002+(.079+.096*seed)*v,.00063*Math.sin(u*Math.PI),edge*(1.-v)**2)
      point[3]*=.84+.21*seed+.14*u
      return point
    })
  }
  // Narrow tufts run across the grain of the coarser scalp. Blend the
  // normals of those tapered edges into the underlying ellipsoid to keep
  // the fringe from flashing black as the sun crosses the parting.
  const radial=new THREE.Vector3(),surface=new THREE.Vector3()
  for(let k=tressStart*3;k<p.length;k+=3){
    radial.set(1.34*p[k],.88*(p[k+1]-eye-.014),p[k+2]-centerZ).normalize()
    surface.fromArray(n,k).normalize().lerp(radial,.68).normalize().multiplyScalar(127)
    n[k]=Math.round(surface.x); n[k+1]=Math.round(surface.y); n[k+2]=Math.round(surface.z)
  }
  if(style===1) {
    // Shoulder-length hair curves behind the ears, narrowing into loose ends.
    function bob(u:number,v:number,inward=0):[number,number,number,number] {
      const angle=mix(15/80,65/80,u)*TAU
      const a=angle>Math.PI?angle-TAU:angle
      const top=scalp(a,0),above=scalp(a,.057)
      const s=1-v,turn=a+.136*s*Math.cos(3.4*v+angle*3)
      const length=eye-.126+.009*Math.sin(angle*6)+.007*Math.cos(angle*11)+.004*Math.sin(angle*19)
      const width=.921+.083*Math.sin(v*2.61)+.037*Math.sin(15*angle+v*3)-inward
      const blend=smooth(0,.963,s)
      const tangent=s*(1-s)**2*clamp((top[1]-length)/Math.max(.006,above[1]-top[1]),2,10)
      const x=mix(top[0],.097*width*Math.sin(turn),blend)+tangent*(top[0]-above[0])
      const z=mix(top[2],centerZ-.108*width*Math.cos(turn)+.022,blend)+tangent*(top[2]-above[2])
      return [x,mix(top[1],length,s),z,mix(top[3],.81+.08*Math.cos(angle*18+v*4)-inward,blend)]
    }
    const bobStart=p.length/3
    panel(50,9,3,1,true,bob)
    // Match the two boundary rows, including normals. Leave the exposed
    // fringe free to turn under, continuing the long locks down the back.
    for(let i=0;i<=50;i++) {
      const j=(55+i)%80
      const normal=radial.fromArray(n,3*(crownStart+162+j))
        .add(surface.fromArray(n,3*(bobStart+8*51+i))).normalize().multiplyScalar(127).toArray()
      for(let k=0;k<3;k++){
        const value=Math.round(normal[k])
        n[3*(crownStart+81+j)+k]=value
        n[3*(bobStart+9*51+i)+k]=value
        if(!j)n[3*(crownStart+81+80)+k]=value
      }
    }
    panel(32,6,3,1,false,(u,v)=>bob(u,v,.15))
    // Turn the front edge of the long locks around the ears to join the
    // inside layer. A loose open edge revealed sky during a head turn.
    for(const side of [0,1])panel(3,8,3,1,side===1,(u,v)=>{
      const q=bob(side,v,.15*u)
      q[2]-=.0045*Math.sin(Math.PI*u)*(1-v)
      return q
    })
    // An inner layer closes the gaps beside the ears. Anchor the ends to
    // the neck as well as the head so the bob settles after a turn.
    panel(24,6,3,1,false,(u,v)=>{
      const angle=mix(1.07,TAU-1.07,u)
      const r=.079+.007*Math.sin(v*3.9)
      return [r*Math.sin(angle),eye-.119+.173*v,centerZ-.091*Math.cos(angle)+.022*(1-v),.58+.11*v]
    })
    for(const sign of [-1,1])for(let j=0;j<2;j++){
      const a=j*.010
      cord([[sign*.022,eye+.092,centerZ-.030],[sign*.071,eye+.064,centerZ-.051+a],
        [sign*.080,eye-.009,centerZ-.047+a],[sign*.083,eye-.044-j*.018,centerZ-.019+a]],
        .006,.91+.10*Math.cos(j),1,3,true,8)
    }
    for(let i=crownStart;i<p.length/3;i++) {
      w[3*i+1]=2
      w[3*i+2]=.69*smooth(.025,.137,eye-p[3*i+1])
    }
  } else if(style===3) {
    // A swept knot at the back with a small off-centre coil and wisps.
    panel(36,12,3,1,true,(u,v)=>{
      const a=u*TAU+.73*v,phi=(v-.5)*Math.PI*.98
      const r=(.061+.003*Math.sin(a*11+v*7))*Math.cos(phi)
      return [.012+.008*v+r*Math.sin(a),eye+.122+.050*Math.sin(phi)+.0019*Math.sin(a*7)*Math.cos(phi)**2,
        centerZ+.064-r*Math.cos(a),.83+.12*Math.sin(a*8+v*6)]
    })
    for(const sign of [-1,1])for(let j=0;j<2;j++){
      const a=j*.003
      cord([[sign*.039,eye+.083,centerZ-.034],[sign*.078,eye+.047,centerZ-.048+a],
        [sign*.080,eye+.005,centerZ-.035+a],[sign*.076,eye-.023-j*.009,centerZ-.029+a]],
        .00185,.91+.07*j,1,3,true,7)
    }
  }
  if(style===2) {
    const front=EYE_Z[style]-.028
    for(const s of [-1,1]) {
      const rim=Array.from({length:19},(_,j):Point=>{
        const a=j*TAU/18, x=.034+.026*Math.cos(a)
        return [s*x,eye-.002+.018*Math.sin(a),front+x*x*2.74]
      })
      cord(rim,.00185,1,SPECS,3,false,28)
      cord([[s*.060,eye+.004,front+.009],[s*.073,eye+.004,front+.018],
        [s*.084,eye+.002,centerZ+.008],[s*.084,eye-.015,centerZ+.03]],.002,.9,SPECS,3,false)
    }
    cord([[-.01,eye+.003,front],[0,eye+.005,front-.003],[.01,eye+.003,front]],.00165,1,SPECS,3,false)
  }
  return {positions:Float32Array.from(p),normals:Int8Array.from(n),weights:Float32Array.from(w),
    cloth:Float32Array.from(c),indices:Uint16Array.from(ids)}
}

const BONES = 16
const FEATURES=HAND+1, GAZE=FEATURES+1, ARM=GAZE+1, DIGITS=ARM+1
const STRIDE = 4*BONES + DIGITS + 1
const PARENTS = [-1,0,1,2,0,4,5,0,7,8,1,10,11,1,13,14]

type Batch = {
  mesh: THREE.InstancedMesh
  slots: THREE.InstancedBufferAttribute
}
interface Body {
  joints: Float32Array
  levels: Batch[]
}

async function loadPeople() {
  const response = await fetch('/street/people.hwc')
  if (!response.ok) throw Error('Commuter models unavailable')
  const raw = await response.arrayBuffer()
  const b = new Uint8Array(raw,0,2)
  if (b[0]===31 && b[1]===139) {
    return new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  }
  return raw
}

const RIG = /* glsl */`
attribute vec3 rigBones;
attribute vec4 garment;
attribute float puppetSlot;
uniform highp sampler2D puppetData;
mat4 streetBone(int col, int row) {
  int i=col*4;
  return mat4(
    texelFetch(puppetData,ivec2(i,row),0), texelFetch(puppetData,ivec2(i+1,row),0),
    texelFetch(puppetData,ivec2(i+2,row),0), texelFetch(puppetData,ivec2(i+3,row),0));
}
// The full hand retains the source skin weights at the root of each digit.
// Work in a mirrored wrist frame, in metres. Apply the distal, middle and
// proximal rotations in that order so the fingertip follows all three joints.
void digitTurn(inout vec2 p,inout vec2 normal2,vec2 pivot,float angle) {
  float s=sin(angle),c=cos(angle);
  mat2 r=mat2(c,s,-s,c);
  p=pivot+r*(p-pivot);
  normal2=r*normal2;
}
void commuterHand(int row,inout vec3 local,inout vec3 skinNormal) {
  vec4 grip=texelFetch(puppetData,ivec2(${4*BONES+HAND},row),0);
  vec4 controls=texelFetch(puppetData,ivec2(${4*BONES+DIGITS},row),0);
  vec4 phone=texelFetch(puppetData,ivec2(72,row),0);
  float signX=sign(local.x);
  float curl=signX>0.?controls.x:controls.y;
  float point=grip.x*step(0.,signX);
  float size=controls.z;
  vec3 side=vec3(signX,-1.,1.);
  vec3 axis=vec3(signX*(phone.x+.019),grip.y,grip.z);
  vec3 q=side*(local-axis)/size,n=skinNormal*side;
  vec3 raw=q,bind=n;
  float d=q.y;
  float code=max(-1.-garment.w,0.);
  float digit=floor(code*.0625);
  float influence=(code-16.*digit)/15.;
  if(digit>.5) {
    float ripple=controls.w*(digit-2.8);
    if(digit<1.5) {
      digitTurn(q.xy,n.xy,vec2(-.0435,.0734),(.15*curl-.068)*smoothstep(.062,.085,d));
      digitTurn(q.yz,n.yz,vec2(.037,-.025),.024+.24*curl+.039*ripple+.39*point);
      digitTurn(q.xy,n.xy,vec2(-.0035,.0372),-.058+.19*curl+.125*point);
    } else {
      // Rest pivots were measured on the hm08 rig. Different palm sizes
      // share the same normalized chains, including the shorter pinky.
      vec2 mcp=digit<2.5?vec2(-.0048,.1043):digit<3.5?vec2(0.,.1032):
        digit<4.5?vec2(0.,.0977):vec2(-.0048,.0882);
      vec2 pip=digit<2.5?vec2(-.0121,.1292):digit<3.5?vec2(-.0118,.1353):
        digit<4.5?vec2(-.0092,.1248):vec2(-.013,.1061);
      vec2 dip=digit<2.5?vec2(-.0233,.1495):digit<3.5?vec2(-.0242,.1606):
        digit<4.5?vec2(-.0201,.1468):vec2(-.0213,.1186);
      float lateral=digit<2.5?-.0265:digit<3.5?0.:digit<4.5?.0196:.038;
      float gather=digit<2.5?.177:digit<3.5?-.117:digit<4.5?-.328:-.484;
      float under=point*step(2.5,digit);
      float index=point*(1.-step(2.5,digit));
      float bend=clamp(curl+.052*(digit-3.)+.047*ripple+.58*under,0.,1.62)*(1.-index);
      digitTurn(q.xy,n.xy,dip,(-.072+.241*bend+.18*under)*smoothstep(dip.y-.009,dip.y+.009,d));
      digitTurn(q.xy,n.xy,pip,(-.14+.525*bend+.41*under)*smoothstep(pip.y-.009,pip.y+.009,d));
      digitTurn(q.xy,n.xy,mcp,-.228+.32*bend+.073*ripple-.059*index+.53*under);
      digitTurn(q.yz,n.yz,vec2(mcp.y,lateral),gather*(.098+.86*curl+.24*index));
    }
    q=mix(raw,q,influence);
    n=mix(bind,n,influence);
  } else if(garment.w>=0.) {
    // Distant hands use a single softly curved silhouette.
    float f=smoothstep(.048,.17,d)*curl*(1.-point);
    q.z*=1.-.43*f;
    q.x-=.027*f;
    q.y-=.024*f*f;
  }
  local=axis+q*side*size;
  if(grip.w>0.) {
    float chosen=texelFetch(puppetData,ivec2(70,row),0).w<-.1?-1.:1.;
    if(signX==chosen) {
      // The four pads meet the back of the case. Transport their normals
      // around its rounded edge with the same rotation as their positions.
      float thumb=smoothstep(.024,.052,-raw.z)*(1.-smoothstep(.081,.111,d));
      if(digit==1.)thumb=mix(thumb,1.,influence);
      if(digit>1.)thumb*=1.-influence;
      float turn=smoothstep(.072,.114,d);
      float reach=clamp((d-.104)/.085,0.,1.);
      float restX=-.015-.403*(d-.10);
      float pad=clamp((raw.x-restX)*.76,-.006,.008);
      vec3 bent=vec3(.021+.004*turn-.048*reach+pad*(1.-turn),
        .084-.74*raw.z-.006*reach,.028+.032*turn+pad*turn);
      vec3 palm=vec3(.96*raw.x,.93*d-.18*raw.z,.020+.48*(raw.z-.54*raw.x)+.024*thumb);
      // Bring the pad into contact with the glass at the distal joint.
      float contact=thumb*smoothstep(.028,.057,-raw.x);
      palm.x+=.004*contact;
      palm.y+=.011*contact*controls.w;
      palm.z+=.0064*contact;
      float wrap=smoothstep(.049,.096,d)*(1.-thumb);
      vec3 opposed=mix(palm,bent,wrap);
      local=mix(local,axis+side*opposed,grip.w*smoothstep(.008,.059,d));
      vec3 normalPad=vec3(bind.x,-bind.z,bind.y);
      vec2 ignored=vec2(0.);
      digitTurn(ignored,normalPad.xz,vec2(0.),turn*1.5707963);
      n=mix(n,normalPad,wrap*grip.w);
    }
  }
  skinNormal=n*side*inversesqrt(max(.001,dot(n,n)));
}
`
const WARDROBE = /* glsl */`
varying vec3 vAttire;
varying vec3 vTailor;
varying float vGarment;
varying vec3 vStyle;
uniform highp sampler2D puppetData;
vec3 garmentColor(int slot) {
  return texelFetch(puppetData,ivec2(64+slot,int(vStyle.x+.5)),0).rgb;
}
float commuterNoise(vec2 p) {
  vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1137,.1379));
  q+=dot(q,q.yzx+19.19);
  return fract((q.x+q.y)*q.z);
}
vec3 linearDye(vec3 c) { return c*(c*(c*.305306011+.682171111)+.012522878); }
vec4 portrait(int slot) { return texelFetch(puppetData,ivec2(64+slot,int(vStyle.x+.5)),0); }
float bell(float x) {return exp(-x*x);}
float portraitSpot(vec2 q) {return exp(-dot(q,q));}
// The eyebrow and the small crease above the eye sit on the actual brow
// ridge. They remain attached when the brow lifts or the lid closes.
float browHair(float x,float y,float arch,float seed,float fine) {
  float u=clamp((x-.009)*21.3,0.,1.);
  float profile=smoothstep(0.,.13,u)*(1.-smoothstep(.78,1.,u));
  float center=.014+arch*(.76+.27*u)+.0054*sin(3.22*u)-.0026*u;
  float thickness=(.0038-.0023*u)*(.82+.32*seed);
  float strand=commuterNoise(floor(vec2(x*1310.-y*600.,y*414.)+seed*51.));
  float edge=abs(y-center)+fine*(strand-.5)*.0017;
  return profile*(1.-smoothstep(.1*thickness,thickness+.0012,edge))*(.85+.26*fine*(strand-.45));
}
${PORTRAIT}
float lipRecess=0.;
float tactileHeight=0.;
float nailPlate=0.;
float fingertip=0.;
float cornealWindow=0.;
// The source hand UVs have separate palm and dorsal islands. Mirror a left
// hand back onto the right-hand registration, preserving the original skin
// parameterization as the individual knuckles flex.
vec3 handSurface(vec3 original,vec3 base,vec3 p,float pixel) {
  float visibility=1.-smoothstep(.0024,.006,pixel);
  if(visibility<.001||vStyle.y<0.)return original;
  vec2 uv=1000.*vStyle.yz;
  if(p.x<0.)uv=vec2(1124.41-uv.x,uv.y+.469);
  vec4 wrist=portrait(${HAND});
  float size=portrait(${DIGITS}).z;
  float d=1000.*(wrist.y-p.y)/size;
  float z=1000.*(p.z-wrist.z)/size;
  float fine=1.-smoothstep(.00043,.0021,pixel);
  float palm=smoothstep(91.,112.,uv.y)*(1.-smoothstep(450.,462.,uv.x));
  float age=portrait(${FEATURES}).z;
  float aa=clamp(pixel*411.,.16,1.24);
  float grain=commuterNoise(floor(uv*3.3))-.5;
  float speck=commuterNoise(floor(uv*.84))-.5;
  float blush=0.,fold=0.,nailTip=0.,cuticle=0.;
  if(palm>.01) {
    // Two transverse flexion lines and the arc around the thumb mound.
    float x=uv.y-139.,y=437.-uv.x-.17*x;
    float a=y-(12.+.225*x+.006*x*x)+.28*sin(.43*x);
    float b=y-(3.3+.42*x)+.18*sin(.7*x+.5);
    float c=x-.027*(y+6.)*(y+6.)-.8+.19*sin(.64*y);
    float first=bell(a/(.33+aa))*bell((x+6.)/14.5);
    float second=bell(b/(.27+aa))*bell((x-.5)/14.4);
    float third=bell(c/(.31+aa))*bell((y+2.8)/13.);
    float fork=bell((b+.16*x+2.3)/(.19+aa))*bell((x+8.)/7.);
    float radial=bell((x+5.+.21*y-.41*sin(.27*y))/(.19+aa))*bell((y-2.)/10.);
    float lines=first+second+.9*third+.52*fork+.41*radial;
    fold+=palm*lines*(.8+.34*age+.29*speck)*(.6+.4*fine);
    blush+=palm*(.63*bell((y-12.)/7.)+.47*portraitSpot(vec2((x-9.)/9.,(y+6.)/11.)));
    tactileHeight-=.00032*lines*palm;
  }
  // Joint distances measured on the normalized adult hand. The fine pair
  // of flexion creases blurs into a narrow red band at ordinary distances.
  float t=d-100.;
  bool thumb=z<-39.&&d<112.;
  vec3 joints=thumb?vec3(47.,73.,99.):z< -12.?vec3(104.,129.,149.):
    z<11.+.12*t?vec3(103.,135.,160.):z<29.+.345*t?vec3(98.,125.,147.):vec3(88.,106.,119.);
  float digit=smoothstep(joints.x-12.,joints.x+1.,d);
  float lines=min(abs(d-joints.y),abs(d-joints.z))+.34*sin(z*.74);
  float valleys=bell(lines/(.78+1.7*aa))+.49*bell((lines-2.1)/(.57+1.4*aa));
  float root=bell((d-joints.x)/(1.25+1.8*aa));
  fold+=.8*digit*valleys+.51*root;
  blush+=.54*digit*bell(lines/4.)+.41*bell((d-joints.x)/6.);
  tactileHeight-=.00024*digit*valleys;
  fingertip=smoothstep(joints.z+3.,joints.z+13.,d);
  // Oriented nail beds on the UV islands. A lighter free edge, cuticle
  // and longitudinal sheen sit on the actual curved nail geometry.
  if(uv.y<91.&&uv.x>398.&&uv.x<541.) {
    vec2 center,axis,scale;
    if(uv.x>513.) {
      center=vec2(528.3,58.6);axis=vec2(-.51,.86);scale=vec2(3.60,4.6);
    } else if(uv.x>478.) {
      center=vec2(499.2,19.0);axis=vec2(-.303,.953);scale=vec2(2.94,4.31);
    } else if(uv.x>431.) {
      center=vec2(446.4,17.2);axis=vec2(.356,.934);scale=vec2(3.14,4.38);
    } else if(uv.y<68.) {
      center=vec2(415.0,46.8);axis=vec2(.790,.613);scale=vec2(2.72,4.02);
    } else {
      center=vec2(410.6,82.3);axis=vec2(.957,.29);scale=vec2(2.35,3.48);
    }
    vec2 uvN=vec2(dot(uv-center,vec2(axis.y,-axis.x)),dot(uv-center,axis))/scale;
    float distanceToEdge=length(max(abs(uvN)-vec2(.29,.35),vec2(0.)))-.686;
    float blur=.039+.31*aa;
    nailPlate=1.-smoothstep(-blur,blur,distanceToEdge);
    cuticle=bell(distanceToEdge/(.096+blur))*.59;
    nailTip=nailPlate*(1.-smoothstep(-.91-blur,-.8+blur,uvN.y-.23*uvN.x*uvN.x));
    tactileHeight+=.00048*nailPlate-.00032*cuticle;
  }
  float papillae=sin(uv.x*18.+10.*sin(.37*uv.y+.061*uv.x));
  float textureDetail=.098*grain+.049*speck+.014*papillae;
  tactileHeight+=.00016*fine*textureDetail;
  vec3 dye=mix(original,base,.47);
  dye=mix(dye,vec3(.572,.302,.213),.16*palm);
  dye*=1.+(.18*blush+.12*fingertip)*vec3(.54,-.35,-.26)+fine*textureDetail;
  dye*=1.-.205*fold-.26*cuticle;
  vec3 nail=mix(dye,vec3(.641,.321,.249),.29);
  dye=mix(dye,nail,nailPlate);
  dye=mix(dye,vec3(.73,.59,.45),.57*nailTip);
  return mix(original,dye,visibility);
}
vec3 skin(vec3 original) {
  vec3 p=vTailor;
  float pixel=max(fwidth(p.y),fwidth(p.x));
  float fine=1.-smoothstep(.00065,.0034,pixel);
  vec3 base=linearDye(garmentColor(0));
  if(p.y<1.1)return handSurface(original,base,p,pixel);
  if(p.y<1.52)return mix(original,base,.39);
  vec4 id=portrait(${FEATURES});
  float eye=portrait(3).w,mouth=portrait(4).w;
  float x=abs(p.x),y=p.y-eye;
  float style=garmentColor(9).x;
  float male=1.-step(.5,mod(style,2.));
  float age=.58*id.z+.42*step(1.5,style)*male;
  float front=1.-smoothstep(-.069,-.033,p.z);
  // The old vertex colours include strong shadows and some misaligned lip
  // pigment. Keep the source occlusion on the neck, adding softer facial AO.
  vec3 c=mix(original,base,.82*smoothstep(1.54,1.61,p.y));
  float ear=smoothstep(.062,.079,abs(p.x))*bell((y+.02)/.034);
  float helix=portraitSpot(vec2((p.z-(style<.5?-.029:style<1.5?-.011:style<2.5?-.037:0.))/.009,(y+.017)/.016));
  float hairline=smoothstep(.013,.059,y);
  float chin=portraitSpot(vec2((y+.106)/.023,(p.z+.066)/.068));
  c*=1.+ear*(vec3(.128,-.035,-.066)-.44*helix)-.165*hairline-.20*chin;
  vec2 uv=vec2(.109*atan(p.x,-p.z-.016),p.y+id.y*.13);
  float pore=commuterNoise(floor(uv*1260.));
  float mottling=commuterNoise(floor(uv*345.));
  vec2 cell=uv*517.,centered=fract(cell)-.5;
  float freckles=smoothstep(.941,.991,commuterNoise(floor(cell)))*portraitSpot(centered/.35);
  c*=1.+fine*((pore-.50)*.121+(mottling-.50)*.046);
  float near=1.-smoothstep(.004,.012,pixel);
  if(front<.005||near<.01)return c;
  float dx=x-id.x;
  float socket=portraitSpot(vec2(dx/.022,(y-.004)/.015));
  float brow=portraitSpot(vec2(dx/.024,(y-.015)/.009));
  float blush=portraitSpot(vec2((x-.043)/.022,(y+.025)/.019));
  float arch=clamp((x-id.x)/.014,-1.,1.);
  float arc=sqrt(max(0.,1.-arch*arch));
  float bag=bell((y+.005+.005*arc-.0016*arch)/.0035)*arc;
  float crease=bell((y-.004-.0043*arc-.001*arch)/.0014)*arc;
  float topLid=bell((y+.001-.004*arc-.0015*arch)/.00145)*arc;
  float nostril=portraitSpot(vec2((x-.008)/.0042,(y+.036)/.0028));
  float browShape=browHair(x,y,(id.w-.48)*.005+.0015*(1.-male),id.z,fine);
  vec3 melanin=linearDye(garmentColor(1))*.57+base*.032;
  float crow=bell((x-.053)/.008)*bell((y+.006)/.007)*age;
  c*=1.+front*(vec3(.087,-.043,-.043)*blush+.048*brow-.178*socket
      -.09*bag-.14*crease-.47*topLid-.49*nostril
      -.13*crow*(.6+.4*sin(y*1490.+x*469.))
      -.43*blush*fine*freckles*smoothstep(.18,.89,id.y));
  c=mix(c,melanin,browShape*front*near);
  float lip=p.y-mouth-.0032*smoothstep(.003,.024,x);
  float cupid=.0019*bell((x-.006)/.0045);
  float ends=1.-smoothstep(.012,.0275,x);
  float thickness=(lip>0.?.0046+cupid:.0067)*(.67+.33*ends);
  float lipstick=ends*(1.-smoothstep(.37*thickness,thickness+.002,abs(lip)));
  float split=bell(lip/.0021)*(1.-smoothstep(.017,.027,x));
  float dimple=portraitSpot(vec2((x-.023)/.0037,(lip+.001)/.003));
  float philtrum=portraitSpot(vec2(x/.0038,(lip-.012)/.0062));
  float fold=bell((x-.015+.46*(p.y-mouth-.022))/.0038)*bell((p.y-mouth-.014)/.018);
  float under=portraitSpot(vec2(x/.015,(lip+.010)/.0036));
  c*=1.+front*(lipstick*vec3(-.067,-.333,-.255)-.55*split
      -.27*dimple-.065*philtrum-.17*fold*age-.112*under);
  float beard=male*smoothstep(.29,.84,id.y)*smoothstep(1.56,1.59,p.y);
  float beardLine=mouth+.011+.022*smoothstep(.025,.067,x);
  float cheeks=1.-smoothstep(beardLine-.006,beardLine+.011,p.y);
  float upperLip=portraitSpot(vec2(x/.018,(lip-.010)/.004));
  float stubble=max(cheeks,upperLip)*(1.-lipstick)*beard;
  c*=1.-front*stubble*(.16+.17*fine*smoothstep(.55,.91,pore));
  vec3 detail=skinDetail(c,base,p,id,eye,mouth,style,pixel);
  // Darken the inward-facing lip margin where diffuse light cannot reach.
  float plane=(style<.5?-.145:style<1.5?-.123:style<2.5?-.149:-.125)+19.*x*x;
  float inset=smoothstep(.0004,.004,p.z-plane);
  float inner=1.-smoothstep(.00012,.00155,abs(lip));
  float corner=bell((x-.0225)/.0032)*bell((lip+.0012)/.0020);
  lipRecess=front*(1.-smoothstep(.023,.027,x))*max(.98*corner,max(inner,inset*bell(lip/.0027)));
  return max(detail,vec3(.0003));
}

// Sclera, limbal ring, radial iris fibres and pupil all use the same sphere.
// Local coordinates keep the iris centred behind the lids during a blink.
vec3 cornea(out float highlight) {
  vec4 id=portrait(${FEATURES}),gaze=portrait(${GAZE});
  float eye=portrait(3).w;
  float dir=sign(vTailor.x);
  vec2 uv=vec2(vTailor.x-dir*id.x,vTailor.y-eye)-gaze.xy+vec2(dir*gaze.z,0.);
  float r=length(uv),aa=clamp(fwidth(r),.00012,.002);
  float lid=smoothstep(-.0026,.0031,vTailor.y-eye);
  float corner=smoothstep(.0049,.0122,abs(vTailor.x-dir*id.x));
  float radius=.00534+.00027*(id.w-.5);
  float theta=atan(uv.y,uv.x);
  float strands=(.08*sin(theta*37.+628.*r)+.13*sin(61.*theta-1241.*r))*(1.-smoothstep(.00015,.0012,aa));
  vec3 iris=mix(vec3(.045,.022,.010),vec3(.168,.082,.03),id.z);
  if(id.w>.78)iris=mix(vec3(.049,.102,.103),vec3(.104,.173,.22),id.y);
  iris*=.68+.39*bell((r-.0035)/.00155)+strands;
  iris=mix(iris,vec3(.008,.006,.005),smoothstep(.0041,radius,r));
  iris=mix(vec3(.0034,.0027,.0026),iris,smoothstep(.0021-aa,.0021+aa,r));
  float center=1.-smoothstep(radius-aa,radius+aa,r);
  vec3 white=vec3(.335,.291,.257)*(.78+.22*bell(uv.x/.007));
  highlight=(1.-.61*lid)*(1.-.7*corner);
  // A small sky patch lies on the wet surface in front of the pupil.
  // Its position follows only part of the rotation of the iris beneath it.
  vec2 patchUV=uv+.42*gaze.xy;
  cornealWindow=portraitSpot((patchUV-vec2(-.00172,.00134))/vec2(.00047+.32*aa,.00063+.24*aa))
    +.28*portraitSpot((patchUV-vec2(.0022,.00146))/(.00033+.31*aa));
  return mix(white,iris,center)*(1.-.56*lid)*(1.-.43*corner);
}
vec3 groom(vec3 c) {
  vec3 q=vTailor;
  float style=garmentColor(9).x;
  float eye=texelFetch(puppetData,ivec2(67,int(vStyle.x+.5)),0).a;
  if(q.y<eye+.029&&abs(q.x)<.058&&q.z<-.05)return c;
  return combDye(c,q,style,eye);
}

vec3 handset() {
  vec3 q=vTailor;
  float aa=clamp(fwidth(q.x)+fwidth(q.y),.0003,.004);
  vec2 rect=abs(q.xy)-vec2(.029,.066);
  float edge=length(max(vec2(0.),rect))+min(0.,max(rect.x,rect.y));
  vec3 metal=mix(vec3(.084,.093,.109),vec3(.15,.12,.084),portrait(${FEATURES}).y);
  vec3 shell=mix(vec3(.029,.036,.051),metal,smoothstep(.004-aa,.006+aa,edge));
  if(q.z<0.)return mix(vec3(.017,.035,.052),metal,smoothstep(.001-aa,.003+aa,edge));
  vec2 lens=q.xy-vec2(.023,-.053);
  float ring=length(vec2(lens.x,abs(lens.y)-.009));
  float glass=1.-smoothstep(.005-aa,.005+aa,ring);
  float bevel=1.-smoothstep(.007-aa,.007+aa,ring);
  float flash=1.-smoothstep(.002-aa,.002+aa,length(lens-vec2(-.012,-.007)));
  shell=mix(shell,metal*1.6,bevel);
  shell=mix(shell,vec3(.006,.012,.021)+.15*bell((ring-.0037)/.0008),glass);
  return mix(shell,vec3(.68,.64,.57),flash);
}

// Chambered folds, welt pockets, stitching and ribbed hems use rest-space
// distances in metres. Surface height follows the skinned fabric through
// shoulder turns and reaches without an additional texture or draw call.
float clothBand(float d,float radius,float blur) {
  return 1.-smoothstep(max(0.,radius-blur),radius+blur,abs(d));
}
vec3 outfit(out float relief,bool detailed) {
  vec3 q=vTailor, c=garmentColor(4);
  vec4 details=portrait(9);
  float style=details.r;
  vec3 person=garmentColor(${PATTERN});
  float hem=details.g+(style>.5 && style<1.5?-.071:-.019);
  float x=abs(q.x), y=q.y;
  float arm=vStyle.z;
  bool leg=y<hem && arm<.35;
  if(leg)c=garmentColor(y<.133?2:3);
  relief=0.;
  float shade=vStyle.y;
  if(!detailed)return linearDye(c*shade);
  float aa=clamp(.45*(fwidth(q.x)+fwidth(y)+.42*fwidth(q.z)),.00012,.012);
  float close=1.-smoothstep(.003,.012,aa);
  float fine=1.-smoothstep(.00074,.0036,aa);
  vec2 textile=vec2(q.x+.63*q.z,y-.14*q.z);
  float yarn=commuterNoise(floor(textile*724.))-.5;
  float twill=sin((textile.x-textile.y)*1880.)*fine;
  float fabric=fine*(.105*yarn+.017*twill)+.019*sin(y*81.+q.x*18.)*cos(q.z*42.-y*54.);
  relief=fine*(.000083*yarn+.000024*twill);
  float lower=leg?.55:mix(hem+.09,1.19,arm);
  float crease=bell((y-lower)/.113);
  float bunch=crease+(leg?bell((y-.178)/.067):0.);
  float bias=arm*(1.24*sin(y*16.+x*19.)+q.z*33.);
  float ripple=.57*sin(y*113.+x*27.+q.z*22.+bias)+.28*sin(y*162.-q.z*22.-x*23.)+.15*cos(y*87.-q.x*17.+q.z*38.);
  relief+=close*ripple*(.00029+.0011*bunch);
  c*=1.+fabric+close*ripple*(.008+.031*bunch);
  if(leg && y<.133) {
    float rim=1.-smoothstep(.026-aa,.026+aa,y);
    c=mix(c,vec3(.63,.61,.56),rim);
    float lace=clothBand((fract(y*48.)-.5)*.0208,.002,aa+.001);
    if (q.z<-.062 && q.z>-.12 && y>.07)c=mix(c,vec3(.71,.69,.66),lace*.63);
    c*=1.-.16*clothBand(y-.012,.0017,aa);
    relief+=.0012*lace*close;
  } else if(leg) {
    float side=abs(q.z-.018+.013*(y-.64));
    float outer=clothBand(side,.004,aa+.001);
    float worn=bell((q.z+.069)/.037)*bell((y-.51)/.134);
    c*=1.-.14*outer+.051*worn-.19*clothBand(y-.163,.006,aa);
    c+=.042*close*clothBand(side-.0048,.00085,aa);
    relief+=close*(.0012*outer+.0015*bell((y-.151)/.007));
  } else {
    float cuff=clothBand(y-details.b-.039,.025,.004+aa)*step(.42,arm);
    float cuffEdge=clothBand(y-details.b-.068,.002,.001+aa)*step(.42,arm);
    c*=1.-.171*cuff-.115*cuffEdge+.048*sin((q.x+q.z)*1003.)*fine*cuff;
    relief+=.0011*close*(cuffEdge+cuff);
    // The curved shoulder yoke continues around to the sleeve cap.
    float yoke=y-1.379-.056*smoothstep(.076,.231,x)-.18*q.z;
    if(person.r<.22) {
      float rows=fract(y*9.3+.08*cos(q.x*15.)+.12*q.z)-.5;
      float quilt=clothBand(rows,.023,.024+aa*8.);
      c*=1.-.019*cos(6.283185*rows)-.119*quilt*close;
      relief-=close*(.0021*quilt+.0027*cos(6.283185*rows));
    } else if(person.r<.43) {
      vec2 grid=vec2(q.x+q.z*.74,y+.014*sin(q.x*14.)-.02*q.z)*vec2(14.,15.);
      vec2 plaid=abs(fract(grid)-.5);
      float thread=clothBand(min(plaid.x,plaid.y)-.216,.016,aa*14.+.01);
      float warp=clothBand(plaid.x,.104,aa*14.+.013)+clothBand(plaid.y,.104,aa*14.+.013);
      c*=1.-.087*warp*close;
      c=mix(c,garmentColor(5),.149*thread*close);
    } else if(person.r<.58) {
      vec3 dye=mix(c,garmentColor(5),.255);
      c=mix(c,dye,smoothstep(-.004,.004,yoke));
      c*=1.-.117*clothBand(yoke,.002,.002+aa);
      relief+=close*.0013*bell((yoke+.004)/.004);
    }
    float raglan=x-.159+.48*(y-1.411)-.20*q.z;
    float thread=clothBand(abs(raglan)-.0034,.00065,aa);
    float seam=clothBand(raglan,.0033,.002+aa)*smoothstep(1.289,1.413,y);
    c*=1.+close*(.059*thread*smoothstep(1.304,1.395,y)-.145*seam);
    relief+=close*.0014*seam;
    float socket=arm*bell((x-.186)/.066)*bell((y-1.342)/.086);
    float bend=arm*bell((y-1.187)/.096);
    float foldLine=y-1.18+q.z*.39-.38*(x-.25)+.012*sin(38.*q.z+13.*x);
    float compression=bell(foldLine/.0092)+.64*bell((foldLine+.033+.29*q.z)/.012);
    c*=1.-.175*socket-.113*compression*bend*close;
    relief-=close*.0024*bend*compression;
    if(q.z<-.018 && arm<.57) {
      // Shirt, turned lapel and a bound button edge share the same opening.
      float front=smoothstep(.018,.065,-q.z)*(1.-smoothstep(.22,.57,arm));
      float opening=style<.5?.003:style<1.5?.024:style<2.5?.003:.031;
      float fold=smoothstep(1.313,1.559,y);
      float edge=opening+fold*(.085-opening);
      float distance=x-edge;
      float facing=smoothstep(-.002-aa,.002+aa,distance);
      float rim=clothBand(distance-.005,.004,aa+.0012)*close;
      float turn=clothBand(distance-.016,.014,.004+aa)*close;
      float stitch=clothBand(distance-.01,.00086,.00062+aa)*close;
      float zipper=clothBand(distance-.002,.0019,aa+.0008)*(1.-fold);
      float knit=sin(q.x*1381.+q.z*214.+.68*sin(q.y*57.+q.x*26.))*fine;
      float shadow=smoothstep(1.381,1.536,y)*(1.-smoothstep(.033,.097,x));
      vec3 shirt=garmentColor(5)*(.969+.049*knit+fabric-.205*shadow);
      if(style>1.5 && style<2.5) {
        float stripe=abs(fract((q.x+y*.067+q.z*.54)*35.)-.5);
        c*=1.-.069*clothBand(stripe,.051,.027+aa*31.)*close;
      }
      float unbuttoned=step(.015,opening);
      vec3 jacket=c*(1.-.046*turn-.094*rim+.095*stitch);
      jacket=mix(jacket,vec3(.51,.48,.44),zipper*(.39+.21*fine*sin(1458.*y))*(1.-unbuttoned));
      float buttonRadius=length(vec2(distance-.016,(fract(y*9.)-.5)/9.));
      float button=clothBand(buttonRadius,.0067,aa+.0006)*unbuttoned*step(0.,q.x)*(1.-fold);
      jacket=mix(jacket,mix(c,vec3(.21,.17,.14),.51),button);
      jacket+=.11*button*clothBand(buttonRadius-.005,.0008,aa);
      vec3 cloth=mix(shirt,jacket,facing);
      c=mix(c,cloth*(1.-.17*close*bell((distance+.0009)/.0039)),front);
      relief+=front*close*(.0025*facing+.0016*turn+.0022*rim+.0018*button+.00012*knit*(1.-facing));
      // Inset welt and raised lower edge use a soft stop at each bar tack.
      float pocket=y-hem-.162+(x-.119)*.72;
      float reach=clothBand(x-.116,.039,.004+aa)*front*close;
      c*=1.+reach*(.058*clothBand(pocket+.009,.005,.003+aa)-.37*clothBand(pocket,.0029,aa+.002));
      relief+=reach*(.0027*bell((pocket+.009)/.005)-.0019*bell(pocket/.003));
    }
    if(arm<.3) c*=1.-.135*clothBand(y-hem-.007,.006,aa+.002);
    float throat=abs(q.z-.012);
    float collar=y-1.534-.13*q.z+.34*x;
    float neck=smoothstep(-.004,.007,collar)*(1.-smoothstep(.068,.088,x))*(1.-smoothstep(.071,.122,throat));
    float roll=clothBand(collar,.004,.003+aa)*neck;
    c=mix(c,garmentColor(5)*(.87+.036*fine*sin((q.x+q.z)*1060.)+fabric),neck);
    c*=1.-.119*roll;
    relief+=.0014*roll;
  }
  if (arm<.35 && q.z<-.024 && y>.776 && y<1.432 && details.w>.5) {
    float neck=abs(x-.094);
    float bib=step(x,.172)*step(y,1.347);
    float strap=step(neck,.014);
    c=mix(c,vec3(.13,.17,.17),max(bib,strap));
    if(x<.079&&abs(y-1.246)<.024)c=vec3(.63,.29,.17);
  }
  return linearDye(c*shade);
}
`
function rigProgram(mat: THREE.Material, palette: THREE.DataTexture, depth: boolean) {
  mat.customProgramCacheKey = () => depth ? 'commuter-depth-v5' : 'commuter-v6'
  mat.onBeforeCompile = shader => {
    if (!depth) {
      streetLight(shader,true)
      Object.assign(shader.uniforms,portraitMaps())
    }
    shader.uniforms.puppetData = {value:palette}
    shader.vertexShader = RIG + (depth?'':'varying vec3 vAttire; varying vec3 vTailor; varying float vGarment; varying vec3 vStyle;\n') +
      shader.vertexShader.replace('void main() {', /* glsl */`
        void main() {
          int row = int(puppetSlot);
          vec3 restVertex=position,skinNormal=normal;
          if(garment.x<.5 && position.y<1.072)commuterHand(row,restVertex,skinNormal);
          mat4 pose = streetBone(int(rigBones.x),row)*(1.-rigBones.z) + streetBone(int(rigBones.y),row)*rigBones.z;
          float joint=max(rigBones.x,rigBones.y);
          if(joint>9.5&&rigBones.z>.002) {
            // A weighted matrix shrinks a cylinder when its two bones
            // rotate away from one another. Approximate its polar rotation
            // about the joint, preserving sleeve volume on the bent arm.
            vec4 arm=texelFetch(puppetData,ivec2(${4*BONES+ARM},row),0);
            vec3 wrist=texelFetch(puppetData,ivec2(72,row),0).xyz+vec3(.019,.089,-.025);
            float part=mod(joint-10.,3.);
            vec3 pivot=part<.5?vec3(arm.xy,wrist.z):part<1.5?vec3(arm.zw,wrist.z):wrist;
            if(joint>12.5)pivot.x=-pivot.x;
            mat3 r=mat3(pose);
            mat3 error=mat3(1.)-transpose(r)*r;
            mat3 delta=r*(.5*error+.375*error*error)*(part<.5?.63:.89);
            pose[3].xyz-=delta*pivot;
            pose[0].xyz+=delta[0];
            pose[1].xyz+=delta[1];
            pose[2].xyz+=delta[2];
          }
          float handsetOffset=0.;
          if(garment.x>7.5 && garment.x<8.5) {
            handsetOffset=texelFetch(puppetData,ivec2(70,row),0).w;
            if(handsetOffset<-.1)pose=streetBone(15,row);
          }
          vec4 wardrobe = texelFetch(puppetData,ivec2(64+int(garment.x),row),0);
          ${depth?'':`
          vec3 s = garment.yzw * wardrobe.rgb;
          bool fullSkin=garment.x<.5 && garment.w<0.;
          if(fullSkin)s=wardrobe.rgb*(position.y<1.50?.87:.98);
          vAttire = s*(s*(s*.305306011+.682171111)+.012522878);
          vTailor = position;
          if(garment.x>7.5&&garment.x<8.5)vTailor-=wardrobe.rgb;
          vGarment = garment.x;
          vStyle = vec3(puppetSlot, garment.y, mix(step(9.5,rigBones.x),step(9.5,rigBones.y),rigBones.z));
          if(garment.x<.5)vStyle.yz=fullSkin?garment.yz:vec2(-1.);
          `}
        `)
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = mat3(pose)*skinNormal;')
        .replace('#include <begin_vertex>', /* glsl */`
          vec3 local=restVertex;
          if(garment.x>7.5 && garment.x<8.5) {
            local.x+=handsetOffset;
            local.z+=.022;
          }
          if(garment.x>.5&&garment.x<1.5&&local.y<1.66) {
            float breeze=texelFetch(puppetData,ivec2(71,row),0).w;
            float curl=(1.-smoothstep(1.548,1.659,local.y))*breeze;
            local.x+=.0045*curl;
            local.z+=.0029*curl*sign(local.x);
          }
          if(garment.x>3.5&&garment.x<4.5 && local.y>1.12 && local.y<1.54) {
            float breath=texelFetch(puppetData,ivec2(69,row),0).w;
            float chest=(1.-smoothstep(.11,.21,abs(local.x)))*(1.-smoothstep(.044,.185,abs(local.y-1.344)));
            local.z+=.021*local.z*chest*breath;
            local.y+=.0017*chest*breath;
          }
          if((garment.x<.5||abs(garment.x-6.)<.5) && local.y>1.55 && abs(local.x)<.087) {
            float eyeY=texelFetch(puppetData,ivec2(67,row),0).w;
            float mouthY=texelFetch(puppetData,ivec2(68,row),0).w;
            float blink=texelFetch(puppetData,ivec2(64,row),0).w;
            float talk=texelFetch(puppetData,ivec2(65,row),0).w;
            float smile=texelFetch(puppetData,ivec2(66,row),0).w;
            vec4 id=texelFetch(puppetData,ivec2(${4*BONES+FEATURES},row),0);
            vec4 focus=texelFetch(puppetData,ivec2(${4*BONES+GAZE},row),0);
            float ax=abs(local.x),dy=local.y-eyeY;
            float front=1.-smoothstep(-.067,-.035,local.z);
            float eyes=1.-smoothstep(.010,.022,abs(ax-id.x));
            float lid=(1.-smoothstep(.009,.018,abs(dy)))*eyes*front;
            // Vary jaw breadth, cheekbone height and nose projection while
            // preserving the fitted eyewear and the contact with the collar.
            float jaw=smoothstep(1.551,1.607,local.y)*(1.-smoothstep(-.067,-.016,dy));
            local.x+=local.x*(id.y-.5)*.171*jaw;
            float cheek=(1.-smoothstep(.011,.033,abs(ax-.043)))*(1.-smoothstep(.004,.026,abs(dy+.027)));
            local.z-=front*(id.z-.5)*.009*cheek;
            float nose=(1.-smoothstep(.004,.018,ax))*(1.-smoothstep(.006,.022,abs(dy+.03)));
            local.z-=front*(id.w-.5)*.011*nose;
            local.y+=focus.w*eyes*front*(1.-smoothstep(.005,.017,abs(dy-.017)));
            local.y+=smile*front*(.0028*cheek+.0013*lid*(1.-smoothstep(-.002,.002,dy)));
            if (lid>.01) {
              if(garment.x<.5) {
                local.y+=.00031*lid-.00102*lid*smoothstep(-.001,.002,dy);
                local.y-=blink*lid*(dy+.002);
                local.z-=.0012*blink*lid;
              } else {
                local.y-=blink*(dy+.002);
                local.z+=.005*blink;

              }
            }
            float corner=smoothstep(.003,.024,ax);
            float border=local.y-mouthY-.0032*corner;
            float lip=(1.-smoothstep(.009,.032,abs(border)))*(1.-smoothstep(.024,.042,ax))*front;
            // Carry the lower jaw and chin together. The cheeks rise
            // with an asymmetric smile, narrowing the lower lid slightly.
            float mandible=front*smoothstep(1.548,1.588,local.y)*(1.-smoothstep(-.003,.001,border));
            local.y+=lip*(smile*(.0027+sign(local.x)*.00076)-.0017)*corner;
            local.y-=mandible*talk*.0065;
            local.z+=mandible*talk*.0029;
            local.x+=lip*local.x*(.14*smile-.049*talk);
          }
          vec3 transformed = (pose*vec4(local,1.)).xyz;
          if (garment.x > 7.5 && wardrobe.w < .5) transformed = vec3(0.,1.,0.);
        `)
    if (!depth) {
      shader.fragmentShader = WARDROBE + shader.fragmentShader.replace('#include <map_fragment>',`
        float eyeHighlight=0.,relief=0.;
        bool closeView=dot(vViewPosition,vViewPosition)<324.;
        vec3 attire=vAttire;
        if(vGarment<.5&&closeView)attire=skin(attire);
        else if(vGarment<1.5&&closeView)attire=groom(attire);
        else if(vGarment>3.5&&vGarment<4.5)attire=outfit(relief,closeView);
        else if(vGarment>4.5&&vGarment<5.5) {
          float x=abs(vTailor.x);
          float y=vTailor.y-portrait(4).w-.0032*smoothstep(.003,.024,x);
          float speak=portrait(1).w;
          float enamel=smoothstep(-.0033,-.0026,y)*(1.-smoothstep(.014,.019,x));
          attire=mix(vec3(.009,.0018,.0013),vec3(.262,.224,.196),enamel*smoothstep(.31,.86,speak));
        }
        else if(vGarment>5.5&&vGarment<6.5&&closeView)attire=cornea(eyeHighlight);
        else if(vGarment>7.5&&vGarment<8.5)attire=handset();
        else if(vGarment>6.5&&vGarment<7.5){
          float stitch=commuterNoise(floor(vec2(vTailor.x+vTailor.z,vTailor.y)*804.))-.5;
          float rib=sin(129.*atan(vTailor.x,vTailor.z)+18.*vTailor.y);
          float nap=(1.-smoothstep(.0007,.003,fwidth(vTailor.x)))*(.043*rib+.12*stitch);
          vec3 trim=garmentColor(5)*(.911+nap);
          attire=linearDye(trim)*vStyle.y;
        }
        diffuseColor.rgb *= attire;
        if(abs(vGarment-${SCARF}.)<.5){
          float visibility=1.-smoothstep(.001,.009,fwidth(vTailor.y));
          float around=atan(vTailor.x,vTailor.z);
          float fall=vTailor.y-.018*sin(around*2.+.9)+.011*cos(around*3.);
          float rib=sin(around*118.+42.*fall)*.092*visibility;
          float stripe=clothBand(fract(fall*17.)-.5,.092,.028);
          float stitch=commuterNoise(floor(vec2(around*77.,fall*578.)))-.5;
          diffuseColor.rgb*=1.+rib-.168*stripe+.17*visibility*stitch;
        } else if(abs(vGarment-${COLLAR}.)<.5) {
          float visibility=1.-smoothstep(.001,.008,fwidth(vTailor.y));
          float azimuth=atan(vTailor.x,-vTailor.z);
          float rib=.036*cos(azimuth*122.+vTailor.y*83.)*visibility;
          float nap=commuterNoise(floor(vec2(azimuth*79.,vTailor.y*787.)))-.5;
          float front=1.-smoothstep(-.058,-.026,vTailor.z);
          float edge=front*clothBand(abs(vTailor.x)-.074,.001,.0004+fwidth(vTailor.x));
          diffuseColor.rgb*=1.+rib+.18*nap*visibility+.22*edge;
        } else if(abs(vGarment-${HAT}.)<.5 || abs(vGarment-${BAG}.)<.5) {
          float aa=fwidth(vTailor.y);
          float visible=1.-smoothstep(.001,.007,aa);
          float grain=commuterNoise(floor(vec2(vTailor.x+vTailor.z,vTailor.y)*410.));
          diffuseColor.rgb*=1.+.13*(grain-.5)*visible;
          if(abs(vGarment-${HAT}.)<.5) {
            vec2 q=vec2(vTailor.x,vTailor.z+(portrait(9).x<.5?.033:.043));
            float angle=atan(q.x,q.y);
            float panel=abs(sin(3.*angle));
            float seam=1.-smoothstep(.01,.052+fwidth(panel),panel);
            diffuseColor.rgb*=1.-.29*seam*visible*smoothstep(1.736,1.757,vTailor.y);
            vec2 uv=vec2(panel-1.,vTailor.y-1.803);
            float vent=length(vec2(sqrt(max(0.,-2.*uv.x))*.029,uv.y));
            float grommet=clothBand(vent-.0024,.0006,aa+.0003);
            diffuseColor.rgb*=1.+.27*grommet*visible-.58*clothBand(vent,.002,aa+.0004);
            if(portrait(9).x<.5&&q.y<-.115&&vTailor.y<1.75) {
              float rim=q.y+.195-.118*(q.x/.094)*(q.x/.094);
              float stitch=clothBand(rim-.004,.00062,aa+.00035)*(.67+.33*sin(q.x*1096.));
              diffuseColor.rgb*=1.+.33*stitch*visible-.10*clothBand(rim-.009,.0006,aa+.0005);
            }
          } else {
            float strap=1.-smoothstep(.072,.153,vTailor.z);
            float channel=abs(vTailor.x)-.106-.36*max(0.,1.262-vTailor.y);
            float webbing=sin(1174.*vTailor.y+240.*vTailor.x)*visible;
            float piping=clothBand(abs(channel)-.013,.0011,aa+.0004);
            float stitch=sin(vTailor.y*1120.)*.28+.72;
            diffuseColor.rgb*=1.+strap*(.067*webbing+.78*piping*visible*stitch);
            float rear=abs(vTailor.x)+.38*max(0.,vTailor.y-1.32);
            float seam=clothBand(rear-.107,.0018,aa+.0009);
            diffuseColor.rgb*=1.-.27*(1.-strap)*seam*visible;
          }
        }
      `).replace('#include <normal_fragment_maps>',`
        #include <normal_fragment_maps>
        if(((vGarment>3.5&&vGarment<4.5)||(vGarment<.5&&vTailor.y<1.1))&&closeView) {
          relief+=tactileHeight;
          vec3 dx=-dFdx(vViewPosition),dy=-dFdy(vViewPosition);
          vec3 u=cross(dy,normal),v=cross(normal,dx);
          float det=dot(dx,u);
          vec3 grad=sign(det)*(dFdx(relief)*u+dFdy(relief)*v)/max(1.e-9,abs(det));
          normal=normalize(normal-grad*inversesqrt(1.+8.*dot(grad,grad)));
        }
      `).replace('#include <opaque_fragment>',`
        // Grazing sheen borrows the incident light tint and falls with the
        // local illumination. The shadowed side of a head never self-lights.
        vec3 eyePath=normalize(vViewPosition);
        float edge=1.-clamp(dot(eyePath,normal),0.,1.);
        vec3 response=reflectedLight.directDiffuse+reflectedLight.indirectDiffuse;
        vec3 tint=sqrt(max(vec3(0.),response));
        float rim=edge*edge*(.55+.45*edge);
        if(vGarment<.5) {
          float ears=smoothstep(.059,.087,abs(vTailor.x))*step(1.59,vTailor.y);
          outgoingLight+=tint*vec3(.054,.036,.025)*(rim+.46*ears);
          outgoingLight+=vec3(.045,.007,.002)*ears*length(reflectedLight.directDiffuse);
          #if NUM_DIR_LIGHTS > 0
            vec3 sun=directionalLights[0].direction;
            vec3 lamp=directionalLights[0].color*RECIPROCAL_PI;
            float incidence=dot(normal,sun);
            // Preserve both street-canyon and local cast shadows. The warm
            // diffuse lobe only softens the skin's own light terminator.
            float shade=clamp(length(reflectedLight.directDiffuse)/
              max(.001,length(diffuseColor.rgb*lamp)*max(incidence,.001)),0.,1.);
            float scatter=max(0.,(incidence+.39)*.7194)-max(0.,incidence);
            float wrap=mix(.66*streetShadow.y,shade,smoothstep(.001,.21,incidence))*(1.-uLampNight);
            outgoingLight+=lamp*diffuseColor.rgb*vec3(.44,.24,.155)*scatter*wrap;
            float gloss=pow(max(0.,dot(normal,normalize(sun+eyePath))),29.);
            outgoingLight+=lamp*gloss*.042*shade*max(0.,incidence);
            outgoingLight+=lamp*gloss*gloss*nailPlate*.174*shade*max(0.,incidence);
            outgoingLight+=lamp*diffuseColor.rgb*vec3(.093,.024,.012)*fingertip*rim*wrap;
          #endif
          outgoingLight*=1.-.87*lipRecess;
        } else if(vGarment<1.5) {
          float comb=sin(vTailor.x*730.+vTailor.y*99.+vTailor.z*360.);
          float glint=(.086+.034*comb*(1.-smoothstep(.0006,.003,fwidth(vTailor.x))));
          outgoingLight+=tint*glint*rim;
          #if NUM_DIR_LIGHTS > 0
            if(closeView)outgoingLight+=combReflect(normal,eyePath,directionalLights[0].direction,reflectedLight.directDiffuse,tint);
          #endif
        } else if(abs(vGarment-6.)<.5) {
          // The catchlight belongs to the corneal surface. It slides over
          // the iris as the head or observer turns, and closes under the lid.
          if(closeView){
            vec3 ray=reflect(-eyePath,normal);
            float blur=clamp(.46*length(fwidth(ray)),.015,.26);
            float sky=smoothstep(.12,.47,ray.y)*(1.-smoothstep(.64,.98,ray.y));
            float catchlight=0.;
            #if NUM_DIR_LIGHTS > 0
              float dist=length(ray-directionalLights[0].direction);
              catchlight=bell(dist/(.073+.55*blur))*min(1.,.132/blur);
            #endif
            outgoingLight+=eyeHighlight*vec3(.77,.89,1.)*min(1.,11.*length(tint))*
              (.049*sky+.83*catchlight+.039*rim+.61*cornealWindow);
          }
        } else if(abs(vGarment-8.)<.5) {
          float sky=smoothstep(-.16,.38,reflect(-eyePath,normal).y);
          outgoingLight+=tint*(.06+.31*rim+.155*sky);
        } else if(abs(vGarment-${SPECS}.)<.5) {
          outgoingLight+=tint*rim*.38;
        } else {
          outgoingLight+=tint*rim*vec3(.044,.050,.064);
        }
        #include <opaque_fragment>
      `)
    }
  }
}

/** Shared, instanced skeletal palette. Four body types and three on-screen
 * detail levels require at most twelve draw calls regardless of crowd size. */
export class PeopleMesh {
  readonly ready: Promise<void>
  private scene: THREE.Scene
  private removeMotion?:()=>void
  readonly motionIds=new Float64Array(192)
  private rows = new Float32Array(STRIDE*4*192)
  private texture = new THREE.DataTexture(this.rows,STRIDE,192,THREE.RGBAFormat,THREE.FloatType)
  private material = new THREE.MeshLambertMaterial()
  private depth = new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking})
  private models: Body[] = []
  private matrix = new THREE.Matrix4()
  private readonly headSpace = new THREE.Matrix4()
  private readonly gait=new WalkerGait()
  private readonly lastPose=new WeakMap<WalkerPose,{time:number,speed:number,yaw:number,turn:number,placement:number}>()
  private bones = Array.from({length:BONES},()=>new THREE.Matrix4())
  private euler = new THREE.Euler()
  private closed = false
  private row = 0
  private detailed = 0
  private medium = 0
  private quality: Quality
  private shifts = new THREE.Vector3()
  constructor(scene:THREE.Scene,quality:Quality) {
    this.scene=scene
    this.quality=quality
    this.material.name='Clothed street crowd'
    rigProgram(this.material,this.texture,false)
    rigProgram(this.depth,this.texture,true)
    this.ready=loadPeople().then(bytes=>{
      if (!this.closed) this.decode(bytes)
    }).catch(error=>console.warn('Street models',error))
  }

  private decode(data: ArrayBuffer) {
    const view=new DataView(data)
    if (view.getUint32(0,false)!==0x4857434d) throw Error('Unexpected commuter header')
    const n=view.getUint16(4,true), levels=view.getUint16(6,true)
    let offset=8
    for(let style=0;style<n;style++) {
      const joints=new Float32Array(data,offset,BONES*3)
      offset+=joints.byteLength
      const batches:Batch[]=[]
      for(let lod=0;lod<levels;lod++) {
        const count=view.getUint32(offset,true), indexCount=view.getUint32(offset+4,true)
        offset+=8
        const positions=new Float32Array(3*count), normals=new Int8Array(3*count)
        const weights=new Float32Array(3*count), cloth=new Float32Array(4*count)
        let fullSkin=false
        for(let i=0;i<count;i++,offset+=16) {
          const k=i*3
          for(let a=0;a<3;a++){
            positions[k+a]=view.getInt16(offset+2*a,true)/12000
            normals[k+a]=view.getInt8(offset+6+a)
            cloth[4*i+1+a]=view.getUint8(offset+10+a)/192
          }
          const role=view.getUint8(offset+9)
          if(role&128) {
            // 12 bits per native MakeHuman UV, y up. Negative W marks a
            // skin vertex and retains digit/weight flags for near hands.
            const bits=view.getUint16(offset+10,true)+65536*view.getUint8(offset+12)
            cloth[4*i+1]=(bits&4095)/4095
            cloth[4*i+2]=(bits>>>12)/4095
            cloth[4*i+3]=-1-(role&127)
            fullSkin=true
          } else cloth[4*i]=role
          weights[k]=view.getUint8(offset+13)
          weights[k+1]=view.getUint8(offset+14)
          weights[k+2]=view.getUint8(offset+15)/255
        }
        const indices=new Uint16Array(data,offset,indexCount)
        offset+=indices.byteLength+(indexCount%2)*2
        const adjusted=tailor(style,lod,joints,positions,normals,weights,cloth,indices,fullSkin)
        const geo=new THREE.BufferGeometry()
        const slots=new THREE.InstancedBufferAttribute(new Float32Array(192),1).setUsage(THREE.DynamicDrawUsage)
        geo.setAttribute('position',new THREE.BufferAttribute(adjusted.positions,3))
        geo.setAttribute('normal',new THREE.BufferAttribute(adjusted.normals,3,true))
        geo.setAttribute('rigBones',new THREE.BufferAttribute(adjusted.weights,3))
        geo.setAttribute('garment',new THREE.BufferAttribute(adjusted.cloth,4))
        geo.setAttribute('puppetSlot',slots)
        geo.setIndex(new THREE.BufferAttribute(adjusted.indices,1))
        fitAccessories(geo,style,this.quality==='low'?lod+1:lod)
        const mesh=new THREE.InstancedMesh(geo,this.material,slots.count)
        mesh.userData.firstFlight=style===0 && lod===0
        mesh.customDepthMaterial=this.depth
        mesh.frustumCulled=false
        mesh.castShadow=this.quality!=='low' && lod===0
        mesh.receiveShadow=lod<2
        mesh.count=0
        mesh.visible=false
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
        mesh.name='Passersby '+style+' LOD '+lod
        this.scene.add(mesh)
        batches.push({mesh,slots})
      }
      this.models.push({joints,levels:batches})
    }
    if(offset!==data.byteLength) throw Error('Extra commuter mesh data')
    this.removeMotion=registerActor(this.scene,()=>new CrowdHistory(
      this.models.flatMap(body=>body.levels.slice(0,2).map(batch=>batch.mesh)),
      this.depth,this.texture,this.motionIds))
  }

  begin() {
    for(const model of this.models) for(const b of model.levels) b.mesh.count=0
    this.row=0
    this.detailed=0
    this.medium=0
  }

  draw(p:WalkerPose,distance:number,time:number,shadows?:ContactShadows) {
    const body=this.models[p.model]
    if(!body || this.row>=192) return
    const low=this.quality==='low', high=this.quality==='high'
    const lod=distance<(low?10:high?17:12) && this.detailed<(low?1:high?6:3)?0:
      distance<(low?25:high?64:43) && this.medium<(low?9:high?45:23)?1:2
    if(lod===0) this.detailed++
    if(lod===1) this.medium++
    const {mesh,slots}=body.levels[lod]
    this.matrix.makeRotationY(p.yaw)
    this.shifts.set(p.width,p.height,p.width)
    this.matrix.scale(this.shifts)
    this.matrix.setPosition(p.x,p.y,p.z)
    mesh.setMatrixAt(mesh.count,this.matrix)
    slots.setX(mesh.count,this.row)
    mesh.count++
    this.motionIds[this.row]=p.id
    this.pose(p,body.joints,this.row,time)
    if(shadows&&lod===0) {
      // The broad body occlusion alone leaves shoes floating in overcast light.
      // Locate the smaller sole shadows using the animated ankle transforms.
      for(let n=6;n<=9;n+=3) {
        const foot=n===6?this.gait.right:this.gait.left
        if(foot.rise>.092) continue
        this.shifts.fromArray(body.joints,n*3)
        this.shifts.y=0
        const roll=smooth(.035,.29,Math.abs(foot.pitch))
        this.shifts.z+=mix(-.051,foot.pitch>0?.064:-.162,roll)
        this.shifts.applyMatrix4(this.bones[n]).applyMatrix4(this.matrix)
        const alpha=.64*(1-smooth(.007,.092,foot.rise))
        shadows.add(this.shifts.x,p.y,this.shifts.z,p.yaw+foot.turn,.127*p.width,(.254-.111*roll)*p.width,alpha)
      }
    }
    this.row++
  }

  end() {
    for(const model of this.models) for(const b of model.levels) {
      const n=b.mesh.count
      b.mesh.visible=n>0
      if(!n) continue
      b.mesh.instanceMatrix.clearUpdateRanges()
      b.mesh.instanceMatrix.addUpdateRange(0,n*16)
      b.mesh.instanceMatrix.needsUpdate=true
      b.slots.clearUpdateRanges()
      b.slots.addUpdateRange(0,n)
      b.slots.needsUpdate=true
    }
    if(this.row) this.texture.needsUpdate=true
  }

  private joint(k:number,x:number,y:number,z:number,h:Float32Array,at:number,drop=0,side=0) {
    const parent=PARENTS[k]
    const r=this.bones[k]
    r.makeRotationFromEuler(this.euler.set(x,y,z,'YXZ'))
    const a=h[k*3],b=h[k*3+1],c=h[k*3+2], m=r.elements
    r.setPosition(a+side-m[0]*a-m[4]*b-m[8]*c,
      b+drop-m[1]*a-m[5]*b-m[9]*c,c-m[2]*a-m[6]*b-m[10]*c)
    if(parent!==-1) r.premultiply(this.bones[parent])
    r.toArray(this.rows,at+k*16)
  }

  private pose(p: WalkerPose,h:Float32Array,row:number,time:number) {
    const at=row*STRIDE*4
    const gait=this.gait
    const rate=.86+.27*random(p.id+93)
    const side=random(p.id+196)>.5?1:-1
    const shiftTime=time*rate*.72+p.id%127
    const weight=.46*side+.34*Math.sin(shiftTime)+.20*Math.cos(shiftTime*.58)
    const g=p.gesture, t=p.gestureTime, strength=p.intensity
    const support=mix(weight,.78*(p.phoneSide??side),p.manual?strength:0)
    let history=this.lastPose.get(p)
    if(!history) {
      history={time,speed:p.speed,yaw:p.yaw,turn:0,placement:p.id%2*.5}
      this.lastPose.set(p,history)
    }
    const dt=time-history.time
    // Settle through the last planted stride before raising a hand.
    if(dt>0&&dt<.21) {
      history.speed=mix(history.speed,p.speed,1-Math.exp(-dt*14))
      const delta=p.yaw-history.yaw
      const angle=Math.atan2(Math.sin(delta),Math.cos(delta))
      const effort=smooth(.54,3.22,Math.abs(angle)/dt)
      history.turn=mix(history.turn,Math.sign(angle)*effort,1-Math.exp(-dt*16))
      history.placement=(history.placement+Math.abs(angle)/1.87)%1
    } else if(dt!==0) {
      history.speed=p.speed
      history.turn=0
    }
    history.time=time
    history.yaw=p.yaw
    gait.sample(p,h,support,history.speed,history.turn,history.placement)
    const {walking,run,yaw}=gait
    const phase=TAU*p.stride
    const contact=Math.cos(phase-.19)
    const breathCycle=time*(1.62*rate+1.41*run)+(p.id%901)*.27
    const breathe=.79*Math.sin(breathCycle)+.21*Math.sin(2.*breathCycle-.6)
    const flinch=g==='flinch'?strength:0
    const nod=g==='nod'?strength*(1.-smooth(.32,1.04,t)+.69*smooth(2.2,2.41,t)*(1.-smooth(2.67,3.08,t))):0
    const stance=1-walking
    const social=p.manual?stance*strength:0
    const photo=g==='selfie'?social:0
    const recline=p.seated?-.163+.179*random(p.id+732)-.058*weight-.045*(g==='phone'?strength:0):0
    const lean=recline-.046*walking-.17*run-.25*flinch-.083*(g==='phone'?strength:0)-.045*social
    const idle=stance*Math.sin(shiftTime*.85)
    const look=p.look+.024*Math.sin(time*1.24*rate+p.id%41)*(1-strength)
    const tilt=social*side*(.053+.024*Math.sin(t*2.74))-.042*photo*(p.phoneSide??1)
    const speaking=g==='wave'||g==='cheer'||g==='chat'
    const voice=speaking?strength:g==='selfie'?strength*(1-smooth(.87,1.24,t)):0
    const accent=g==='wave'?strength*(1.-smooth(.48,.87,t)):0
    const beat=voice*Math.sin(t*5.7*rate)*Math.cos(t*1.18)+.73*accent
    // The elbow initiates each change in direction. The hand and fingers
    // trail it, then settle as the exchange winds down.
    const sweep=g==='wave'?10.48*t*rate+.39*Math.sin(t*5.2*rate)+.24*Math.sin(t*3.5+.6):0
    const arc=g==='wave'?smooth(.19,.66,t)*(1.-.65*smooth(1.24,1.83,t)):0
    const turn=g==='wave'?.055*strength*(.64+.36*Math.cos(sweep-.7)):0
    this.joint(0,0,yaw,gait.roll,h,at,gait.drop,gait.sway)
    this.joint(1,lean+.009*breathe+.012*beat,-1.87*yaw+.17*look+turn,-1.18*gait.roll+.009*idle+.39*tilt+.014*accent,h,at)
    this.joint(2,p.pitch*.35-.28*lean,.32*look,.22*tilt,h,at)
    this.joint(3,p.pitch*.65-.65*lean-.11*flinch-.16*nod*Math.sin(t*10*rate)+.006*breathe+.024*beat,
      .51*look+.68*yaw-turn,.014*idle+.66*tilt+.013*beat,h,at)
    for(let k=4;k<=7;k+=3) {
      const sign=k===4?1:-1
      const foot=k===4?gait.right:gait.left
      const spread=p.seated?0:stance*sign*(.013+.022*random(p.id+87))
      const balance=(gait.sway-spread)/(h[3*k+1]-h[3*k+7])
      this.joint(k,foot.hip,-yaw+.26*foot.turn-(p.seated?.059*sign:0),.035*sign*flinch-gait.roll-balance,h,at)
      this.joint(k+1,foot.knee,0,0,h,at)
      this.joint(k+2,foot.pitch-foot.hip-foot.knee,.74*foot.turn-sign*(.073+.068*stance),balance,h,at)
    }
    for(let k=10;k<=13;k+=3) {
      const s=k===10?1:-1
      let x=-.112-s*contact*walking*(.30*rate+.27*run)-.35*run+.016*breathe+.041*s*stance*support
      let y=.046*s*walking+.041*stance*support,z=s*(.018+.024*run)-.013*idle
      let elbow=.245+.86*run+walking*(.085-.055*s*Math.cos(phase-.52))+.06*stance*(1.-s*support)
      let wrist=-.052*walking+.053*s*Math.sin(phase-.8)*walking-.057*stance,twist=.098*stance*s,hand=0
      if(p.staff) {
        x=.49+.16*Math.sin(time*1.74+s*1.9)
        y=s*.32
        elbow=.73+.14*Math.sin(time*2.24+s)
      } else if(p.seated) {
        // The height of the knees changes with the leg length and bench
        // height, while the shoulders move with the chest. Solve the wrist
        // against the same thigh before blending in a lifted gesture.
        const leg=s>0?4:7
        const hipY=this.shifts.fromArray(h,3*leg).applyMatrix4(this.bones[leg]).y
        const knee=this.shifts.fromArray(h,3*(leg+1)).applyMatrix4(this.bones[leg+1])
        const kneeY=knee.y,kneeZ=knee.z
        x=.026-.81*lean+.034*s*support+.012*breathe
        y=.134*s;z=-.112*s
        elbow=1.062+.88*(p.height-.96)-.025*s*support
        wrist=.043;twist=1.182*s
        this.joint(k,x,y,z,h,at)
        this.joint(k+1,elbow,0,0,h,at)
        this.joint(k+2,wrist,twist,0,h,at)
        const palm=this.shifts.fromArray(h,3*(k+2))
        palm.x-=s*.012
        palm.y-=.106
        palm.applyMatrix4(this.bones[k+2])
        const surface=mix(hipY,kneeY,clamp(palm.z/kneeZ))+.119-.011*smooth(.947,1.05,p.height)
        elbow+=clamp((surface-palm.y)/.318,-.32,.39)
      }
      let a=x,b=y,c=z,d=elbow
      if (g==='wave' && s===1) {
        a=1.215+.072*beat+.039*accent; b=-.32+.068*arc*Math.sin(sweep-.65)
        c=.49+.059*arc*Math.cos(sweep)+.037*accent
        d=1.63+.118*arc*Math.cos(sweep-.37)+.064*accent
        hand=(.398*arc*Math.sin(sweep-1.13)+.081)*strength
        wrist=(.083*arc*Math.sin(sweep-.49)-.044)*strength
        twist=(.721+.087*arc*Math.sin(sweep-.18))*strength
      } else if(g==='selfie' || g==='phone') {
        const photo=g==='selfie'
        const settle=.0077*Math.sin(t*3.71+.45*side)+.0038*breathe
        const lift=smooth(.0,.66,strength)*(1-smooth(.58,.99,strength))
        a=photo?1.574+settle-.49*lift:.64+.04*idle
        b=s*(photo?.024-.8*settle+.088*lift:.69); c=.071*s*lift
        d=photo?.872-settle+.69*lift:1.62
        wrist=mix(wrist,photo?.722-.31*lift:.21,smooth(.18,1,strength))
        twist=mix(twist,s*(photo?.135+.48*lift:.48),smooth(.08,.86,strength))
        if (s!==(photo?p.phoneSide??1:1)) {
          if(p.seated){
            a=x;b=y;c=z;d=elbow
            twist=1.182*s;wrist=.043
          }else{
            a=-.16+.033*breathe; b=s*.12; c=s*.063; d=.41+.094*idle
            twist=mix(twist,s*.18,strength); wrist=mix(wrist,-.05,strength)
          }
        }
      } else if(g==='shelter' && s===1) {
        // Raise a forearm toward the brow while keeping a walking cadence.
        a=1.17+.025*breathe; b=.08; c=.19
        d=1.65; twist=.92*strength; wrist=-.32*strength
      } else if(g==='cheer') {
        a=2.37+.22*Math.sin(t*9.5*rate+s); b=-s*.4; c=s*.26; d=.62+.135*Math.cos(t*9.5*rate+s)
        wrist=.38*Math.sin(t*8)*strength
      } else if(g==='flinch') {
        a=1.13; b=s*.6; c=s*.12; d=1.58
        hand=-s*.44*strength
      } else if(g==='chat') {
        // Ease into two-handed emphasis over a phrase.
        const phrase=s===1?1:1.-smooth(-.79,-.05,Math.sin(t*2.))
        a=mix(a,.12+.24*Math.sin(t*4+s),phrase)
        b=mix(b,s*.19,phrase); c=mix(c,s*.17,phrase)
        d=mix(d,1.1+.23*Math.sin(t*6),phrase)
        twist=s*1.1*strength*phrase
      } else if(g==='point' && s===1) {
        a=1.71+p.pitch; b=p.look*.41; c=.07; d=.1
      }
      const reach=smooth(.0,.94,strength)
      const flex=smooth(.11,1,strength)
      x=mix(x,a,reach); y=approachAngle(y,b,reach)
      z=mix(z,c,reach); elbow=mix(elbow,d,flex)
      const lift=smooth(.64,1.81,x)
      this.joint(k,x,y,z,h,at,.027*lift,.006*s*lift)
      this.joint(k+1,elbow,0,0,h,at)
      this.joint(k+2,wrist,twist,hand,h,at)
    }
    const styleOffset=at+(BONES*4+9)*4
    this.rows[styleOffset]=p.model
    this.rows[styleOffset+1]=h[1]
    this.rows[styleOffset+2]=h[37]
    this.rows[styleOffset+3]=p.staff?1:0
    const focus=g==='selfie'||g==='phone'
    const hold=focus?smooth(.002,.082,strength):0
    for(let i=0; i<p.palette.length; i++) {
      const offset=at+(BONES*4+i)*4,c=p.palette[i]
      this.rows[offset]=(c>>>16)/255
      this.rows[offset+1]=((c>>>8)&255)/255
      this.rows[offset+2]=(c&255)/255
      this.rows[offset+3]=hold>.71?1:0
    }
    attire(this.rows,at+BONES*16,p.id,p.model,!!p.staff)
    if(p.seated){
      // The seat back occupies the space normally used by a day pack.
      this.rows[at+(BONES*4+BAG)*4+3]=0
      this.rows[at+(BONES*4+TRIM)*4+3]=0
    }
    const phone=at+(BONES*4+8)*4
    this.rows[phone]=h[36]-.019
    this.rows[phone+1]=h[37]-.089
    this.rows[phone+2]=h[38]+.025
    const grip=at+(BONES*4+HAND)*4
    const open=g==='wave'||g==='cheer'||g==='flinch'||g==='chat'
    this.rows[grip]=g==='point'?strength:0
    this.rows[grip+1]=h[37]
    this.rows[grip+2]=h[38]
    this.rows[grip+3]=hold
    const digits=at+(BONES*4+DIGITS)*4
    const resting=clamp((p.seated?.452:.85)+.08*breathe+.051*weight+.063*run)
    const waving=.12+.054*arc*Math.sin(sweep-1.19)
    const active=g==='wave'?waving:g==='chat'?.48+.16*beat:g==='flinch'?.27:.17
    this.rows[digits]=mix(resting,active,open?strength:0)
    this.rows[digits+1]=mix(resting-.041*contact*walking,active,open&&g!=='wave'?strength:0)
    this.rows[digits+2]=p.model===0?1.111:p.model===2?1.037:1
    const scroll=g==='phone'?(t*rate+p.id%3)%2.64:0
    const swipe=scroll>0?smooth(.21,.46,scroll)*(1-smooth(.55,1.1,scroll))*strength:0
    this.rows[digits+3]=.12*breathe+.09*walking*contact+.87*swipe+(g==='wave'?.42*Math.sin(sweep-1.32)*arc*strength:.13*beat)
    const channel=at+BONES*16+3
    const interval=2.83+(p.id%23)*.091
    const cycleTime=(time+random(p.id+415)*2*interval)%(2*interval)
    const split=interval+.43*side
    const blink=cycleTime<split?cycleTime:cycleTime-split
    const shutter=photo*smooth(.94,1.27,t)*(1-smooth(1.77,1.92,t))
    this.rows[channel]=smooth(0,.057,blink)*(1-smooth(.071,.183,blink))*(1.-shutter)
    // Briefly open the jaw during a phrase. Settle into the held smile
    // before the camera shutter instead of talking through the picture.
    const phrase=voice?Math.max(0,.39+.34*Math.sin(t*18.6*rate+.58*side)+.22*Math.cos(t*27.6*rate)):0
    const pause=voice?1-smooth(.785,.96,Math.cos(t*4.61-.74*side)):0
    this.rows[channel+4]=Math.max(voice*pause*phrase,flinch*.51,photo*.078)
    const warmth=.79+.18*random(p.id+317)
    this.rows[channel+8]=g==='wave'||g==='selfie'||g==='cheer'
      ?strength*warmth*(.52+.48*smooth(.33,.67,t))*(.96+.04*beat):Math.max(social*.43,voice*.32)
    this.rows[channel+12]=LID_Y[p.model]
    this.rows[channel+16]=MOUTH_Y[p.model]
    this.rows[channel+20]=breathe
    this.rows[channel+28]=.27*breathe+.31*beat+.33*walking*Math.sin(phase-.64)+.44*look
    const arm=at+(BONES*4+ARM)*4
    this.rows[arm]=h[30];this.rows[arm+1]=h[31]
    this.rows[arm+2]=h[33];this.rows[arm+3]=h[34]
    const features=at+(BONES*4+FEATURES)*4
    this.rows[features]=EYE_X[p.model]
    this.rows[features+1]=random(p.id+732)
    this.rows[features+2]=random(p.id+755)
    this.rows[features+3]=random(p.id+864)
    const glance=at+(BONES*4+GAZE)*4
    const cycle=(time*rate+p.id%31)*.76
    const scanStep=Math.floor(cycle),change=smooth(0,.058,cycle-scanStep)
    const scan=mix(random(scanStep+p.id+45),random(scanStep+p.id+46),change)-.5
    const shift=mix(random(scanStep+p.id+99),random(scanStep+p.id+100),change)-.5
    // Align the phone with the inside wrist without mirroring its winding.
    const left=g==='selfie'&&p.phoneSide===-1
    const handsetOffset=left?h[45]-h[36]+.041:-.003
    this.rows[channel+24]=handsetOffset
    // Eyes initiate a turn while the head, shoulders and feet catch up.
    // Once aligned, the irises are centred again, apart from brief saccades.
    let dx=-.00155*p.look,dy=.00116*p.pitch,vergence=.00019*social
    if(p.manual && p.eyeYaw!==undefined && p.eyePitch!==undefined) {
      dx=-.0115*Math.sin(clamp(p.eyeYaw-look,-.37,.37))
      dy=.0115*Math.sin(clamp(p.eyePitch-p.pitch,-.22,.22))
    }
    if(focus && strength>.01) {
      // Transform the live front camera (or screen centre) into head
      // space. A left-handed selfie uses the same pose as the held mesh.
      const target=this.shifts.set(h[36]-.019+handsetOffset,h[37]-(g==='selfie'?.149:.089),h[38]+.047)
        .applyMatrix4(this.bones[left?15:12]).applyMatrix4(this.headSpace.copy(this.bones[3]).invert())
      target.y-=LID_Y[p.model]
      target.z-=EYE_Z[p.model]
      const radius=.0115/Math.max(.23,target.length())
      const raised=smooth(.38,.96,strength)
      dx=mix(dx,clamp(target.x*radius,-.0041,.0041),raised)
      dy=mix(dy,clamp(target.y*radius,-.0025,.0025),raised)
      vergence=mix(vergence,EYE_X[p.model]*radius,raised)
    }
    this.rows[glance]=dx+.00125*scan*(1-.78*strength)
    this.rows[glance+1]=dy+.00061*shift*(1-.72*strength)
    this.rows[glance+2]=vergence
    this.rows[glance+3]=.0032*flinch+.0012*social+.0018*nod+.0011*beat+.0014*accent+.00042*breathe
  }
  dispose() {
    this.removeMotion?.()
    this.closed=true
    for(const b of this.models) for (const item of b.levels) {
      item.mesh.removeFromParent()
      item.mesh.geometry.dispose()
      item.mesh.dispose()
    }
    this.models=[]
    this.material.dispose()
    this.depth.dispose()
    this.texture.dispose()
  }
}
