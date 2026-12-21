import {TextureLoader, type Texture} from 'three'

// Four anonymous, generated material studies. Only the colour variation in
// registered patches is used. In particular, the source eyes, hair, silhouette,
// and backdrop can never substitute for a moving model in the street.
const complexion={value:null as Texture|null}
const loaded={value:0}
export function portraitMaps() {
  if(!complexion.value&&typeof document!=='undefined'){
    const tex=new TextureLoader().load('/street/pigment.png',()=>{loaded.value=1})
    tex.name='Registered facial pigmentation'
    // The lookup table uses image coordinates in pixels from the upper left.
    // Decode in the shader, where we also normalize to each albedo reference.
    tex.flipY=false
    tex.anisotropy=4
    complexion.value=tex
  }
  return {uComplexion:complexion,uPigment:loaded}
}

export const PORTRAIT = /* glsl */`
uniform highp sampler2D uComplexion;
uniform float uPigment;
// Layered fibres use the same rest coordinates on the skull, locks and
// loose tips. Resolve clumps before individual hairs and drop each scale
// separately when projection becomes too coarse for its spacing.
float alongComb=0.;
float crest=0.;
float pearl=0.;
float wiggle=0.;
float strandBand(float s,float width,float phase) {
  float a=floor(s);
  float j=fract(s);
  float f=commuterNoise(vec2(a,phase));
  float g=commuterNoise(vec2(a+1.,phase));
  return (mix(f,g,j*j*(3.-2.*j))-.5)*(1.-smoothstep(.25,1.27,width));
}
vec3 combDye(vec3 dye,vec3 q,float style,float eye){
  float scalp=style<.5?-.033:style<1.5?-.012:style<2.5?-.043:-.006;
  float y=q.y-eye;
  float h=y-.009;
  float tilt=style<.5?.16:style<1.5?-.43:style<2.5?.26:.05;
  float parting=13.*h-.18;
  // Roll the part through zero with a continuous derivative. A clipped
  // sine made the specular comb break into a stripe just above each ear.
  float lift=sin(clamp(parting,0.,3.14159))*smoothstep(0.,.40,parting);
  float theta=atan(q.x-.025*tilt*lift,scalp-q.z);
  
  float shoulder=1.-smoothstep(-.06,.026,y);
  float t=theta-tilt*lift*(.36+.64*max(0.,cos(theta)))+.041*sin(7.*theta+9.*y);
  t+=.021*sin(t*13.+h*35.)+.009*cos(t*7.+h*50.);
  t+=shoulder*(.042*sin(t*3.+h*26.)-.13*y);
  float span=max(.18,min(1.,length(vec2(q.x,scalp-q.z))*11.));
  float ray=31.*t;
  float w=fwidth(ray);
  float high=(1.-smoothstep(.32,1.,w));
  // Local offsets are stored in the shade phase rather than screen pixels.
  float root=strandBand(ray*.43,w*.43,style+31.);
  float tuft=strandBand(ray+.017*sin(y*132.),w,style+51.);
  float wisp=strandBand(ray*3.6+2.*tuft,w*3.6,style+109.);
  float fiber=strandBand(ray*10.6+1.3*tuft+.11*sin(q.y*83.),w*10.6,style+7.);
  float core=strandBand(ray*19.9+1.95*tuft+.38*wisp,w*19.9,style+47.);
  float finish=.39*root+.44*tuft+.63*wisp+.82*fiber+.62*core;
  float phase=.5+.5*sin(4.7*t+22.*y);
  float tip=pow(smoothstep(.069,.126,y),2.);
  float streak=smoothstep(.17,.48,wisp+.37*tuft+.07*root);
  vec3 shaft=dye*(1.+.23*streak)+vec3(.003,.0024,.0019);
  // Keep directional derivatives across the angular wrap out of the lobe.
  alongComb=ray;
  wiggle=.09*tuft+.06*root+.10*phase-.05;
  crest=high*(.56+.31*tuft+.19*wisp+.18*root)+.38*(1.-high);
  pearl=step(1.5,style)*step(style,2.5);
  shaft+=streak*mix(vec3(.016,.009,.005),vec3(.085,.073,.062),pearl);
  shaft*=exp2(finish*1.42);
  return shaft*(.95+.05*span+.10*tip);
}
// Two shifted longitudinal components approximate the cuticle and deeper
// fibre reflection. Reconstruct the projected tangent in view space from
// the gradients of the same comb used to light each lock.
vec3 combReflect(vec3 N,vec3 V,vec3 L,vec3 flux,vec3 tint) {
  float ds=dFdx(alongComb),dt=dFdy(alongComb);
  vec3 across=ds*dFdx(V)+dt*dFdy(V);
  vec3 T=cross(N,across);
  T*=inversesqrt(max(1.e-23,dot(T,T)));
  if(T.y<0.)T=-T;
  vec3 H=normalize(V+L);
  float axis=dot(T,H)-wiggle;
  float lin=dot(N,H);
  float facing=smoothstep(-.17,.58,lin)*smoothstep(.04,.48,dot(N,V));
  float highlight=exp(-80.*(axis-.056)*(axis-.056));
  float soft=exp(-32.*(axis+.20)*(axis+.20));
  vec3 lit=sqrt(max(vec3(0.),flux));
  vec3 oil=mix(vec3(.96,.93,.92),vec3(.84,.87,.93),pearl);
  return (lit+.14*tint)*crest*facing*(oil*highlight*.51+soft*.23);
}
// Skin coordinates live in the original rig's rest frame. Fitting distinct
// local scales around the brows, nose, philtrum and lips avoids sliding a
// world projection over the actor when the neck, jaw and eyelids articulate.
vec3 skinDetail(vec3 pigment,vec3 base,vec3 p,vec4 id,float eye,float mouth,float style,float pixel) {
  float a=abs(p.x);
  float y=eye-p.y;
  float t=y/(eye-mouth);
  float zone=(1.-smoothstep(.0035,.0095,pixel))*(1.-smoothstep(.052,.068,a));
  zone*=smoothstep(-.072,-.052,y)*(1.-smoothstep(.102,.12,y));
  zone*=1.-smoothstep(-.068,-.031,p.z);
  if(zone<.001||uPigment<.5)return pigment;
  // Landmark reference in pixels. Orbits are occluded independently of face
  // projection so no cut-out pupil follows the actor through a blink.
  vec4 orbit=style<.5?vec4(328.5,238.,93.5,122.):
             style<1.5?vec4(950.5,258.,88.5,123.):
             style<2.5?vec4(331.,873.,93.,132.):vec4(955.,884.,102.,124.);
  vec3 lips=style<.5?vec3(334.,453.,82.):
            style<1.5?vec3(953.,466.,72.):
            style<2.5?vec3(334.,1100.,87.):vec3(956.,1096.,83.);
  vec3 reference=style<.5?vec3(192.,132.,105.):
                 style<1.5?vec3(206.,151.,119.):
                 style<2.5?vec3(183.,125.,100.):vec3(172.,117.,92.);
  float bridge=smoothstep(.12,.51,t);
  float philtrum=smoothstep(.57,.98,t);
  float halfWidth=orbit.z/id.x;
  float mouthScale=lips.z/.0245;
  float noseScale=style<.5?3440.:style<1.5?3270.:style<2.5?3530.:3630.;
  float nose=exp(-16.*(t-.56)*(t-.56))*(1.-smoothstep(.014,.032,a));
  float sx=mix(halfWidth,mouthScale,philtrum*(1.-smoothstep(.024,.046,a)));
  float x=mix(orbit.x,lips.x,bridge)-p.x*mix(sx,noseScale,nose);
  float depth=orbit.y+(lips.y-orbit.y)*t;
  depth+=(orbit.w-(lips.y-orbit.y)*.52)*(1.-smoothstep(.04,.48,abs(t-.52)));
  // Keep surface detail, but gently vary the outer cheek and beard pattern.
  float cheek=smoothstep(.022,.050,a)*smoothstep(.12,.34,t);
  vec2 point=vec2(x,depth)+cheek*vec2((id.y-.5)*13.,(id.z-.5)*22.);
  vec2 uv=point/1254.;
  vec3 sampleColor=texture2D(uComplexion,uv).rgb;
  vec3 value=linearDye(sampleColor)/max(vec3(.005),linearDye(reference/255.));
  float eyeSpan=abs(a-id.x);
  float ocular=1.-smoothstep(.87,1.34,length(vec2(eyeSpan/.0165,(y-.0005)/.0066)));
  float brow=smoothstep(.004,.015,-y)*(1.-smoothstep(.021,.033,-y));
  float beard=step(.5,t)*step(.5,cos(3.14159*style));
  float chin=1.-smoothstep(1.26,1.53,t);
  float perimeter=1.-smoothstep(.046,.062,a)*(1.-smoothstep(.89,1.31,1.8-t));
  float jaw=style>2.5?1.-smoothstep(.88,1.29,t+.61*smoothstep(.010,.057,a)):1.;
  float region=zone*perimeter*chin*(1.-ocular)*jaw;
  // The material atlas is cross-lit. Remove broad side falloff, preserving
  // local colour and wrinkles without baking another key light into the head.
  vec3 soft=textureLod(uComplexion,uv,4.75).rgb;
  vec3 low=linearDye(soft)/linearDye(reference/255.);
  float center=1.-smoothstep(.014,.038,a);
  float feature=max(.86*brow,max(center*smoothstep(.29,.54,t),.48*beard));
  value/=mix(vec3(1.),clamp(low,vec3(.48),vec3(1.38)),.68*(1.-feature));
  value=clamp(value,vec3(.018),vec3(2.05));
  vec3 fitted=base*pow(value,vec3(.86));
  return mix(pigment,fitted,region*mix(.76,.94,feature));
}
`
