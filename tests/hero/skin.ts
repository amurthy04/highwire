import {Quaternion,Vector2,Vector3,Vector4} from 'three'
import {smooth,mix} from '../../src/hero/pose'
import type {WebGLProgramParametersWithUniforms} from 'three'
import {attribute,primitive,suit,model} from './fixture'
import {fitSuit} from '../../src/hero/fit'
import {readCrouch,crouchRange} from '../../src/hero/crouch'
import {readLift,liftRange} from '../../src/hero/lift'
import {SkinPalette} from '../../src/hero/skinning'

/** CPU mirror of the four-weight GLSL path for sub-centimetre contact tests. */
export function makeProbe(correction?:ArrayBuffer,garment?:ArrayBuffer){
  const {rig,root,skeleton}=suit()
  const palette=new SkinPalette(skeleton)
  const shader={uniforms:{},vertexShader:''} as WebGLProgramParametersWithUniforms
  palette.setup(shader)
  const re=shader.uniforms.hReal.value as Float32Array
  const du=shader.uniforms.hDual.value as Float32Array
  const xyz=Float32Array.from(attribute(primitive.attributes.POSITION))
  const normal=Float32Array.from(attribute(primitive.attributes.NORMAL))
  const crouch=readCrouch(xyz,correction)
  const hip=readLift(xyz,garment),mixLeg=shader.uniforms.hHip.value as Vector4
  const shift=new Vector3(),tuck=new Vector3()
  const offset=new Vector3()
  fitSuit(xyz,normal)
  const gather=attribute(primitive.attributes._GATHER)
  const left=shader.uniforms.hLeftFlex.value as Vector4
  const right=shader.uniforms.hRightFlex.value as Vector4
  const wi=attribute(primitive.attributes.JOINTS_0)
  const wa=attribute(primitive.attributes.WEIGHTS_0)
  const origin=new Vector3(),r=new Quaternion(),d=new Quaternion(),tmp=new Quaternion(),r0=new Quaternion()
  const blended=new Vector3(),joint=new Vector3(),term=new Quaternion()
  const lift=shader.uniforms.hLift.value as Vector2
  function transform(i:number,skinRotation?:Quaternion){
    r.set(0,0,0,0); d.set(0,0,0,0)
    r0.fromArray(re,4*wi[4*i])
    for(let k=0;k<4;k++){
      const j=i*4+k,h=4*wi[j]
      tmp.fromArray(re,h)
      const s=(r0.dot(tmp)<0?-1:1)*wa[j]/255
      r.x+=tmp.x*s;r.y+=tmp.y*s;r.z+=tmp.z*s;r.w+=tmp.w*s
      d.x+=du[h]*s;d.y+=du[h+1]*s;d.z+=du[h+2]*s;d.w+=du[h+3]*s
    }
    const inv=1/r.length();r.normalize()
    origin.fromArray(xyz,3*i)
    const x=Math.abs(origin.x),y=origin.y,h=origin.x<0?left:right
    let intensity=mix(h.x,h.y,smooth(.66,.89,y))
    intensity=mix(intensity,h.w,smooth(.95,1.13,y))
    intensity=mix(intensity,h.z,smooth(.18,.29,x)*smooth(.97,1.12,y))
    const push=.008*(gather[4*i+3]-128)/127*(.85*intensity-.24)
    origin.x+=normal[3*i]*push
    origin.y+=normal[3*i+1]*push
    origin.z+=normal[3*i+2]*push
    const release=(origin.x<0?lift.x:lift.y)*smooth(.104,.209,x)*smooth(.389,.264,x)*smooth(1.212,1.402,y)
    if(release>0&&wa[i*4]<255){
      blended.set(0,0,0)
      for(let k=0;k<4;k++){
        const amount=wa[4*i+k]/255
        if(!amount)continue
        const at=wi[4*i+k]*4
        tmp.fromArray(re,at)
        term.fromArray(du,at)
        joint.copy(origin).applyQuaternion(tmp)
        term.multiply(tmp.conjugate())
        joint.x+=2*term.x;joint.y+=2*term.y;joint.z+=2*term.z
        blended.addScaledVector(joint,amount)
      }
    }
    origin.applyQuaternion(r)
    skinRotation?.copy(r)
    if(crouch&&crouch[8*i+7]>0)offset.fromArray(crouch,8*i).applyQuaternion(r)
    if(hip&&hip[16*i+6]>0){
      const f=shift.fromArray(hip,16*i),g=tuck.fromArray(hip,16*i+8)
      f.multiplyScalar(xyz[i*3]<0?mixLeg.x:mixLeg.z).addScaledVector(g,xyz[i*3]<0?mixLeg.y:mixLeg.w).applyQuaternion(r)
    }
    d.multiply(r.conjugate())
    origin.x+=2*d.x*inv;origin.y+=2*d.y*inv;origin.z+=2*d.z*inv
    if(release>0&&wa[i*4]<255) origin.lerp(blended,release)
    if(crouch&&crouch[8*i+7]>0)origin.addScaledVector(offset,crouchRange/127)
    if(hip&&hip[16*i+6]>0)origin.addScaledVector(shift,liftRange/127)
    return origin.sub(rig.center).applyQuaternion(rig.orientation).add(rig.base)
  }
  const zones=['footL','footR','kneeL','kneeR','handL','handR','head','torso']
  const groups=zones.map(()=>[] as number[])
  // The thumb pad straddles the .49 m split in an A-pose. Classify tip
  // vertices by their strongest influence so no fingertip is missed.
  const pads=Array.from({length:5},()=>[] as number[])
  const digits=model.skins[0].joints.map(j=>Number(/^finger([1-5])-3_R$/.exec(model.nodes[j].name)?.[1]??0))
  for(let i=0;i<xyz.length/3;i++){
    const x=xyz[i*3],y=xyz[i*3+1]
    const side=x<0?0:1
    const pad=digits[wi[i*4]]
    if(pad)pads[pad-1].push(i)
    const group=y<.211?side:y<.691?2+side:Math.abs(x)>.49||pad?4+side:y>1.59?6:7
    groups[group].push(i)
  }
  function update(){
    rig.apply(1)
    root.updateMatrixWorld(true)
    palette.update()
  }
  function minimumHeights(){
    return groups.map(g=>g.reduce((a,i)=>Math.min(a,transform(i).y),2))
  }
  return {rig,zones,groups,pads,transform,minimumHeights,update,palette}
}
