import {RATE,STEP,STAGGER,FADE_IN,FADE_OUT,PLACARD} from './marquee'

// One Times Square's permanent two-line sign. Distance to each stroke is
// evaluated in letter widths, so the type holds up even beside the tower.
// Both the direct and reflected views use this lettering.
const titleGLSL=/* glsl */ `
#ifndef TIMES_SQUARE_TITLE
#define TIMES_SQUARE_TITLE
float signBend(vec2 p){
  float arc=abs(length(vec2(max(0.,abs(p.x)-.06),p.y-.225))-.225);
  return max(arc,min(p.x+.004,.289-p.y));
}
float squareStroke(vec2 p,int glyph) {
  vec2 a=abs(p);
  float stem=max(abs(p.x+.279),a.y-.45);
  if(glyph==0)return min(max(a.x,a.y-.45),max(a.x-.31,abs(p.y-.45))); // T
  if(glyph==1)return max(a.x,a.y-.45); // I
  if(glyph==2){ // M
    float slope=abs(.9*a.x-.435*p.y-.055);
    return min(max(abs(a.x-.3),a.y-.45),max(slope,max(a.x-.29,abs(p.y-.165)-.285)));
  }
  if(glyph==3){ // E
    float bars=min(max(a.x-.26,abs(a.y-.45)),max(abs(p.x+.036)-.21,a.y));
    return min(stem,bars);
  }
  if(glyph==4)return min(signBend(p),signBend(-p)); // S
  if(glyph==5){ // Q
    float loop=abs(length(max(vec2(0.),a-vec2(.03,.19)))-.26);
    float tail=max(abs(.773*p.x+.635*p.y+.107),abs(p.y+.413)-.128);
    return min(loop,tail);
  }
  if(glyph==6){ // U
    return max(p.y-.45,abs(length(vec2(max(0.,a.x-.024),min(0.,p.y+.19)))-.26));
  }
  if(glyph==7){ // A
    float legs=max(abs(.948*a.x+.318*p.y-.164),a.y-.45);
    return min(legs,max(abs(p.y+.15),a.x-.21));
  }
  // R
  float bowl=max(-.25-p.x,abs(length(vec2(max(0.,p.x-.057),p.y-.225))-.225));
  float leg=max(abs(.863*p.x+.505*p.y-.028),abs(p.y+.225)-.225);
  return min(stem,min(bowl,leg));
}
vec3 squareTitle(vec2 uv,float lod) {
  vec2 p=(clamp(uv,0.,1.)-.5)*vec2(7.36,3.38);
  bool upper=p.y>0.;
  float x=p.x+(upper?2.5:3.);
  int i=int(floor(x));
  int glyph=upper?i:(i==5?3:i+4);
  vec2 q=vec2(fract(x)-.5,p.y+(upper?-.637:.637));
  if(upper&&i==0)q.x-=.083;
  if(upper&&i==2)q.x+=.068;
  float d=squareStroke(q,glyph);
  bool ornament=upper&&(i<0||i>4);
  if(ornament)d=abs(abs(abs(p.x)-2.81)+abs(q.y)-.154);
  if(!upper&&(i<0||i>5))d=1.;
  float aa=clamp(exp2(lod)*.009,.002,.196);
  float ink=1.-smoothstep(.064-aa,.064+aa,d);
  float frame=abs(max(abs(p.x)-3.425,abs(p.y)-1.431));
  float rail=(1.-smoothstep(.016-aa,.016+aa,frame))*min(1.,.03/aa);
  vec3 base=mix(vec3(.008,.013,.039),vec3(.024,.074,.136),uv.y);
  vec3 lamp=upper&&!ornament?vec3(1.,.921,.73):vec3(1.,.586,.195);
  return base+lamp*ink+vec3(.96,.58,.18)*rail;
}
// Change matching regions of both screens at once. At the midpoint
// the two sides of the wipe still show different artwork.
float panelWipe(float fade,vec2 uv) {
  float onset=.92*clamp(.95*uv.x+.05*uv.y,0.,1.);
  return smoothstep(onset,onset+.08,fade);
}
#endif
`

