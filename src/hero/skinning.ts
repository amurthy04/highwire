import {
  Matrix4, MeshDepthMaterial, Quaternion, RGBADepthPacking, Vector2, Vector3, Vector4
} from 'three'
import {smooth} from './pose'
import {support} from './support'
import type {MotionState,WallRelief} from '../motion/types'
import type {Clock} from './movement'
import {crouchRange} from './crouch'
import {liftRange} from './lift'
import {Torso,torsoGLSL} from './torso'
import type { Bone, Skeleton, WebGLProgramParametersWithUniforms } from 'three'

/** Fold amplitudes follow the actual joint angles after animation blending.
 * Elbow and knee flex use the angle between adjacent bone shafts, so a
 * twisted forearm won't automatically gather the inside of a straight arm. */
class Flexion {
  private readonly joints:Bone[]
  private readonly a=new Vector3()
  private readonly b=new Vector3()
  private readonly c=new Vector3()
  readonly compression=new Vector4()
  height=0
  elevation=0
  protraction=0
  constructor(skeleton:Skeleton,side:string) {
    const names=['upperleg'+side,'lowerleg'+side,'foot'+side,
      'upperarm'+side,'lowerarm'+side,'wrist'+side,
      'pelvis','spine03','neck01','clavicle'+side]
    this.joints=names.map(k=>skeleton.getBoneByName(k)!)
  }
  private bend(i:number,j:number,k:number) {
    const middle=this.b.setFromMatrixPosition(this.joints[j].matrixWorld)
    const upper=this.a.setFromMatrixPosition(this.joints[i].matrixWorld).sub(middle).normalize()
    const lower=this.c.setFromMatrixPosition(this.joints[k].matrixWorld).sub(middle).normalize()
    return Math.min(1,.53+.53*upper.dot(lower))
  }
  garment(enabled:number,out:Vector4,index:number){
    // The upper leg rotates in the pelvis frame. Use that bone's true
    // elevation so the fabric follows either side through an inversion.
    const y=this.a.copy(this.joints[1].position).normalize().applyQuaternion(this.joints[0].quaternion).y
    const weight=enabled*smooth(-.86,-.405,y)
    const tuck=weight*smooth(-.355,.31,y)
    out.setComponent(index,weight-tuck)
    out.setComponent(index+1,tuck)
  }
  update() {
    this.compression.set(
      this.bend(0,1,2),this.bend(7,0,1),this.bend(3,4,5),Math.min(1,5*this.bend(6,7,8))
    )
    const upper=this.a.setFromMatrixPosition(this.joints[4].matrixWorld)
      .sub(this.c.setFromMatrixPosition(this.joints[3].matrixWorld)).normalize()
    const spine=this.b.setFromMatrixPosition(this.joints[8].matrixWorld)
      .sub(this.c.setFromMatrixPosition(this.joints[7].matrixWorld)).normalize()
    const up=upper.dot(spine)
    this.height=smooth(-.24,.98,up)
    // Socket direction in the chest frame. A body inversion must not
    // reverse a shoulder shrug or turn protraction into retraction.
    const collar=this.c.copy(this.joints[3].position).normalize().applyQuaternion(this.joints[9].quaternion)
    this.elevation=smooth(-.15,.26,collar.y)
    this.protraction=smooth(-.024,.27,-collar.z)
    return .81*smooth(-.37,.65,up)
  }
}

/**
 * Dual quaternion skinning for a rigid-transform armature. Matrix blending
 * collapses skin between the raised shoulder and torso and at deep knee
 * flexion. A normalized pair of quaternions preserves limb cross sections.
 * There are no scale tracks on this rig.
 */
