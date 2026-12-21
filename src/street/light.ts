import {radianceUniforms,radianceGLSL} from '../hero/radiance'
import {gauntletField,gauntletGLSL} from '../combat/illumination'
import {plazaField} from '../city/emitter'
import {probeUniforms,transportGLSL} from '../city/irradiance'
import * as THREE from 'three'
import { districtGLSL, districtUniforms } from '../city/district'
import { plazaGLSL } from '../city/display'
import { skyCycle } from '../environment'
import {groundField,groundShadeGLSL} from '../engine/groundShade'
import { lampField, lampGLSL } from './glow'

type Program = Parameters<THREE.Material['onBeforeCompile']>[0]

export const streetLabels = /* glsl */`
vec2 labelUV(float tag) {
  float tile=floor(tag)-20.;
  float corner=fract(tag)*8.;
  vec2 uv=vec2(step(.5,corner)-step(2.5,corner),1.-step(1.5,corner));
  return (vec2(mod(tile,4.),floor(tile*.25))+(uv*239.+8.5)/256.)*vec2(.25,.20);
}
`

/** Give streets and passing objects the same distant skyline shadow as buildings. */
export function streetLight(shader: Program,moving=false) {
  if(moving)Object.assign(shader.uniforms,radianceUniforms)
  Object.assign(shader.uniforms, gauntletField, plazaField, probeUniforms, districtUniforms, lampField,{uStreetDusk:skyCycle.dusk})
  shader.vertexShader = 'varying vec3 vStreetWorld;\n' + shader.vertexShader
    .replace('#include <project_vertex>', /* glsl */`
      #include <project_vertex>
      vec4 streetPosition = vec4(transformed,1.0);
      #ifdef USE_INSTANCING
        streetPosition = instanceMatrix * streetPosition;
      #endif
      vStreetWorld = (modelMatrix * streetPosition).xyz;
    `)
  shader.fragmentShader = 'varying vec3 vStreetWorld;\nuniform float uStreetDusk;\n'
    + (moving?radianceGLSL:'') + districtGLSL + transportGLSL + lampGLSL + gauntletGLSL + plazaGLSL + shader.fragmentShader
    .replace('#include <lights_fragment_end>', /* glsl */`
      #include <lights_fragment_end>
      vec2 streetShadow = districtLight(vStreetWorld);
      vec3 streetNormal=inverseTransformDirection(normal,viewMatrix);
      vec3 returnedLight;
      float opening,reliability;
      transportAt(vStreetWorld,streetNormal,returnedLight,opening,reliability);
      float openness=mix(streetShadow.x,.34+.66*sqrt(max(0.,opening)),reliability);
      reflectedLight.indirectDiffuse*=openness;
      reflectedLight.indirectSpecular*=mix(1.,openness,.65);
      #if NUM_DIR_LIGHTS > 0
        reflectedLight.indirectDiffuse+=diffuseColor.rgb*directionalLights[0].color*RECIPROCAL_PI*returnedLight*reliability*(1.-uLampNight);
      #endif
      reflectedLight.indirectDiffuse+=diffuseColor.rgb*indirectAt(vStreetWorld,streetNormal);
      reflectedLight.directDiffuse *= streetShadow.y;
      reflectedLight.directSpecular *= streetShadow.y;
      vec4 roadLamp=lampAt(vStreetWorld);
      if(roadLamp.w>.001) {
        vec3 litNormal=inverseTransformDirection(normal,viewMatrix);
        float incidence=.14+.62*max(0.,dot(roadLamp.xyz,litNormal));
        reflectedLight.indirectDiffuse+=diffuseColor.rgb*vec3(1.18,.89,.59)*incidence*roadLamp.w;
      }
      vec3 streetAmbient=vec3(.040,.053,.085)*uLampNight;
      ${moving?`
        // A person or a car beside the player sees much of the same
        // neighbourhood. Return gradually to the street average outside it.
        float local=hCityWeight*(1.-smoothstep(3.,21.,distance(vStreetWorld,hCityCenter)));
        if(local>.001){
          vec3 incidentSky=cityReturn(streetNormal,0.);
          streetAmbient+=local*(.85*incidentSky-.74*streetAmbient);
        }`:''}
      reflectedLight.indirectDiffuse+=diffuseColor.rgb*streetAmbient;
      vec3 plazaLight=plazaIrradiance(vStreetWorld,streetNormal,uLampNight,uStreetDusk);
      reflectedLight.indirectDiffuse+=diffuseColor.rgb*(plazaLight*1.57+gloveLight(vStreetWorld,streetNormal));
    `)
}

/** Subtract the origin before interpolating. Interpolating world positions
 * first can turn adjacent lawn and pavement samples into identical points. */
export function groundLight(shader:Program){
  streetLight(shader)
  Object.assign(shader.uniforms,groundField)
  shader.vertexShader='varying vec3 vGroundLocal;uniform vec3 uGroundOrigin;\n'+shader.vertexShader
    .replace('#include <logdepthbuf_vertex>',`
      vGroundLocal=vStreetWorld-uGroundOrigin;
      #include <logdepthbuf_vertex>
    `)
  shader.fragmentShader='varying vec3 vGroundLocal;\n'+groundShadeGLSL+shader.fragmentShader
    .replace('#include <aomap_fragment>',`
      #include <aomap_fragment>
      vec2 transmission=groundShade(vGroundLocal);
      reflectedLight.indirectDiffuse*=transmission.x;
      reflectedLight.directDiffuse*=transmission.y;
    `)
}

/** Shared, photograph-based fallback for ground-level specular reflections. */
export const streetReflection = /* glsl */`
uniform sampler2D streetPanorama;
uniform float streetNight;
uniform float streetStorm;
uniform vec3 streetSun;
vec3 streetReflection(vec3 r,float roughness) {
  vec2 uv=vec2(atan(r.z,r.x)*.15915494,asin(clamp(r.y,-1.,1.))*.318309886)+.5;
  vec3 env=textureLod(streetPanorama,uv,roughness).rgb;
  float sun=max(0.,dot(r,streetSun));
  vec3 atmosphere=mix(vec3(.74,.85,1.11),vec3(1.24,.91,.62),sun*sun);
  vec3 day=env*mix(atmosphere,vec3(.48,.59,.78),streetStorm);
  vec3 night=env*vec3(.066,.091,.19)+vec3(.25,.18,.11)*smoothstep(.50,.74,env.g)*.28;
  return mix(day,night,streetNight);
}
`
