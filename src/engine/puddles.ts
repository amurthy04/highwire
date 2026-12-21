/**
 * Wet asphalt is marked in the spare alpha of the floating point camera
 * buffer. Negative values can't collide with ordinary opacity or with the
 * log depth stored in a different attachment by temporal reconstruction.
 * Trace the immediate surroundings over the distant panorama and actual LED
 * rectangles. A miss leaves both of those reflections intact.
 */
export const wetPaving=/* glsl */`
#ifdef FULL
uniform sampler2D surfaceFilm;
uniform mat4 eyeToWorld;
uniform vec3 worldUp;
uniform float puddleClock;
vec2 puddleProject(vec3 p) {
  return .5+.5*p.xy/(max(.01,-p.z)*frustum);
}
vec2 gritHash(vec2 p){
  vec3 q=fract(p.xyx*vec3(.1031,.1099,.11369));
  q+=dot(q,q.yzx+31.32);
  return fract((q.xx+q.yz)*q.zy);
}
// Couple ring radius to time at a *world-space* location, so ripples stay
// in place as the player turns. Impacts are rare, short lived and small.
vec2 impacts(vec2 p,float clock){
  vec2 cell=floor(p),seed=gritHash(cell);
  vec2 d=fract(p)-(.25+.5*seed);
  float r=length(d);
  float t=fract(clock*(.56+.67*seed.y)+seed.x*13.);
  float rim=(r-t*.41);
  float wave=exp(-620.*rim*rim)*sin(72.*rim);
  return (d/max(.002,r))*wave*(1.-smoothstep(.31,.84,t))*(1.-smoothstep(.15,.28,r));
}
vec3 wetReflection(vec3 body,vec3 point,vec3 slope){
  float pool=-texture2D(surfaceFilm,tc).a;
  float distanceToRoad=-point.z;
  if(pool<.022||distanceToRoad>62.)return body;
  // The camera can face the underside of a bridge or skim a curb.
  vec3 n=slope*inversesqrt(max(1.e-16,dot(slope,slope)));
  if(dot(n,worldUp)<.76)return body;
  vec3 v=normalize(point);
  vec2 loc=(eyeToWorld*vec4(point,1.)).xz;
  vec2 swell=sin(loc*.94+loc.yx*.182+sin(loc.yx*2.17)+puddleClock*.22);
  vec2 normalShift=swell*(.0013+.003*(1.-pool));
  if(distanceToRoad<13.){
    vec2 waves=impacts(loc*2.62,puddleClock)+impacts(loc.yx*3.67,puddleClock+.37).yx;
    normalShift+=waves*storm*.029*(1.-smoothstep(7.,13.,distanceToRoad));
  }
  n=normalize(mix(worldUp,n,.8)+vec3(normalShift,0.).xzy*mat3(eyeToWorld));
  vec3 R=reflect(v,n);
  float grazing=pow(max(0.,1.+dot(v,n)),4.);
  float strength=(.068+.405*grazing)*(.46+.79*pool);
  strength*=wet*(1.-smoothstep(31.,62.,distanceToRoad));
  vec3 origin=point+n*(.025+.0018*distanceToRoad);
  float lo=.055,hi=lo+.081+.008*distanceToRoad;
  for(int i=0;i<29;i++){
    vec3 q=origin+R*hi;
    vec2 uv=puddleProject(q);
    if(q.z>-.09||any(greaterThan(abs(uv-.5),vec2(.499))))break;
    float sceneDepth=distanceAt(uv);
    if(-q.z>sceneDepth) {
      // Refine the first crossing in metres, then reject any silhouette
      // that jumps past the allowed thickness of the reflected geometry.
      for(int j=0;j<5;j++){
        float mid=(lo+hi)*.5;
        vec3 m=origin+mid*R;
        if(-m.z>distanceAt(puddleProject(m)))hi=mid;
        else lo=mid;
      }
      q=origin+hi*R;
      uv=puddleProject(q);
      float error=max(0.,-q.z-distanceAt(uv));
      float confidence=1.-smoothstep(.064+.006*hi,.27+.029*hi,error);
      confidence*=smoothstep(.0,.055,.5-max(abs(uv.x-.5),abs(uv.y-.5)));
      confidence*=smoothstep(.095,.33,hi)*(1.-smoothstep(30.,68.,hi));
      if(confidence<.003)break;
      vec2 spread=texel*(1.65+min(15.,hi*.82))*(1.06-.94*pool);
      vec2 a=vec2(spread.x*.43,spread.y);
      vec2 b=vec2(spread.x*.94,-spread.y*.44);
      vec3 reflected=texture2D(picture,uv).rgb*.32;
      reflected+=.17*(texture2D(picture,uv+a).rgb+texture2D(picture,uv-a).rgb
                    +texture2D(picture,uv+b).rgb+texture2D(picture,uv-b).rgb);
      reflected=min(vec3(3.5),max(vec3(0.),reflected));
      return mix(body,reflected*vec3(.86,.92,.98),strength*confidence);
    }
    lo=hi;
    hi=hi*1.213+.063;
  }
  return body;
}
#endif
`