/** Original street lettering and Times Square LED panels. */
export const displayGLSL = /* glsl */ `
uniform sampler2D uSigns;
${titleGLSL}

// Fine joints between LED cabinets. Fade the joints and row texture
// independently to avoid moiré at the far end of the square.
float ledPanels(vec2 p,float lod) {
  if(lod>=1.3)return 1.;
  vec2 st=abs(fract(p)-.5);
  float joint=smoothstep(.482,.5,max(st.x,st.y))*(1.-smoothstep(-.7,1.3,lod));
  float row=sin(150.796*p.y)*(1.-smoothstep(-1.8,-.87,lod));
  return 1.-.092*joint+.036*row;
}

vec3 creative(float n, vec2 uv, float lod) {
  vec2 tile=vec2(mod(n,4.),7.-floor(n*.25));
  float edge=max(0.,exp2(ceil(min(5.28,lod)))*.68-8.)/368.;
  vec2 st=tile+clamp(uv,vec2(edge),vec2(1.-edge))*(368./384.)+(8./384.);
  return textureLod(uSigns,st*vec2(.25,.125),min(lod,5.28)).rgb;
}

vec3 signRadiance(float style,vec2 uv,float seed,float lod) {
  if(style==${64+PLACARD}.)return squareTitle(uv,lod)*ledPanels(uv*vec2(13.,6.),lod)*(1.34+.58*night+.28*dusk);
  if(style>=102.) {
    float edge=min(fract(uv.x),1.-fract(uv.x));
    float joint=.43+.57*smoothstep(.003,.019,edge);
    vec3 red=style==102.?vec3(.926,.009,.027):vec3(.49,.011,.018);
    return red*joint*(.79+.49*night);
  }
  if(style>=96.) {
    vec3 neon=style==96.?vec3(1.,.056,.022):style==97.?vec3(1.,.53,.18):
      style==98.?vec3(.21,.66,1.):style==99.?vec3(.92,.96,1.):
      style==100.?vec3(.84,.093,.31):vec3(.05,.21,.45);
    float level=style==101.?.62:style==99.?1.67:2.58;
    if(style==96.)level*=.78+.18*sin(clock*1.8+seed);
    return level*neon*(.32+.68*night+.34*dusk);
  }
  float n=style-64.;
  bool animated=n<16.;
  vec3 board;
  if(animated) {
    float beat=clock*${RATE};
    float stride=mod(n,2.)>.5?${STEP}.:-${STEP}.;
    float lead=n+floor(beat)*stride+min(stride,0.);
    float pair=mod(floor(lead*.5)+1.,4.);
    float phase=beat+${STAGGER}*(2.*pair+(n<8.?1.:0.));
    float group=8.*floor(n*.125);
    float current=group+mod(n+floor(phase)*stride,8.);
    board=creative(current,uv,lod);
    float fade=smoothstep(${FADE_IN},${FADE_OUT},fract(phase));
    if(fade>.001)board=mix(board,creative(group+mod(current+stride,8.),uv,lod),panelWipe(fade,uv));
    // Slow, broad glints move across the housing. The micro LED structure
    // is visible at close range and integrated away at distance.
    float sweep=fract(.127*clock+seed*.41)*1.82-.4;
    board*=1.+.079*exp(-63.*pow(abs(uv.x+.22*uv.y-sweep),2.));
    board*=ledPanels(uv*(n<8.?vec2(14.,21.):vec2(20.,11.)),lod);
    board*=1.34+.58*night+.28*dusk;
  } else {
    board=creative(n,uv,lod);
    float lettering=smoothstep(.21,.57,dot(board,vec3(.24,.67,.09)));
    board*=mix(.67-.24*night,1.29+night*.71,lettering);
  }
  float edge=min(min(uv.x,1.-uv.x),min(uv.y,1.-uv.y));
  return board*(.73+.27*smoothstep(.0,.013,edge));
}

`

export const plazaGLSL = /* glsl */ `
uniform int uBoardCount;
uniform vec4 uBoardCenter[12];
uniform vec4 uBoardFrame[12];
uniform vec4 uBoardLumen[12];
uniform vec4 uBoardBlend[12];
// Bounded solid-angle approximation to one-sided rectangular area lights.
// Use a soft receiver for diffuse bounce and preserve the surface direction
// on the direct illumination. Night and dusk use different camera exposures.
vec3 plazaIrradiance(vec3 point,vec3 facing,float night,float dusk) {
  if(uBoardCount==0 || point.z> -682. || point.z< -1440. || abs(point.x)>308.)return vec3(0.);
  vec3 result=vec3(0.);
  for(int i=0;i<12;i++){
    if(i>=uBoardCount)break;
    vec4 source=uBoardCenter[i];
    vec4 frame=uBoardFrame[i];
    vec3 offset=source.xyz-point;
    float r2=dot(offset,offset);
    vec3 L=offset*inversesqrt(max(r2,.001));
    float outward=max(0.,L.x*frame.y-L.z*frame.x);
    float omega=source.w/(3.141593*r2+source.w);
    float incidence=max(0.,dot(facing,L));
    float bounced=.068+.032*max(0.,-facing.y);
    result+=uBoardLumen[i].rgb*(omega*outward*(incidence+bounced)*(1.-smoothstep(6500.,32000.,r2)));
  }
  return min(vec3(.88),result*(1.66+2.91*dusk+6.69*night));
}
`

