/** Reserved span.x on horizontal deck faces, separate from casings and
 * roof props which can reuse the same waterproofing atlas tiles. */
export const DECK=254
/** Moving fan blades store local radial offsets in their otherwise unused UV. */
export const ROTOR=255

export const surveyGLSL=/* glsl */`
#if !defined(CITY_SIMPLE) && !defined(CITY_TRIM)
uniform highp sampler2DArray uRoofPages;
uniform vec4 uRoofIndex[16];
vec3 surveyAlbedo(vec3 base,float distanceToEye,vec2 gu,vec2 gv){
  // Keep the light, sharpness and waterproofing pattern of the material
  // underfoot. Transfer larger-scale surface colour before live lighting.
  vec2 world=vWorld.xz*(1./256.);
  ivec2 tile=ivec2(floor(world));
  int layer=(tile.x&3)+4*(tile.y&3);
  vec4 index=uRoofIndex[layer];
  if(index.z<=.001 || any(notEqual(tile,ivec2(index.xy))))return base;
  vec2 p=fract(world);
  int mask=int(index.w);
  vec4 fade=vec4(mask&63,(mask>>6)&63,(mask>>12)&63,(mask>>18)&63)/63.;
  vec4 edge=vec4(p.x,1.-p.x,p.y,1.-p.y);
  vec4 w=mix(min(fade,vec4(index.z)),vec4(index.z),smoothstep(vec4(0.),vec4(.042),edge));
  float support=min(min(w.x,w.y),min(w.z,w.w));
  vec2 uv=(p*960.+32.)/1024.;
  // A grazing pixel can cover tens of metres. Keep the filter footprint
  // inside this page's true overlapping border even across a slot change.
  const float scale=960./(1024.*256.);
  vec2 du=gu*scale,dv=gv*scale;
  float width=max(length(du),length(dv));
  float cap=min(1.,.022/max(.000001,width));
  vec3 picture=textureGrad(uRoofPages,vec3(uv,float(layer)),du*cap,dv*cap).rgb;
  if(any(isnan(picture))||any(isinf(picture)))return base;
  float grain=clamp(dot(base,vec3(.23,.68,.09))/.192,.48,1.44);
  float height=smoothstep(5.,16.,vPanel.z);
  float reach=1.-smoothstep(278.,359.,distanceToEye);
  float detail=smoothstep(8.,87.,distanceToEye);
  float amount=mix(.12,.89,detail)*support*height*reach;
  return mix(base,picture*mix(1.,grain,.46-.2*detail),amount);
}
#endif
`
