import {actorLookup} from './flow'
/**
 * Jittered HDR resolve. Reproject the depth sample through the previous
 * jittered view. Neighbourhood clipping happens in opposing colour axes so
 * a bright red moving hand cannot leave a red tail across a grey building.
 */
export const temporalShader=/* glsl */`
varying vec2 tc;
uniform sampler2D history;
uniform sampler2D picture;
uniform sampler2D depths;
uniform mat4 reprojection;
uniform vec2 planes;
uniform vec2 texel;
uniform vec2 jitter;
uniform float weight;
${actorLookup}
vec3 opponent(vec3 c) {
  return vec3(.25*c.r+.5*c.g+.25*c.b,c.r-c.b,c.g-.5*(c.r+c.b));
}
vec3 rgb(vec3 c) {
  float middle=c.x-.5*c.z;
  return vec3(middle+.5*c.y,c.x+.5*c.z,middle-.5*c.y);
}
vec3 sampleAt(vec2 q){
  vec3 c=max(vec3(0.),texture2D(picture,q).rgb);
  vec3 l=opponent(c);
  return l/(1.+l.x);
}
float metric(float d) {
  return planes.x*planes.y/max(.001,planes.y-d*(planes.y-planes.x));
}
void main() {
  float d=texture2D(depths,tc).x;
  vec4 prev=reprojection*vec4(tc*2.-1.,d*2.-1.,1.);
  vec2 htc=(prev.xy/max(.0001,prev.w))*.5+.5;
  float strength=weight;
  float historicalZ=metric(prev.z/prev.w*.5+.5);
  float animated=0.;
  #ifdef ACTOR_FLOW
    vec4 motion=actorMotion(tc,metric(d));
    if(motion.a>.0){
      animated=1.;
      htc=tc+motion.xy;
      historicalZ=motion.w;
    }
  #endif
  if(any(greaterThan(abs(htc-.5),vec2(.49999)))||(prev.w<=0.&&animated==0.))strength=0.;
  vec3 current=sampleAt(tc);
  if(strength>.001){
    vec4 old=texture2D(history,htc);
    vec3 h=opponent(old.rgb);
    h/=1.+h.x;
    vec3 low=current,high=current;
    vec3 sum=current,sum2=current*current;
    for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
      if(i==0&&j==0)continue;
      vec3 s=sampleAt(tc+texel*vec2(float(i),float(j)));
      sum+=s;
      sum2+=s*s;
      low=min(low,s);
      high=max(high,s);
    }
    vec3 mean=sum*(1./9.);
    vec3 deviation=sqrt(max(vec3(.0000001),sum2*(1./9.)-mean*mean));
    float nearSample=1.-smoothstep(4.,20.,metric(d));
    float shift=length((tc-htc-jitter)/texel);
    float moving=smoothstep(.06,2.4,shift);
    float discrepancy=abs(old.a-log2(historicalZ));
    float disocclusion=smoothstep(.015,.27,discrepancy);
    // A rapidly moving but correctly tracked sleeve should keep the
    // same subpixel history as a stationary surface. Reject old poses when
    // a turn uncovers a different surface or the velocity changes sharply.
    float unreliable=smoothstep(10.,39.,shift);
    strength*=1.-moving*mix(.24+.67*nearSample,.088+.26*unreliable,animated);
    strength*=1.-disocclusion*mix(.28,1.,max(animated,moving));
    vec3 extent=mix(1.73,.93,moving)*deviation;
    vec3 lo=max(low,mean-extent);
    vec3 hi=min(high,mean+extent);
    vec3 mid=.5*(lo+hi);
    vec3 span=max(.5*(hi-lo),vec3(.0007));
    vec3 rel=abs((h-mid)/span);
    h=mid+(h-mid)/max(1.,max(rel.x,max(rel.y,rel.z)));
    strength*=1.-smoothstep(.032,.26,abs(current.x-h.x))*.41*moving;
    current=mix(current,h,strength);
  }
  gl_FragColor=vec4(max(vec3(0.),rgb(current)/max(.001,1.-current.x)),log2(metric(d)));
}
`

/**
 * Multi-scale screen-space ambient obscurance and single-bounce irradiance.
 * Integrate around the view-space surface rather than just comparing Z,
 * which would otherwise dirty light-facing slopes and the silhouette.
 */