export const wetBillboardGLSL=/* glsl */ `
uniform sampler2D uWetBillboards;
${titleGLSL}
vec3 boardSample(float n,vec2 uv,float mip){
  vec2 tile=vec2(mod(n,4.),7.-floor(n*.25));
  float edge=max(0.,exp2(ceil(mip))*.68-8.)/368.;
  vec2 st=tile+clamp(uv,vec2(edge),vec2(1.-edge))*(368./384.)+(8./384.);
  return textureLod(uWetBillboards,st*vec2(.25,.125),mip).rgb;
}
// Intersect a reflected view ray with the real display rectangles. Glass
// and film of rain use the same animated advertising atlas as the facade.
vec3 boardInPuddle(vec3 point,vec3 ray,float pool,float night){
  if(uBoardCount==0 || ray.y<.01)return vec3(0.);
  float nearest=181.,coverage=0.;
  // A rough wet surface reflects an angular lobe, not a delta function.
  // Project that lobe onto each rectangular emitter. At grazing angles the
  // upper and lower edges spread into the pavement by different amounts.
  vec2 footprint=vec2(.001);
  int which=-1;
  vec2 uv=vec2(0.);
  for(int i=0;i<12;++i){
    if(i>=uBoardCount)break;
    vec4 frame=uBoardFrame[i];
    vec3 center=uBoardCenter[i].xyz;
    vec2 N=vec2(-frame.y,frame.x);
    float d=dot(ray.xz,N);
    if(d>=-.024)continue;
    float t=dot(center.xz-point.xz,N)/d;
    if(t<=.05||t>=nearest)continue;
    vec3 hit=point+t*ray-center;
    vec2 st=vec2(dot(hit.xz,frame.xy),hit.y)/frame.zw;
    float cone=.012+.068*(1.-pool)*(1.-pool)+.013*(1.-pool);
    float blur=t*cone*inversesqrt(max(.038,abs(d)));
    vec2 halfCone=clamp(blur*vec2(.72,1.38)/max(vec2(.15),frame.zw),vec2(.009),vec2(.62));
    if(any(greaterThan(abs(st),.5+halfCone)))continue;
    vec2 spread=smoothstep(-halfCone,halfCone,vec2(.5)-abs(st))*
       smoothstep(-halfCone,halfCone,vec2(.5)+abs(st));
    float score=spread.x*spread.y;
    if(score<.018)continue;
    nearest=t;
    which=i;
    uv=st+.5;
    footprint=halfCone;
    coverage=score;
  }
  if(which<0)return vec3(0.);
  float mip=clamp(log2(240.*max(.001,min(footprint.x,footprint.y))),1.25,4.75);
  vec4 style=uBoardBlend[which];
  float tile=uBoardLumen[which].w;
  if(tile==${PLACARD}.) {
    vec3 title=mix(squareTitle(uv,mip),uBoardLumen[which].rgb,smoothstep(.012,.18,max(footprint.x,footprint.y)));
    return title*coverage*(1.46+.61*night)*(1.-smoothstep(96.,181.,nearest));
  }
  vec3 col=boardSample(tile,uv,mip);
  if(style.y>.002)col=mix(col,boardSample(style.x,uv,mip),panelWipe(style.y,uv));
  if(max(footprint.x,footprint.y)>.024) {
    vec2 v=vec2(.13,.58)*footprint;
    vec2 h=vec2(.63,-.19)*footprint;
    vec3 spread=boardSample(tile,uv-v,mip)+boardSample(tile,uv+v,mip)
      +boardSample(tile,uv-h,mip)+boardSample(tile,uv+h,mip);
    col=mix(col,.25*spread,.68*(1.-style.y));
  }
  return col*coverage*(1.46+.61*night)*(1.-smoothstep(96.,181.,nearest));
}
`
