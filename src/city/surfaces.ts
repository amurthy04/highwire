/**
 * Read the same measured field used for district shadows from several
 * neighbouring points. Distances are in metres. For a facade, sample only
 * its outward hemisphere, so the building cannot occlude itself. A sunlit
 * opposite wall contributes a warm, diffuse bounce along narrow streets.
 */
export const surfacesGLSL = /* glsl */ `
uniform sampler2D uWear;
vec2 horizonSample(vec2 offset, float radius) {
  vec3 sampleField=textureLod(uDistrictMap,districtUV(vWorld.xz+offset*radius),0.).rgb;
  float difference=sampleField.r*510.+uDistrictFloor-vWorld.y;
  float height=max(0.,difference-.9);
  float shelter=height/(height+radius);
  float illuminated=smoothstep(-12.,2.,(sampleField.r-sampleField.g)*510.);
  return vec2(shelter,shelter*illuminated);
}

vec2 surroundings(vec3 n, float distanceToEye) {
  #if defined(CITY_SIMPLE)
    return vec2(0.);
  #else
    vec2 uv=districtUV(vWorld.xz);
    float edge=max(abs(uv.x-.5),abs(uv.y-.5));
    float weight=(1.-smoothstep(.39,.49,edge))*(1.-smoothstep(410.,930.,distanceToEye));
    if (weight<.001) return vec2(0.);
    vec2 h;
    if (n.y>.54) {
      h=.25*(horizonSample(vec2(1.,0.),3.1)+horizonSample(vec2(-1.,0.),3.1)
        +horizonSample(vec2(0.,1.),3.1)+horizonSample(vec2(0.,-1.),3.1));
      h.y*=.53;
    } else {
      vec2 right=vec2(n.z,-n.x);
      vec2 a=n.xz*.72+right*.69;
      vec2 b=n.xz*.72-right*.69;
      vec2 closeWalls=.5*(horizonSample(a,4.2)+horizonSample(b,4.2));
      vec2 opposite=.48*horizonSample(n.xz,24.)+.26*(horizonSample(a,28.)+horizonSample(b,28.));
      vec2 distant=horizonSample(n.xz,53.);
      h=.36*closeWalls+.41*opposite+.23*distant;
      h.y*=.16+.84*saturate(dot(-n.xz,uDirection.xz));
    }
    return weight*h;
  #endif
}

vec3 surfaceWear(vec3 n,vec3 side,float distanceToEye,float seed) {
  #if defined(CITY_SIMPLE)
    return vec3(.5);
  #else
    vec2 basis=abs(n.y)<.24?vec2(dot(vWorld,side),vWorld.y):vWorld.xz;
    vec2 origin=seed*vec2(.164713,.83471);
    vec2 scale=vec2(.041,.0321);
    vec2 gu=dFdx(basis),gv=dFdy(basis);
    vec3 coarse=textureGrad(uWear,basis*scale+origin,gu*scale,gv*scale).rgb;
    vec3 fine=textureGrad(uWear,basis*.208-origin,gu*.208,gv*.208).rgb;
    vec3 patina=textureGrad(uWear,basis*.0128-origin.yx,gu*.0128,gv*.0128).rgb;
    vec3 masks=vec3(.49*coarse.r+.24*fine.r+.27*patina.r,
       .55*coarse.g+.15*fine.g+.30*patina.g,
       .29*coarse.b+.71*fine.b);
    return mix(masks,vec3(.5),smoothstep(520.,1200.,distanceToEye));
  #endif
}

vec3 weather(vec3 base,vec3 n,vec3 masks,float style,float height) {
  float vertical=1.-abs(n.y);
  float roof=float(style>=40. && style<48.);
  float modern=float(style>=16. && style<24.);
  float stained=1.-smoothstep(.16,.56,masks.g);
  float cap=1.-smoothstep(.0,.84,vSpan.y-vUV.y);
  float damp=1.-smoothstep(0.,5.4,height);
  float border=1.-smoothstep(0.,.52,min(vUV.x,vSpan.x-vUV.x));
  float runoff=stained*(.21+.47*cap+.22*damp+.25*border)*vertical;
  float dust=(masks.r-.514)*(.72+.27*roof)+(masks.b-.52)*(.38+.33*roof);
  float soot=runoff+max(0.,.43-masks.b)*.58+.14*damp;
  // Smooth painted siding sheds rain. Preserve the variation in the
  // original cladding, with less of the deep masonry stain pattern.
  float painted=float(style==24. || style==39. || style==62.);
  float level=mix(1.,.52,modern)*mix(1.,.31,painted);
  vec3 dark=vec3(.73,.79,.86);
  float patina=clamp(1.+dust*level,.57,1.39);
  return base*patina*(1.-dark*min(.64,soot*level));
}

// A harbour pixel can contain a floor and several bays. Keep correlations
// across neighbouring suites when individual lamps are no longer resolved.
vec3 litSuite(vec2 group,float wing,float schedule,float tint) {
  vec3 tenant=roomRand(vec3(group,wing));
  float on=smoothstep(.78,.95,tenant.x+schedule);
  float temperature=smoothstep(.22,.87,.52*tint+.48*tenant.z);
  vec3 colour=mix(vec3(1.,.487,.19),vec3(.667,.83,1.),temperature);
  return colour*(.009+on*(.19+.86*tenant.y*tenant.y));
}

vec3 cityLights(vec2 bays,vec2 pixel,float wing,float parcel,float style) {
  // Integrate the pixel box against the four suites straddling it. The
  // transitions stay anchored to the tower as the camera slides past.
  vec3 policy=roomRand(vec3(parcel,2.32,8.1));
  bool curtain=style>=16. && style<24.;
  vec2 size=vec2(floor(1.+policy.x*(curtain?2.86:1.67)),1.);
  // Single-pane bays are half the width of a paired office bay. Keep
  // the actual widths of rooms consistent across both cladding types.
  if(style==16.||style==20.)size.x*=2.;
  vec2 p=(bays+floor(size*policy.yz))/size;
  vec2 width=clamp(pixel/size,vec2(.002),vec2(1.));
  vec2 first=floor(p-.5*width);
  vec2 f=saturate((p+.5*width-first-1.)/width);
  float schedule=.053+.236*policy.z+(curtain?.024:.064);
  // Lease boundaries and floor schedules remain continuous around corners.
  vec2 hours=vec2(roomRand(vec3(parcel,first.y,7.42)).x,
                  roomRand(vec3(parcel,first.y+1.,7.42)).x);
  vec2 occupancy=schedule+smoothstep(.17,.94,hours)*(curtain?.27:.13)-(curtain?.127:.059);
  float tint=policy.y*(curtain?.94:.75)+(curtain?.12:.0);
  vec3 a=litSuite(first,wing,occupancy.x,tint);
  vec3 b=litSuite(first+vec2(1.,0.),wing,occupancy.x,tint);
  vec3 c=litSuite(first+vec2(0.,1.),wing,occupancy.y,tint);
  vec3 d=litSuite(first+1.,wing,occupancy.y,tint);
  vec3 lamps=mix(mix(a,b,f.x),mix(c,d,f.x),f.y);
  vec2 blur=smoothstep(vec2(1.14),vec2(2.92),pixel/size);
  vec3 mean=mix(vec3(.083,.042,.019),vec3(.049,.062,.079),tint)*(.52+1.22*policy.z);
  // At grazing angles the elevation can still resolve separate floors
  // long after rooms have merged across the width of the building.
  float row=.22+1.56*smoothstep(.19,.89,mix(hours.x,hours.y,f.y));
  return mix(mix(lamps,mean*row,blur.x),mean,blur.y);
}

// Analytic coverage of a thin strip seen through a pixel box. This keeps a
// 55 mm glazing cap from turning into a solid line when the camera pulls out.
float stripArea(float d,float halfWidth,float pixel) {
  float r=max(.0001,.5*pixel);
  return max(0.,min(r,halfWidth-d)-max(-r,-halfWidth-d))/(2.*r);
}

// Columns of the photographed bay atlas can contain one, two or three
// panes. Keep their gaskets, pressure bows and rain paths on the same grid.
float divisions(float style) {
  return style==16.||style==20.?1.:style==19.?3.:2.;
}
float transom(float style) {
  if(style==16.)return .789;
  if(style==17.)return .681;
  if(style==20.)return .881;
  if(style==22.)return .623;
  return .753;
}

vec3 curtainJoints(vec3 base,float style,vec2 uv,vec2 pixel,vec3 masks,
                   vec3 direct,vec3 fill,float grazing) {
  float panes=divisions(style);
  float x=fract(uv.x*panes+.5)-.5;
  float y=fract(uv.y+1.5-transom(style))-.5;
  float px=max(.0001,pixel.x*panes),py=max(.0001,pixel.y);
  float u=abs(x),v=abs(y);
  float horizontal=stripArea(y,.013,py);
  float vertical=stripArea(x,.018,px);
  float stop=max(vertical,horizontal);
  float reveal=max(stripArea(x,.069,px),stripArea(y,.046,py));
  float dust=(1.-smoothstep(.025,.096,u))*(.42+.58*masks.b)+
    .41*(1.-smoothstep(.009,.068,v));
  vec3 face=style==17.||style==19.||style==23.?vec3(.345,.332,.301):
    style==22.?vec3(.251,.172,.107):vec3(.089,.108,.121);
  float highlight=stripArea(x-.013,.005,px)+stripArea(y+.01,.004,py);
  vec3 cap=face*(fill+direct)*(.77+.34*masks.r);
  cap+=vec3(.105,.132,.16)*grazing;
  vec3 weathered=base*(1.-.29*reveal-.096*dust)+fill*(.027*dust);
  weathered=mix(weathered,cap,stop)+(.15*fill+.25*direct)*highlight;
  return mix(base,weathered,(1.-smoothstep(.16,.58,max(px,py))));
}
`
