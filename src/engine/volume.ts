import * as T from 'three'
import {lightCycle,skyCycle} from '../environment'
import {lampField,lampGLSL} from '../street/glow'
import {gauntletField} from '../combat/illumination'
import {terrain} from '../terrain'

/** Beer–Lambert through a short, weather-dependent column. These parameters
 * affect just the moving near volume. The distant world has its own aerial
 * perspective and must not be attenuated again at kilometre scales. */
export function airDensity(rain:number,night:number,haze:number){
  const r=Math.max(0,Math.min(rain,1)),n=Math.max(0,Math.min(night,1))
  return (.00029+.00043*r+.000165*n+.00178*haze)
}
export function phaseHG(cosine:number,g=.61){
  return (1-g*g)/Math.pow(1+g*g-2*g*Math.max(-1,Math.min(1,cosine)),1.5)
}

// A small repeatable lattice is sampled with hardware trilinear filtering.
// It is advected in world coordinates, so an orbit doesn't turn the fog.
export function airTexture(){
  const N=48,bytes=new Uint8Array(N*N*N)
  let k=12769
  for(let j=0;j<bytes.length;j++){
    k^=k<<13;k^=k>>>17;k^=k<<5
    bytes[j]=k>>>24
  }
  const field=new T.Data3DTexture(bytes,N,N,N)
  field.format=T.RedFormat
  field.wrapS=field.wrapT=field.wrapR=T.RepeatWrapping
  field.minFilter=field.magFilter=T.LinearFilter
  field.needsUpdate=true
  return field
}

