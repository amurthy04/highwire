import {districtTraceGLSL} from './trace'

/** Glass sees the same HDR cloud radiance as the main environment. A pair
 * of photographic probes covers the skyline below it. High settings trace
 * local obstructions against the measured building masses before shading. */
export const glassGLSL = /* glsl */ `
vec3 reflection(vec3 ray, float elevation, float lod) {
  float up=saturate(ray.y);
  float toward=saturate(dot(ray,uDirection));
  float warm=toward*toward;
  #if defined(CITY_LOW)
    vec3 rgb=mix(vec3(.97,1.03,1.11),vec3(.14,.39,.77),sqrt(up));
    rgb=mix(rgb,vec3(1.85,1.0,.39),warm*warm*(.53+.31*dusk));
    vec3 ground=mix(vec3(.079,.104,.13),vec3(.33,.29,.26),warm);
    vec3 env=mix(ground,rgb,smoothstep(-.21,.35,ray.y+.001*elevation));
    env*=mix(vec3(1.),vec3(.11,.19,.36),night);
    return mix(env,vec3(.67,.82,1.)*dot(env,vec3(.17,.32,.11)),.78*storm);
  #else
    vec2 uv=vec2(atan(ray.z,ray.x)/(2.*PI),asin(clamp(ray.y,-1.,1.))/PI)+.5;
    float h=smoothstep(15.,138.,elevation);
    uv.y=clamp(uv.y+(h-.5)*.104,.04,.96)*.5;
    vec3 high=textureLod(uReflection,uv,lod).rgb;
    vec3 low=textureLod(uReflection,uv+vec2(0.,.5),lod).rgb;
    vec3 photo=mix(low*.77,high*1.04,h);
    photo*=mix(vec3(.88,.95,1.08),vec3(1.35,1.03,.85),warm);
    photo*=mix(vec3(1.),vec3(.81,.669,.605)+warm*vec3(.63,.26,.04),dusk);
    photo*=mix(vec3(1.),vec3(.13,.21,.33),night);
    photo=mix(photo,vec3(.71,.84,1.)*dot(photo,vec3(.17,.32,.11)),.72*storm);
    // Rays below sky level still catch a broad warm band reflected off
    // sunlit parapets. Follow the sun azimuth and fade through cloud cover.
    float sunsetBand=warm*warm*exp(-abs(ray.y+.035)*7.);
    photo+=vec3(.27,.116,.042)*sunsetBand*dusk*(1.-night)*(1.-storm);
    float horizon=mix(.31,.03,h);
    float openSky=smoothstep(horizon-.106,horizon+.196,ray.y);
    if (openSky<.01) return photo;
    #ifdef USE_FOG
      vec3 haze=fogColor;
    #else
      vec3 haze=vec3(.73,.81,.93);
    #endif
    vec3 sky=reflectedSky(ray,uDirection,haze,max(.83,lod-.52));
    return mix(photo,sky,openSky);
  #endif
}

#ifdef CITY_FULL
${districtTraceGLSL}
vec3 localReflection(vec3 env, vec3 normal, vec3 ray, float dist, float weight) {
  vec3 origin=vWorld+normal*.45;
  vec3 hit,n;
  vec4 metric;
  float style,boardSeed;
  float best=districtRay(origin,ray,.96,hit,n,metric,style,boardSeed);
  if(style<0.) return env;
  if(style>=64.) {
    vec2 coord=vec2(hit.x/metric.z*.5+.5,hit.y/metric.w);
    vec3 display=signRadiance(style,coord,boardSeed,clamp(log2(.061*(dist+best)),1.,4.3));
    return mix(env,.68*display,weight*(1.-smoothstep(89.,244.,best))*(1.-smoothstep(103.,270.,dist)));
  }
  float roof=n.y;
  n=mix(n,vec3(0.,1.,0.),roof);
  float bays=max(1.,floor(2.*metric.z/metric.x+.5));
  vec2 uv=vec2((hit.x/metric.z*.5+.5)*bays,hit.y/metric.y);
  vec2 atlas=(vec2(mod(style,8.),7.-floor(style/8.))+.0416667)*.125;
  float blur=clamp(2.68+log2(.017*(dist+best)+.71),2.43,5.89);
  vec4 panel=textureLod(uBays,bayUV(atlas,uv,.085),blur);
  vec3 point=origin+ray*best;
  vec2 visible=districtLight(point+n*1.93);
  #if NUM_DIR_LIGHTS > 0
    vec3 beam=directionalLights[0].color*RECIPROCAL_PI;
  #else
    vec3 beam=uSun*(1.-night);
  #endif
  vec3 light=vec3(.204,.25,.31)*visible.x*(1.-.72*night)+beam*visible.y*saturate(dot(n,uDirection));
  vec3 base=mix(panel.rgb,vec3(.212,.209,.198),roof);
  // The second bounce carries the orientation of the reflected tower.
  // Reuse the local hits rather than recursing through the box tree.
  vec3 second=reflect(ray,n);
  float sunFacing=saturate(dot(second,uDirection));
  float glow=sunFacing*sunFacing*smoothstep(-.51,.13,second.y);
  vec3 reflected=mix(vec3(.049,.078,.105),vec3(.183,.252,.336),smoothstep(-.25,.37,second.y));
  reflected+=vec3(.29,.143,.054)*glow*glow*dusk*(1.-storm);
  vec3 schedule=roomRand(vec3(floor(uv.x*.265),floor(uv.y),style+.64));
  vec3 glazed=mix(reflected,vec3(.012,.024,.045),night);
  glazed*=.84+.30*schedule.x;
  glazed+=vec3(.29,.164,.077)*(.37*dusk+.87*night)*smoothstep(.71,.935,schedule.y);
  vec3 nearby=mix(base*light,glazed,saturate(1.95*(1.-panel.a))*(1.-roof));
  float attenuation=(1.-smoothstep(97.,242.,best))*(1.-smoothstep(103.,270.,dist));
  return mix(env,nearby,weight*attenuation);
}
#endif
`
