import {radianceUniforms,radianceGLSL,suitReturn} from './radiance'
import {lampField,lampGLSL} from '../street/glow'
import {gauntletField,gauntletGLSL} from '../combat/illumination'
import {probeUniforms,transportGLSL} from '../city/irradiance'
import {apertureGLSL,apertureFinish,SkyAperture} from './aperture'
import {areaTable,rectangleResponse} from './area'
import {plazaField} from '../city/emitter'
import {plazaGLSL} from '../city/display'
import {lightCycle,skyCycle} from '../environment'
import { Quaternion, Vector3 } from 'three'
import type { Bone, Skeleton, WebGLProgramParametersWithUniforms } from 'three'
import { SUN } from '../environment'

interface Volume {
  base: Bone
  end: Bone
  t: number
  offset: Vector3
  radius: number
}

/**
 * Analytic contact shade for the moving body. The city's shadow map covers
 * hundreds of metres. A small set of occluders follows the armature at the
 * much finer scale of a wrist crossing the chest or a foot tucked at the hip.
 */
export class ContactShade {
  readonly aperture=new SkyAperture()
  private readonly lights = new Vector3()
  private readonly points:Volume[]=[]
  private readonly data:Float32Array
  private readonly sleeves:Bone[]=[]
  private readonly joints=new Float32Array(6*4)
  private readonly temp = new Vector3()
  private readonly end = new Vector3()
  private readonly inverse = new Quaternion()
  constructor(skeleton:Skeleton) {
    const add=(a:string,b:string,t:number,r:number,x=0,y=0,z=0)=>{
      this.points.push({base:skeleton.getBoneByName(a)!,end:skeleton.getBoneByName(b)!,
        t,offset:new Vector3(x,y,z),radius:r})
    }
    add('head','head',0,.094,0,.038,-.005)
    add('spine01','neck01',.39,.143,0,0,-.045)
    add('spine03','spine01',.29,.119,0,0,-.035)
    add('pelvis','pelvis',0,.116,0,-.027,0)
    for(const side of ['_L','_R']){
      // Taper the sleeve from the elbow to the cuff, then widen it over
      // the palm. The glove turns independently around the wrist.
      for(const [bone,radius] of [['lowerarm',.055],['wrist',.029],['finger3-1',.044]] as const){
        this.joints[4*this.sleeves.length+3]=radius
        this.sleeves.push(skeleton.getBoneByName(bone+side)!)
      }
      add('upperarm'+side,'lowerarm'+side,.13,.076)
      add('upperarm'+side,'lowerarm'+side,.64,.057)
      add('lowerarm'+side,'wrist'+side,.37,.045)
      add('wrist'+side,'finger3-1'+side,.59,.044)
      add('upperleg'+side,'lowerleg'+side,.26,.091)
      add('upperleg'+side,'lowerleg'+side,.72,.081)
      add('lowerleg'+side,'foot'+side,.31,.060)
      add('foot'+side,'toe'+side,.49,.052)
    }
    this.data=new Float32Array(4*this.points.length)
  }
  update(yaw:Quaternion,frame:Quaternion) {
    this.lights.copy(SUN).applyQuaternion(this.inverse.multiplyQuaternions(yaw,frame).invert())
    for(let i=0;i<this.sleeves.length;i++)
      this.temp.setFromMatrixPosition(this.sleeves[i].matrixWorld).toArray(this.joints,i*4)
    for(let i=0;i<this.points.length;i++){
      const point=this.points[i]
      this.temp.copy(point.offset).applyMatrix4(point.base.matrixWorld)
      if(point.t>0)this.temp.lerp(this.end.copy(point.offset).applyMatrix4(point.end.matrixWorld),point.t)
      this.temp.toArray(this.data,i*4)
      this.data[i*4+3]=point.radius*point.radius
    }
  }
  setup(shader:WebGLProgramParametersWithUniforms){
    Object.assign(shader.uniforms,gauntletField,probeUniforms,plazaField,lampField,radianceUniforms,{hNight:lightCycle.night,hDusk:skyCycle.dusk})
    shader.uniforms.hVolumes={value:this.data}
    shader.uniforms.hSleeves={value:this.joints}
    shader.uniforms.hSun={value:this.lights}
    shader.uniforms.hRoofArc={value:this.aperture.lobes}
    shader.uniforms.hArea={value:areaTable()}
    shader.vertexShader=`
      uniform vec4 hVolumes[${this.points.length}];
      uniform vec4 hSleeves[6];
      uniform vec3 hSun;
      attribute vec2 hVisibility;
      varying vec3 vProbeBase;
      varying vec2 vBodyShade;
      // Project a short tapered capsule onto the receiving hemisphere.
      // An end cap covers (r/d)^2, a long cylinder about r/d. The angle
      // between the ends blends those limits continuously at the wrist.
      float sleeveCover(vec3 p,vec3 n,vec4 a,vec4 b){
        vec3 axis=b.xyz-a.xyz, u=a.xyz-p;
        float invLength=inversesqrt(max(dot(axis,axis),.00001));
        float t=clamp(-dot(axis,u)*invLength*invLength,0.,1.);
        vec3 ray=u+axis*t;
        float d2=dot(ray,ray),facing=dot(n,ray);
        if(facing<=0. || d2>=.09)return 0.;
        float invD=inversesqrt(max(d2,.00001));
        vec3 v=u+axis;
        vec3 spread=v*inversesqrt(max(dot(v,v),.00001))-u*inversesqrt(max(dot(u,u),.00001));
        float span=clamp(.5*dot(axis,spread)*invLength,0.,1.);
        float r=min(1.,mix(a.w,b.w,t)*invD);
        return facing*invD*r*mix(r,1.,span)*(1.-smoothstep(.0324,.09,d2));
      }
    `+shader.vertexShader.replace('#include <project_vertex>',`
      float hCover=0.0, hShadow=0.0;
      for(int i=0;i<${this.points.length};i++) {
        vec4 ball=hVolumes[i];
        vec3 toward=ball.xyz-transformed;
        float dist2=max(dot(toward,toward),.00001);
        float facing=max(0.0,dot(toward,objectNormal)*inversesqrt(dist2));
        hCover+=facing*min(.96,ball.w/dist2);
        float proj=max(0.0,dot(toward,hSun));
        float shadow=(1.0-smoothstep(.31*ball.w,1.34*ball.w,dist2-proj*proj));
        hShadow=max(hShadow,shadow*smoothstep(.004,.106,proj)*smoothstep(.0,.29,facing));
      }
      // At a crossed grip the spheres and both sleeves cover much of the
      // same sky. Keep the strongest estimate instead of stacking them.
      float nearCover=0.;
      for(int j=0;j<6;j+=3){
        nearCover=max(nearCover,sleeveCover(transformed,objectNormal,hSleeves[j],hSleeves[j+1]));
        nearCover=max(nearCover,sleeveCover(transformed,objectNormal,hSleeves[j+1],hSleeves[j+2]));
      }
      float sleeveLight=1.-.58*smoothstep(.018,.25,nearCover);
      vBodyShade=vec2(1.0-.49*hShadow,max(.33,min(sleeveLight,exp(-.64*hCover))));
      vBodyShade*=vec2(.80+.20*hVisibility.r,.28+.43*hVisibility.r+.29*hVisibility.g);
      vProbeBase=(modelMatrix*vec4(transformed,1.)).xyz;
      #include <project_vertex>
    `)
    shader.fragmentShader=radianceGLSL+apertureGLSL+gauntletGLSL+transportGLSL+plazaGLSL+lampGLSL+'uniform highp sampler2D hArea; uniform float hNight; uniform float hDusk; varying vec3 vProbeBase; varying vec2 vBodyShade;\n'+shader.fragmentShader
      .replace('#include <lights_fragment_end>',`
        #include <lights_fragment_end>
        reflectedLight.directDiffuse*=vBodyShade.x;
        reflectedLight.directSpecular*=vBodyShade.x;
        reflectedLight.indirectDiffuse*=vBodyShade.y;
        reflectedLight.indirectSpecular*=vBodyShade.y;
        vec3 transported;
        float openSky,trust;
        vec3 nSuit=inverseTransformDirection(normal,viewMatrix);
        transportAt(vProbeBase,nSuit,transported,openSky,trust);
        reflectedLight.indirectDiffuse*=mix(1.,.71+.29*sqrt(openSky),trust);
        ${apertureFinish}
        vec3 fabricReturn=indirectAt(vProbeBase,nSuit);
        // The same physical lobe as the sun responds to a passing street
        // lamp. The field returns an incident direction in world space.
        vec4 suitLamp=lampAt(vProbeBase);
        if(suitLamp.w>.001){
          IncidentLight pool;
          pool.color=vec3(2.31,1.76,1.19)*suitLamp.w*sqrt(vBodyShade.y);
          pool.direction=(viewMatrix*vec4(suitLamp.xyz,0.)).xyz;
          pool.visible=true;
          RE_Direct(pool,geometryPosition,geometryNormal,geometryViewDir,geometryClearcoatNormal,material,reflectedLight);
          reflectedLight.indirectDiffuse+=.13*vec3(1.13,.88,.67)*diffuseColor.rgb*suitLamp.w*vBodyShade.y;
        }
        vec3 gauntlet=gloveLight(vProbeBase,nSuit);
        vec3 screenFill=plazaIrradiance(vProbeBase,nSuit,hNight,hDusk)+gauntlet;
        reflectedLight.indirectDiffuse+=diffuseColor.rgb*screenFill*vBodyShade.y;
        reflectedLight.indirectSpecular+=gauntlet*.044*vBodyShade.y;
        ${rectangleResponse}
        ${suitReturn}
        reflectedLight.indirectDiffuse+=diffuseColor.rgb*fabricReturn*vBodyShade.y;
        #if NUM_DIR_LIGHTS > 0
          reflectedLight.indirectDiffuse+=diffuseColor.rgb*directionalLights[0].color*RECIPROCAL_PI*transported*trust*(1.-hNight)*vBodyShade.y;
        #endif
      `)
  }
}