export class AirField {
  readonly data=airTexture()
  readonly uniforms={
    ...lightCycle,...lampField,...gauntletField,
    uVolumePattern:{value:this.data},
    uSolarDepth:{value:null as T.Texture|null},
    uWorldRay:{value:new T.Matrix3()},
    uEyeToSolar:{value:new T.Matrix4()},
    uAtmosphereFloor:{value:0},
    uVolumeCamera:{value:new T.Vector3()},
    uDensity:{value:.00034},
    uBeam:{value:new T.Vector3()},
    uBeamDir:{value:new T.Vector3()},
    uVolumeTime:skyCycle.clock,
    uMistHaze:{value:0},
    uWriteSunDepth:{value:false}
  }
  update(camera:T.PerspectiveCamera,light:T.DirectionalLight,haze:number){
    const u=this.uniforms,s=light.shadow
    u.uVolumeCamera.value.copy(camera.position)
    u.uAtmosphereFloor.value=terrain(camera.position.x,camera.position.z)
    u.uDensity.value=airDensity(lightCycle.storm.value,lightCycle.night.value,haze)
    u.uMistHaze.value=haze
    u.uWorldRay.value.setFromMatrix4(camera.matrixWorld)
    u.uSolarDepth.value=s.map?.texture??null
    u.uWriteSunDepth.value=!!s.map&&light.castShadow
    u.uEyeToSolar.value.multiplyMatrices(s.matrix,camera.matrixWorld)
    u.uBeamDir.value.subVectors(light.position,light.target.position).normalize()
    u.uBeam.value.set(light.color.r,light.color.g,light.color.b).multiplyScalar(light.intensity)
  }
  dispose(){this.data.dispose()}
}
export const volumeShader=/* glsl */`
#include <packing>
precision highp sampler3D;
varying vec2 tc;
uniform sampler2D depths;
uniform sampler2D uSolarDepth;
uniform sampler3D uVolumePattern;
uniform vec2 planes;
uniform vec2 frustum;
uniform mat3 uWorldRay;
uniform mat4 uEyeToSolar;
uniform vec3 uVolumeCamera,uBeam,uBeamDir;
uniform float uDensity,uVolumeTime,uAtmosphereFloor,uMistHaze,night,storm;
uniform bool uWriteSunDepth;
uniform vec4 uGauntlet[2];
${lampGLSL}

float sunTransmission(vec3 sampleUV){
  float edge=max(abs(sampleUV.x-.5),abs(sampleUV.y-.5));
  if(edge>=.50||sampleUV.z<=0.||sampleUV.z>=1.||!uWriteSunDepth)return .74;
  float occluder=unpackRGBAToDepth(texture2D(uSolarDepth,sampleUV.xy));
  // Bias is expressed in shadow depth. The key's frustum is 839 m deep.
  float clear=smoothstep(-.00032,.00051,occluder-sampleUV.z+.00023);
  return mix(.74,clear,1.-smoothstep(.439,.5,edge));
}
float phase(float mu){
  const float g=.61;
  float d=1.+g*g-2.*g*clamp(mu,-1.,1.);
  return (1.-g*g)/(d*sqrt(d));
}
void main(){
  float d=texture2D(depths,tc).r;
  float metric=planes.x*planes.y/max(.001,planes.y-d*(planes.y-planes.x));
  vec3 r=vec3((tc*2.-1.)*frustum,-1.);
  float len=length(r);
  vec3 v=r/len;
  float end=min(metric*len,238.);
  vec3 ray=uWorldRay*v;
  vec3 J=(uEyeToSolar*vec4(v,0.)).xyz;
  vec3 Q=uEyeToSolar[3].xyz;
  float mu=dot(ray,uBeamDir);
  float offset=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
  vec3 sun=uBeam*(.081+.085*phase(mu));
  vec3 ambient=mix(vec3(.227,.288,.416),vec3(.018,.030,.056),night);
  ambient+=.095*vec3(.71,.76,.81)*uMistHaze;
  float direct=0.,distanceSum=0.,T=1.;
  vec3 local=vec3(0.);
  vec3 drift=vec3(.83,-.034,.38)*uVolumeTime*(.56+storm*1.18);
  // Quadratic step spacing preserves the first few metres of a close
  // street light cone while still reaching the roofs across the avenue.
  const int N=30;
  for(int i=0;i<N;i++){
    float a=float(i)/float(N);
    float stepLen=end*(2.*a+1./float(N))/float(N);
    float t=end*a*a+offset*stepLen;
    vec3 pos=uVolumeCamera+ray*t;
    float above=max(0.,pos.y-uAtmosphereFloor);
    vec3 box=(pos+drift)*vec3(.00096,.00221,.00112);
    float h=texture(uVolumePattern,box).x;
    float h2=texture(uVolumePattern,box.zxy*2.85+vec3(.175,.02,.22)).x;
    float plume=clamp(.78*h+.41*h2-.088,.03,.99);
    float rho=uDensity*(.28+(.63+storm*.63+uMistHaze*.62)*exp(-above*.022));
    rho*=mix(.93,1.065,plume)+(.31+storm*.58+uMistHaze*.9)*(plume-.5);
    float scatter=T*(1.-exp(-stepLen*rho));
    T-=scatter;
    float tr=sunTransmission(Q+J*t);
    direct+=scatter*tr;
    distanceSum+=scatter*(.53+.47*tr);
    if((night>.01||storm>.15)&&above<24.){
      vec4 lamp=lampAt(pos);
      float cone=smoothstep(.37,.955,lamp.y);
      local+=scatter*vec3(6.3,3.98,1.94)*lamp.w*lamp.w*cone;
    }
    if(uGauntlet[0].w>.001&&t<50.){
      for(int k=0;k<2;k++){
        vec3 pt=uGauntlet[k].xyz-pos;
        local+=vec3(.061,.89,.33)*scatter*(2.8*uGauntlet[k].w)/(.17+dot(pt,pt));
      }
    }
  }
  gl_FragColor=vec4(ambient*distanceSum+sun*direct+local,T);
}`

/** Joint bilateral upsampling at the silhouettes. Never borrow a long
 * atmospheric path from the background across a foreground actor. */
export const volumeResolve=/* glsl */`
#ifdef VOLUME
uniform sampler2D uAir;
uniform vec2 uAirSize;
vec3 airAt(vec3 c,float metric){
  vec2 p=tc*uAirSize-.5;
  vec2 f=fract(p);
  vec2 q=floor(p)+.5;
  vec4 light=vec4(0.);
  float weight=0.;
  for(int i=0;i<4;i++){
    vec2 st=vec2(float(i-i/2*2),float(i/2));
    vec2 pixel=(q+st)/uAirSize;
    vec2 filterWeight=mix(1.-f,f,st);
    float d=distanceAt(pixel);
    float delta=abs(min(d,238.)-min(metric,238.));
    float k=1./(1.+delta*delta/(.52+.004*metric*metric));
    float w=k*(filterWeight.x*filterWeight.y+.00001);
    light+=texture2D(uAir,pixel)*w;
    weight+=w;
  }
  light/=max(.000001,weight);
  float reliability=smoothstep(.001,.031,weight);
  return mix(c,c*clamp(light.a,0.,1.)+light.rgb,reliability);
}
#endif
`