export const indirectShader=/* glsl */`
varying vec2 tc;
uniform sampler2D picture;
uniform sampler2D depths;
uniform vec2 texel;
uniform vec2 planes;
uniform vec2 frustum;
uniform float phase;
vec3 positionAt(vec2 p){
  // The half-resolution pass otherwise fetches along depth texel edges.
  // Integer coordinates keep the depth and reconstructed ray on the same
  // pixel, avoiding alternating false surface slopes across flat streets.
  ivec2 size=textureSize(depths,0);
  ivec2 px=clamp(ivec2(floor(p*vec2(size)+.001)),ivec2(0),size-1);
  float d=texelFetch(depths,px,0).x;
  float z=planes.x*planes.y/max(.001,planes.y-d*(planes.y-planes.x));
  vec2 center=(vec2(px)+.5)*texel;
  return vec3((center*2.-1.)*frustum,-1.)*z;
}
vec3 differential(vec3 center,vec2 uv,vec2 delta){
  vec3 a=positionAt(uv+delta)-center;
  vec3 b=center-positionAt(uv-delta);
  if(dot(a,a)<1e-13) return b;
  if(dot(b,b)<1e-13) return a;
  return abs(a.z)<abs(b.z)?a:b;
}
void main(){
  // Use the same footprint as the reconstruction below, even on odd sizes.
  vec2 base=min((floor(gl_FragCoord.xy)*2.+1.5)*texel,1.-.5*texel);
  vec3 p=positionAt(base);
  float z=-p.z;
  if(z>1360.){
    gl_FragColor=vec4(0.,0.,0.,log2(z));
    return;
  }
  vec3 N=normalize(cross(differential(p,base,vec2(texel.x,0.)),differential(p,base,vec2(0.,texel.y))));
  float radius=clamp(z*.097,.082,29.);
  vec2 ring=.5*radius/(z*frustum);
  float noise=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
  float angle=noise*1.2566+phase*.3;
  vec2 axis=vec2(cos(angle),sin(angle));
  #ifdef FULL
    const int rays=18;
  #else
    const int rays=10;
  #endif
  float shadow=0.;
  vec3 bounce=vec3(0.);
  float inv=1./radius;
  for(int i=0;i<rays;i++){
    float scale=(float(i)+.45)/float(rays);
    vec2 delta=axis*ring*(.038+.962*scale*scale);
    vec2 point=base+delta;
    vec3 v=positionAt(point)-p;
    float range=max(.00001,length(v));
    float cosAngle=max(0.,dot(N,v)/range-.082);
    float a=cosAngle*(1.-smoothstep(.15,1.28,range*inv));
    shadow+=a;
    bounce+=min(texture2D(picture,point).rgb,vec3(1.4))*a;
    axis=mat2(-.737369,.675490,-.675490,-.737369)*axis;
  }
  float k=1./float(rays);
  float fade=1.-smoothstep(490.,1360.,z);
  float obscured=(1.-exp(-3.75*shadow*k))*fade;
  vec3 hue=bounce/(.0001+shadow);
  // Opponent colour encodes the slight warm or cool bias in bounce.
  gl_FragColor=vec4(obscured,obscured*(hue.r-hue.g),obscured*(hue.b-hue.g),log2(z));
}
`

export const indirectSample=/* glsl */`
uniform sampler2D indirect;
vec3 diffuseEnvironment(vec3 color,float metric){
  if(metric>1360.)return color;
  vec3 sum=vec3(0.);
  float weight=.002;
  // Reject individual taps across a depth edge. Filtering depth first
  // invents a third surface at foreground silhouettes and leaves bright gaps.
  vec2 ij=(tc/texel-1.5)*.5;
  vec2 f=fract(ij);
  ivec2 origin=ivec2(floor(ij)),edge=textureSize(indirect,0)-1;
  float target=log2(metric);
  for(int j=0;j<2;j++) for(int i=0;i<2;i++) {
    ivec2 q=clamp(origin+ivec2(i,j),ivec2(0),edge);
    vec4 v=texelFetch(indirect,q,0);
    vec2 region=mix(1.-f,f,vec2(float(i),float(j)));
    float w=exp(-abs(target-v.a)*41.)*region.x*region.y;
    weight+=w;
    sum+=w*v.rgb;
  }
  vec3 ind=sum/weight;
  color*=max(vec3(.16),1.-ind.x*vec3(.75,.73,.67)+.32*vec3(ind.y,0.,ind.z));
  return color;
}
`
