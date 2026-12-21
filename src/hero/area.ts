import { DataTexture, HalfFloatType, LinearFilter, RGBAFormat } from 'three'
import { RectAreaLightTexturesLib } from 'three/addons/lights/RectAreaLightTexturesLib.js'

let cosine: DataTexture|undefined
/** Heitz et al., Real-Time Polygonal-Light Shading with Linearly Transformed
 * Cosines. Pack Three's two half-float tables into one bilinear lookup so
 * the suit only needs one extra fragment texture unit. LTC_Uv includes
 * the half texel inset, so a lobe cannot leak into the other half. */
export function areaTable(){
  if(cosine)return cosine
  const {LTC_HALF_1,LTC_HALF_2}=RectAreaLightTexturesLib.init()
  const data=new Uint16Array(64*128*4)
  for(const [i,map] of [LTC_HALF_1,LTC_HALF_2].entries()){
    const values=map.image.data
    data.set(values,i*64*64*4)
  }
  const table=new DataTexture(data,64,128,RGBAFormat,HalfFloatType)
  table.minFilter=table.magFilter=LinearFilter
  table.name='Rectangular GGX area lights'
  table.needsUpdate=true
  cosine=table
  return cosine
}

/** Pixel-space response on the moving model. The material's tangents and
 * specular colour vary across cloth, boot panels, seams and the visor.
 * The rectangles are the actual emissive display meshes, in world metres.
 * The diffuse term remains in the shared district transport model. */
export const rectangleResponse=/* glsl */ `
  if(uBoardCount>0 && vProbeBase.z< -682. && vProbeBase.z> -1440. && abs(vProbeBase.x)<308.) {
    vec3 eyeWS=inverseTransformDirection(geometryViewDir,viewMatrix);
    vec3 surfaceWS=nSuit;
    float r=material.roughness;
    #ifdef USE_ANISOTROPY
      // Project the longer GGX axis into the plane of incidence.
      float lateral=dot(geometryViewDir,material.anisotropyT);
      float grazing=1.-pow2(dot(geometryViewDir,normal));
      float across=lateral*lateral/max(.001,grazing);
      r=sqrt(mix(pow2(r),material.alphaT,.31+.42*min(across,1.)));
    #endif
    // The optical cover sits in front of the perforated backing fabric.
    if(hLens>.5){
      surfaceWS=inverseTransformDirection(nonPerturbedNormal,viewMatrix);
      r=.11;
    }
    // LTC_Evaluate uses the projected eye direction as one basis axis.
    // Normal incidence needs a stable perpendicular for that limiting case.
    if(abs(dot(eyeWS,surfaceWS))>.999996){
      vec3 pole=abs(surfaceWS.y)>.96?vec3(1,0,0):vec3(0,1,0);
      eyeWS=normalize(eyeWS+cross(surfaceWS,pole)*.002);
    }
    vec2 st=LTC_Uv(surfaceWS,eyeWS,r)*vec2(1.,.5);
    vec4 coeff=textureLod(hArea,st,0.);
    vec2 fit=textureLod(hArea,st+vec2(0.,.5),0.).xy;
    mat3 transform=mat3(vec3(coeff.x,0.,coeff.y),vec3(0.,1.,0.),vec3(coeff.z,0.,coeff.w));
    vec3 f0=mix(material.specularColor,vec3(.058),hLens);
    vec3 fresnel=f0*fit.x+(vec3(material.specularF90)-f0)*fit.y;
    vec3 radiance=vec3(0.);
    vec3 soft=vec3(0.);
    for(int i=0;i<12;i++){
      if(i>=uBoardCount)break;
      vec3 center=uBoardCenter[i].xyz-vProbeBase;
      vec4 frame=uBoardFrame[i];
      float dist2=dot(center,center);
      if(dist2>=32000. || center.x*frame.y-center.z*frame.x<=.004)continue;
      vec3 w=.5*frame.z*vec3(frame.x,0.,frame.y);
      vec3 h=vec3(0.,.5*frame.w,0.);
      // Reject a wholly hidden rectangle before the spherical integral.
      if(dot(center,surfaceWS)+abs(dot(w,surfaceWS))+abs(dot(h,surfaceWS))<=0.)continue;
      vec3 quad[4];
      quad[0]=center-w-h;
      quad[1]=center+w-h;
      quad[2]=center+w+h;
      quad[3]=center-w+h;
      vec3 lobe=LTC_Evaluate(surfaceWS,eyeWS,vec3(0.),transform,quad);
      vec3 source=uBoardLumen[i].rgb*(1.-smoothstep(6500.,32000.,dist2));
      radiance+=lobe*source;
      #ifdef USE_SHEEN
        // The wider, off-specular cloth lobe is integrated at the aperture
        // centre using its projected solid angle, just like the fill.
        vec3 L=normalize(center);
        float lit=saturate(dot(L,surfaceWS));
        float face=max(0.,L.x*frame.y-L.z*frame.x);
        float solid=uBoardCenter[i].w/(dist2+RECIPROCAL_PI*uBoardCenter[i].w);
        if(lit>.001&&dot(eyeWS,L)>-.9999){
          soft+=source*(solid*face*lit)*BRDF_Sheen(L,eyeWS,surfaceWS,material.sheenColor,material.sheenRoughness);
        }
      #endif
    }
    float power=1.66+2.91*hDusk+6.69*hNight;
    vec3 glint=radiance*power*fresnel;
    reflectedLight.indirectSpecular+=glint*sqrt(vBodyShade.y)*(1.-.79*hLens);
    #ifdef USE_SHEEN
      sheenSpecularDirect+=soft*power;
    #endif
  }
`