export class SkinPalette {
  private readonly real:Float32Array
  private readonly dual:Float32Array
  private readonly m=new Matrix4()
  private readonly rotation=new Quaternion()
  private readonly translation=new Vector3()
  private readonly texelCount:number
  private readonly shell=new Float32Array(support.length/11*3)
  private sampled=false
  private readonly left:Flexion
  private readonly right:Flexion
  private readonly lift=new Vector2()
  private readonly torso=new Torso()
  readonly crouch={value:0}
  private readonly hip=new Vector4(0,0,0,0)
  hipFit=0
  readonly depth=new MeshDepthMaterial({depthPacking:RGBADepthPacking})
  constructor(private readonly skeleton:Skeleton){
    this.texelCount=skeleton.bones.length
    this.real=new Float32Array(this.texelCount*4)
    this.dual=new Float32Array(this.texelCount*4)
    this.left=new Flexion(skeleton,'_L')
    this.right=new Flexion(skeleton,'_R')
    this.depth.onBeforeCompile=shader=>this.setup(shader)
    this.depth.customProgramCacheKey=()=> 'hero-cloth-shadow-v5'
  }
  update(dt=0,state?:MotionState,clock?:Clock,snap=false){
    this.sampled=false
    this.lift.set(this.left.update(),this.right.update())
    if(state&&clock)this.torso.update(dt,state,clock,snap,this.left,this.right)
    this.left.garment(this.hipFit,this.hip,0)
    this.right.garment(this.hipFit,this.hip,2)
    const {bones,boneInverses}=this.skeleton
    const r=this.rotation,t=this.translation
    for(let i=0;i<bones.length;i++){
      this.m.multiplyMatrices(bones[i].matrixWorld,boneInverses[i])
      r.setFromRotationMatrix(this.m).normalize()
      t.setFromMatrixPosition(this.m).multiplyScalar(.5)
      const offset=i*4
      r.toArray(this.real,offset)
      this.dual[offset]= r.w*t.x+t.y*r.z-t.z*r.y
      this.dual[offset+1]=r.w*t.y+t.z*r.x-t.x*r.z
      this.dual[offset+2]=r.w*t.z+t.x*r.y-t.y*r.x
      this.dual[offset+3]=-(t.x*r.x+t.y*r.y+t.z*r.z)
    }
  }
  /** Extremum of the animated skin along a local normal. A shoulder and
   * elbow may each rotate through harmless arcs but together drive the
   * glove beyond its target plane. Evaluate the same blended dual
   * quaternions as the shader, after the angular rate limit. */
  supportAlong(n:Vector3,up?:Vector3,low=-Infinity,high=Infinity) {
    // Transform once per rendered pose, including when the suit must
    // fit against two walls and the pavement at the same time.
    if(!this.sampled)this.sampleShell()
    let minimum=Infinity
    const a=this.shell
    for(let i=0;i<a.length;i+=3){
      const x=a[i],y=a[i+1],z=a[i+2]
      if(up){
        const h=up.x*x+up.y*y+up.z*z
        if(h<low||h>high)continue
      }
      minimum=Math.min(minimum,x*n.x+y*n.y+z*n.z)
    }
    return minimum
  }
  /** Evaluate the raised stone and metal only where a skin sample
   * overlaps its actual span. Avoid pulling both hands off a window
   * when the ledge is below the player's toes. */
  supportOnRelief(n:Vector3,up:Vector3,across:Vector3,originX:number,originY:number,face:WallRelief,top=Infinity,pad=0) {
    if(!this.sampled)this.sampleShell()
    const a=this.shell
    let minimum=Infinity
    for(let i=0;i<a.length;i+=3){
      const x=a[i],y=a[i+1],z=a[i+2]
      const d=n.x*x+n.y*y+n.z*z
      if(d>=minimum+face.maximum+pad)continue
      const s=originX+across.x*x+across.y*y+across.z*z
      const t=originY+up.x*x+up.y*y+up.z*z
      if(t>top)continue
      // A glancing limb can run between two samples of the skin shell.
      // Sweep a small footprint across the edge of a horizontal course
      // as well as its normal. Leave deliberate wall contacts precise.
      const depth=face.at(s,t,.009+pad*1.6,.009+pad*1.6,.034)
      if(depth>0)minimum=Math.min(minimum,d-depth-pad)
    }
    return minimum
  }
  private sampleShell(){
    const re=this.real,du=this.dual,s=support,a0=this.shell
    let at=0
    const point=this.translation,rotation=this.rotation
    for(let i=0;i<s.length;i+=11){
      let x=0,y=0,z=0,w=0,a=0,b=0,c=0,d=0
      const base=4*s[i+3]
      for(let j=i+3;j<i+7;j++){
        const weight=s[j+4]
        if(!weight)continue
        const h=4*s[j]
        const dot=re[base]*re[h]+re[base+1]*re[h+1]+re[base+2]*re[h+2]+re[base+3]*re[h+3]
        const k=dot<0?-weight:weight
        x+=k*re[h];y+=k*re[h+1];z+=k*re[h+2];w+=k*re[h+3]
        a+=k*du[h];b+=k*du[h+1];c+=k*du[h+2];d+=k*du[h+3]
      }
      const inv=1/(x*x+y*y+z*z+w*w)
      rotation.set(x,y,z,w).normalize()
      point.set(s[i]*.0001,s[i+1]*.0001,s[i+2]*.0001).applyQuaternion(rotation)
      point.x+=2*inv*(w*a-d*x-b*z+c*y)
      point.y+=2*inv*(w*b-d*y-c*x+a*z)
      point.z+=2*inv*(w*c-d*z-a*y+b*x)
      a0[at++]=point.x;a0[at++]=point.y;a0[at++]=point.z
    }
    this.sampled=true
  }
  setup(shader:Pick<WebGLProgramParametersWithUniforms,'uniforms'|'vertexShader'>){
    shader.uniforms.hReal={value:this.real}
    shader.uniforms.hDual={value:this.dual}
    shader.uniforms.hLeftFlex={value:this.left.compression}
    shader.uniforms.hRightFlex={value:this.right.compression}
    shader.uniforms.hLeftTorso={value:this.torso.left}
    shader.uniforms.hRightTorso={value:this.torso.right}
    shader.uniforms.hLift={value:this.lift}
    shader.uniforms.hCrouch=this.crouch
    shader.uniforms.hHip={value:this.hip}
    shader.vertexShader=shader.vertexShader
      .replace('#include <skinning_pars_vertex>',`
        uniform vec4 hReal[${this.texelCount}];
        uniform vec4 hDual[${this.texelCount}];
        uniform vec4 hLeftFlex;
        uniform vec4 hRightFlex;
        uniform vec4 hLeftTorso,hRightTorso;
        uniform vec2 hLift;
        uniform float hCrouch;
        uniform vec4 hHip;
        attribute vec3 hStrideOffset;
        attribute vec4 hStrideNormal;
        attribute vec3 hTuckOffset;
        attribute vec4 hTuckNormal;
        attribute vec3 hCrouchOffset;
        attribute vec4 hCrouchNormal;
        attribute vec4 _gather;
        ${torsoGLSL}
        vec3 hRotate(vec4 r, vec3 pt) {
          return pt + 2.0 * cross(r.xyz,cross(r.xyz,pt)+r.w*pt);
        }
        vec3 hSkinPoint(vec4 r,vec4 d,vec3 pt){
          return hRotate(r,pt)+2.0*(r.w*d.xyz-d.w*r.xyz+cross(r.xyz,d.xyz));
        }
      `)
      .replace('#include <skinbase_vertex>',`
        ivec4 joint = ivec4(skinIndex);
        vec4 h0=hReal[joint.x], h1=hReal[joint.y], h2=hReal[joint.z], h3=hReal[joint.w];
        // Weights are sorted, so the most influential joint is always x.
        vec4 hWeight=skinWeight*vec4(1.0,
          dot(h0,h1)<0.0?-1.0:1.0,
          dot(h0,h2)<0.0?-1.0:1.0,
          dot(h0,h3)<0.0?-1.0:1.0);
        vec4 hR=h0*hWeight.x+h1*hWeight.y+h2*hWeight.z+h3*hWeight.w;
        vec4 hD=hDual[joint.x]*hWeight.x+hDual[joint.y]*hWeight.y+
                hDual[joint.z]*hWeight.z+hDual[joint.w]*hWeight.w;
        float hScale=inversesqrt(max(dot(hR,hR),0.00001));
        hR*=hScale; hD*=hScale;
        // Rigid blending balloons the deltoid when the humerus rotates
        // overhead. Let this portion of the sleeve stretch with the torso.
        // Use the same fit in both the colour and contact shadow passes.
        float hLifted=(position.x<0.0?hLift.x:hLift.y)*smoothstep(.104,.209,abs(position.x))
          *(1.-smoothstep(.264,.389,abs(position.x)))*smoothstep(1.212,1.402,position.y);
        bool hDrape=hLifted>.0001 && skinWeight.x<.999;
        vec2 hBlend=position.x<0.0?hHip.xy:hHip.zw;
        vec4 hAngles=position.x<0.0?hLeftFlex:hRightFlex;
        float hCompress=mix(hAngles.x,hAngles.y,smoothstep(.66,.89,position.y));
        hCompress=mix(hCompress,hAngles.w,smoothstep(.95,1.13,position.y));
        float hSleeve=smoothstep(.18,.29,abs(position.x))*smoothstep(.97,1.12,position.y);
        hCompress=mix(hCompress,hAngles.z,hSleeve);
        // Relaxed jersey keeps a little shape even when stretched.
        vec4 hGather=(_gather*255.0-128.0)/127.0*(.85*hCompress-.24);
        bool hRibs=abs(position.x)<.248&&position.y>1.055&&position.y<1.565;
        mat3 hFit=mat3(1.);
        vec3 hShift=vec3(0.);
        if(hRibs)hShift=hTorso(position,position.x<0.?hLeftTorso:hRightTorso,hFit);
      `)
      .replace('#include <skinnormal_vertex>',`
        vec3 hBaseNormal=normalize(objectNormal+hGather.xyz*1.55);
        mat3 hNormalFit=mat3(1.);
        if(hRibs){
          hNormalFit=mat3(cross(hFit[1],hFit[2]),cross(hFit[2],hFit[0]),cross(hFit[0],hFit[1]));
          hBaseNormal=normalize(hNormalFit*hBaseNormal);
        }
        objectNormal=hRotate(hR,hBaseNormal);
        if(hDrape){
          vec3 shoulderNormal=hRotate(h0,hBaseNormal)*skinWeight.x+hRotate(h1,hBaseNormal)*skinWeight.y+
             hRotate(h2,hBaseNormal)*skinWeight.z+hRotate(h3,hBaseNormal)*skinWeight.w;
          objectNormal=normalize(mix(objectNormal,shoulderNormal,hLifted));
        }
        if(hCrouch>0. && hCrouchNormal.w>0.){
          // The perch correction extends up over the shoulder blades.
          vec3 targetNormal=hRotate(hR,hRibs?normalize(hNormalFit*hCrouchNormal.xyz):hCrouchNormal.xyz);
          objectNormal=normalize(mix(objectNormal,targetNormal,hCrouch*hCrouchNormal.w));
        }
        vec2 hBias=hBlend*vec2(hStrideNormal.w,hTuckNormal.w);
        if(hBias.x+hBias.y>0.){
          vec3 drape=hRotate(hR,hNormalFit*(hStrideNormal.xyz*hBias.x+hTuckNormal.xyz*hBias.y));
          objectNormal=normalize(objectNormal*(1.-hBias.x-hBias.y)+drape);
        }
        #ifdef USE_TANGENT
          objectTangent=hRotate(hR,hFit*objectTangent);
        #endif
      `)
      .replace('#include <skinning_vertex>',`
        vec3 hRest=transformed+normal*(.008*hGather.w)+hShift;
        transformed=hSkinPoint(hR,hD,hRest);
        if(hDrape){
          vec3 shoulder=hSkinPoint(h0,hDual[joint.x],hRest)*skinWeight.x+
            hSkinPoint(h1,hDual[joint.y],hRest)*skinWeight.y+
            hSkinPoint(h2,hDual[joint.z],hRest)*skinWeight.z+
            hSkinPoint(h3,hDual[joint.w],hRest)*skinWeight.w;
          transformed=mix(transformed,shoulder,hLifted);
        }
        if(hBlend.x+hBlend.y>0.){
          transformed+=hRotate(hR,hStrideOffset*hBlend.x+hTuckOffset*hBlend.y)*${liftRange};
        }
        if(hCrouch>0.)transformed+=hRotate(hR,hCrouchOffset)*(${crouchRange}*hCrouch);
      `)
  }
}
