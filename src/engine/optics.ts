import {MathUtils} from 'three'

const {clamp,smoothstep,lerp}=MathUtils

/** A focus puller's short memory, in diopters. The camera is ordinarily
 * looking straight through the hero at a roof or a horizon. A center-pixel
 * autofocus would lose the subject at every jump or gap between the arms. */
export class FocusPull {
  private power=0
  private stop=0
  private set=false
  aperture=0
  focus=0
  /** Primary and supporting actors are axial distances in camera space.
   * Focus lies on the plane that minimizes loss in both sets of skin detail. */
  track(dt:number,primary:number,second:number,speed:number,fov:number,action:number,portrait=0,cut=false) {
    const diopter=1/clamp(primary,.57,35)
    const other=second>.6?1/second:diopter
    const still=1-smoothstep(speed,2,20)
    const framing=clamp(1.12/Math.tan(fov*Math.PI/360),.8,3.2)
    const strength=lerp(.49,.36,clamp(action,0,1))
    const center=lerp(diopter,other,strength)
    const extra=Math.abs(center-other)
    // Aperture is expressed in normalized image heights times metres.
    // Minimize coc on both performers, including a foot entering the frame.
    let target=(.00082+.00037*still+.00047*action+.0015*portrait)*framing
    target=Math.min(target,.00084/Math.max(extra,.035),.00262/Math.max(center,.085),.0095)
    if(cut||!this.set) {
      this.power=center
      this.stop=target
      this.set=true
    } else {
      const dtSafe=clamp(dt,0,.12)
      const r=8+6*action+15*smoothstep(Math.abs(this.power-center),.038,.18)
      this.power=lerp(this.power,center,1-Math.exp(-dtSafe*r))
      this.stop=lerp(this.stop,target,1-Math.exp(-dtSafe*(target<this.stop?15:6)))
    }
    this.focus=1/this.power
    this.aperture=this.stop
    return this
  }
  clear(){this.set=false}
}

/** Non-uniform, depth-aware metering. Only two tiny textures cross frames,
 * and the CPU never asks the GPU to read pixels in the middle of a frame. */
export const meterTiles=/* glsl */`
uniform sampler2D sourceFrame;
uniform sampler2D depthFrame;
uniform vec2 planes;
varying vec2 tc;
void main() {
  vec4 stats=vec4(0.);
  // A 12 by 8 field of cells, each integrating a 6 by 5 stratified grid.
  for(int j=0;j<5;j++)for(int i=0;i<6;i++){
    vec2 p=tc+(vec2(float(i)-2.5,float(j)-2.)+vec2(.34*mod(float(j),2.)-.17,.26*mod(float(i),2.)-.13))/vec2(72.,40.);
    float d=textureLod(depthFrame,p,0.).r;
    float z=planes.x*planes.y/max(.001,planes.y-d*(planes.y-planes.x));
    vec3 col=max(vec3(0.),textureLod(sourceFrame,p,0.).rgb);
    float y=dot(col,vec3(.2126,.7152,.0722));
    vec2 v=p-vec2(.485,.482);
    float center=.33+.67*exp(-6.*dot(v,v));
    // The sun, sky and tiny emitter cores do not pull a dark suit or an
    // entire shaded street into silhouette. Outliers are winsorized.
    float subject=(1.-smoothstep(3.,23.,z))*.61;
    float falloff=1.-.92*smoothstep(140.,980.,z);
    float w=center*falloff*(1.+subject);
    stats+=vec4(log2(clamp(y,.013,1.45))*w,w,smoothstep(.85,2.4,y),1.-smoothstep(.018,.096,y));
  }
  gl_FragColor=stats/30.;
}
`
export const meterIntegrate=/* glsl */`
uniform sampler2D cells;
uniform sampler2D lastMeter;
uniform float night;
uniform float timeStep;
uniform float firstFrame;
void main(){
  vec4 stats=vec4(0.);
  for(int j=0;j<8;j++)for(int i=0;i<12;i++) {
    stats+=texelFetch(cells,ivec2(i,j),0);
  }
  stats*=1./96.;
  float stops=stats.r/max(.0001,stats.g);
  float aim=mix(-2.95,-5.10,night);
  float light=clamp((aim-stops)*.46,-.23,.64);
  float brights=smoothstep(.015,.34,stats.b);
  // Sunlit edges and skylights can keep their brightness while shade opens up.
  light-=brights*.081;
  float prev=texelFetch(lastMeter,ivec2(0),0).r;
  float speed=light<prev?4.6:1.85;
  float ev=mix(prev,light,max(firstFrame,1.-exp(-timeStep*speed)));
  gl_FragColor=vec4(ev,stops,stats.b,stats.a);
}
`
