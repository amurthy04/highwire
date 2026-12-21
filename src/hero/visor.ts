import { SUN,skyCycle } from '../environment'
import { districtGLSL,districtUniforms } from '../city/district'
import { bayLookupGLSL,buildingReflectionMaps } from '../city/material'
import { displayGLSL } from '../city/display'
import { glassGLSL } from '../city/glass'

/** The visor shares the city's live reflection field and facade atlases.
 * These are bindings to existing resources. No city redraw or environment
 * capture occurs when the eye comes into view. */
export const visorUniforms={
  ...districtUniforms,...buildingReflectionMaps,
  clock:skyCycle.clock,hIncidence:{value:SUN}
}

export const visorGLSL=/* glsl */ `
  uniform vec3 hIncidence;
  uniform float clock;
  uniform sampler2D uBays;
  ${districtGLSL}
  #define vWorld vProbeBase
  #define uDirection hIncidence
  #define uSun vec3(1.11,.82,.68)
  #define night hNight
  #define storm hRain
  #define dusk hDusk
  #define CITY_LOW
  #define CITY_FULL
  ${bayLookupGLSL}
  ${displayGLSL}
  ${glassGLSL}
  #undef CITY_FULL
  #undef CITY_LOW
  #undef vWorld
  #undef uDirection
  #undef uSun
  #undef night
  #undef storm
  #undef dusk
`

/** The perforated white backing and its slightly convex transparent cover
 * have different normals. Reflect the local district through the smooth
 * cover and leave the backing material's response at the mesh surface. */
export const visorFinish=/* glsl */ `
  #ifdef USE_ENVMAP
    if(hLens>.5 || hFrame>.5){
      vec3 coverWS=inverseTransformDirection(nonPerturbedNormal,viewMatrix);
      vec3 sightWS=inverseTransformDirection(normalize(vViewPosition),viewMatrix);
      vec3 reflected=reflect(-sightWS,coverWS);
      float fogDistance=length(vViewPosition);
      float rimGlass=pow(1.-saturate(dot(sightWS,coverWS)),4.);
      vec3 cover=getIBLRadiance(normalize(vViewPosition),nonPerturbedNormal,.096);
      float weight=1.-smoothstep(4.0,15.0,fogDistance);
      if(weight>.002&&textureSize(uDistrictPlanes,0).x>3){
        // Only a lens or its gasket enters the nearby reflection tree.
        cover=localReflection(cover,coverWS,reflected,fogDistance,weight);
      }
      float fresnel=mix(.066+.29*rimGlass,.162+.54*rimGlass,hLens);
      vec3 lightThrough=outgoingLight*(1.+hLens*(.12+.19*hNight));
      outgoingLight=mix(lightThrough,cover*mix(.72,1.19,hLens),fresnel);
    }
  #endif
`
