import { Texture, Vector3 } from 'three'

/** Both angular convolutions share one floating-point sampler. The lower
 * band carries cosine-weighted light, the upper band a rough reflection. */
export const radianceUniforms={
  hCityField:{value:null as Texture|null},
  hCityWeight:{value:0},
  hCityCenter:{value:new Vector3()}
}
export const radianceGLSL=/* glsl */ `
uniform highp sampler2D hCityField;
uniform float hCityWeight;
uniform vec3 hCityCenter;
vec3 cityReturn(vec3 axis,float band){
  float u=atan(axis.z,abs(axis.x)<.00001?.00001:axis.x)*.15915494309+.5;
  float v=clamp(.5+.5*axis.y,.03125,.96875);
  return texture2D(hCityField,vec2(u,.5*(band+v))).rgb;
}
`

export const suitReturn=/* glsl */ `
  if(hCityWeight>.0001){
    vec3 viewWS=inverseTransformDirection(geometryViewDir,viewMatrix);
    vec3 ray=reflect(-viewWS,nSuit);
    float noV=clamp(dot(nSuit,viewWS),0.,1.);
    vec3 soft=cityReturn(nSuit,0.);
    vec3 sheen=cityReturn(ray,1.);
    vec3 fresnel=material.specularColor+(vec3(.72)-material.specularColor)*pow(1.-noV,5.);
    float confidence=hCityWeight*vBodyShade.y;
    reflectedLight.indirectDiffuse+=material.diffuseColor*soft*confidence;
    reflectedLight.indirectSpecular+=mix(sheen,soft,.74*material.roughness)*fresnel*
      (1.-.52*material.roughness)*confidence;
    #ifdef USE_SHEEN
      sheenSpecularIndirect+=sheen*material.sheenColor*(.22+.61*pow(1.-noV,2.))*confidence;
    #endif
  }
`
