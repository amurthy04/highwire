/**
 * The same environment is visible to both the lens and the facades.
 * Texture RGB stores log2(1+16L)/8. Explicit LOD avoids the derivative
 * discontinuity of spherical UVs when the camera looks due west. The
 * finite solar disc is a separate emitter, not burnt into reflections.
 */
export const SKY_SCATTERING=/* glsl */`
uniform sampler2D uCloud;
uniform sampler2D uGold;
uniform sampler2D uStorm;
uniform float dusk;
uniform float clock;
vec3 sampleSkyRadiance(sampler2D map,float u,float v,float lod) {
  vec3 c=textureLod(map,vec2(u,clamp(v,.001,.999)),lod).rgb;
  return (exp2(c*8.)-1.)*.0625;
}
vec3 reflectedSky(vec3 ray,vec3 sun,vec3 haze,float mip){
  float up=clamp(ray.y,0.,1.);
  float elevation=asin(up)*.63661977;
  float us=(atan(ray.z,ray.x)-atan(sun.z,sun.x))*.159154943;
  float beam=clamp(dot(ray,sun),0.,1.);
  float drift=.000063*clock;
  float stormScale=1.-.93*storm;
  // Perspective warp places the brightest opening in each cloud layer
  // at the illumination direction while preserving the horizon.
  float v=atan(3.55*up,max(.001,length(ray.xz)))*.63661977;
  float w=elevation*(.35+.65*smoothstep(.13,1.,elevation));
  vec3 cloud=sampleSkyRadiance(uCloud,us+.60034+drift,v,mip);
  vec3 gold=sampleSkyRadiance(uGold,us+.6118+.52*drift,w,mip);
  vec3 stormy=sampleSkyRadiance(uStorm,us+.637+drift*1.8,elevation,mip);
  vec3 day=mix(cloud*vec3(.75,.91,1.16),gold*vec3(.86,.97,1.2),.28);
  day*=mix(vec3(1.09,.99,.92),vec3(.49,.71,.98),pow(up,.58));
  vec3 skyTint=mix(vec3(.33,.58,1.12),vec3(1.26,.63,.31),pow(beam,7.));
  vec3 sunset=gold*mix(skyTint,vec3(.16,.32,.56),smoothstep(.13,.66,up)*.84);
  sunset+=cloud*vec3(.18,.24,.34)*.21;
  sunset+=vec3(.92,.26,.05)*pow(beam,5.)*exp(-4.7*elevation);
  vec3 sky=mix(day,sunset,dusk);
  sky+=vec3(1.8,.89,.37)*(.085*pow(beam,9.)+.55*pow(beam,96.));
  sky=mix(sky,vec3(.009,.017,.043)+vec3(.021,.041,.079)*min(sky,vec3(2.3)),night);
  vec3 rainSky=stormy*vec3(.324,.415,.565)*mix(1.,.097,night);
  rainSky+=vec3(.038,.060,.088)*(1.-.85*night);
  sky=mix(rainSky,sky,stormScale);
  sky=mix(haze,sky,smoothstep(-.052,.083,ray.y));
  sky+=vec3(.41,.16,.05)*pow(beam,4.)*(1.-night)*(1.-storm)*exp(-abs(ray.y)*9.);
  return sky;
}
vec3 environmentSky(vec3 ray,vec3 sun,vec3 haze) {
  return reflectedSky(ray,sun,haze,.0);
}
`
