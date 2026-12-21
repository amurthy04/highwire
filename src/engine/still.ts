import {Vector3,type PerspectiveCamera} from 'three'

export type PhotoMode='instant'|'lens'|'print'
export interface StillSample { index:number; count:number }
export function stillSize(width:number,height:number,cap=3840){
 const factor=Math.min(cap/Math.max(width,height),Math.sqrt(8294400/(width*height)))
 return {width:Math.max(2,Math.round(width*factor)),height:Math.max(2,Math.round(height*factor))}
}

/** Stratify lens area, not radius. Opposed samples have an exact zero mean
 * on the pupil and on the pixel, keeping the optical centre stationary. */
export function lensSample(index:number,count:number) {
 const k=index>>1,sign=(index&1)?-1:1
 const theta=(k+.37)*2.399963229728653
 const radius=sign*Math.sqrt(1-(k+.5)*2/count)
 let step=k+1,halton=0,unit=.5
 while(step){halton+=unit*(step&1);step>>=1;unit*=.5}
 return {x:radius*Math.cos(theta),y:radius*Math.sin(theta),jx:sign*(k+.5)/count,jy:sign*(halton-.5)}
}

/** Move the entrance pupil across the aperture. Off-axis projection
 * returns every point on the chosen focus plane to exactly the same pixel.
 * Nearby geometry can occlude true background samples in some views while
 * revealing them in others. The normal game camera is restored afterwards. */
export class StillLens {
 private saved=new Vector3()
 private side=new Vector3()
 private ox=0
 private oy=0
 begin(camera:PerspectiveCamera,w:number,h:number,focus:number,aperture:number,s:StillSample){
   const sample=lensSample(s.index,s.count)
   const p=camera.projectionMatrix.elements
   this.saved.copy(camera.position)
   this.ox=p[8];this.oy=p[9]
   const radius=focus>0?2*aperture/p[5]:0
   const x=sample.x*radius,y=sample.y*radius
   camera.updateMatrixWorld(true)
   camera.position.addScaledVector(this.side.setFromMatrixColumn(camera.matrixWorld,0),x)
   camera.position.addScaledVector(this.side.setFromMatrixColumn(camera.matrixWorld,1),y)
   p[8]=this.ox+sample.jx*2/w-p[0]*x/Math.max(.01,focus)
   p[9]=this.oy+sample.jy*2/h-p[5]*y/Math.max(.01,focus)
   camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
   camera.updateMatrixWorld(true)
 }
 end(camera:PerspectiveCamera){
   const p=camera.projectionMatrix.elements
   p[8]=this.ox;p[9]=this.oy
   camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
   camera.position.copy(this.saved)
   camera.updateMatrixWorld(true)
 }
}

export const exposureStack=/* glsl */`
varying vec2 tc;
uniform sampler2D history;
uniform sampler2D picture;
uniform float sampleWeight;
void main(){
  // An exposure is a running integral of *one* sensor site. Even a tiny
  // bilinear weight between sites spreads highlights through a long stack.
  ivec2 site=ivec2(gl_FragCoord.xy);
  vec3 c=texelFetch(picture,site,0).rgb;
  bool missing=any(isnan(c))||any(isinf(c));
  if(sampleWeight<.999){
    vec3 old=texelFetch(history,site,0).rgb;
    c=missing?old:mix(old,c,sampleWeight);
  }else if(missing){
    vec3 total=vec3(0.);
    float count=0.;
    for(int j=-1;j<2;j++)for(int i=-1;i<2;i++){
      ivec2 tap=clamp(site+ivec2(i,j),ivec2(0),textureSize(picture,0)-1);
      vec3 sampleAt=texelFetch(picture,tap,0).rgb;
      if(!any(isnan(sampleAt))&&!any(isinf(sampleAt))){total+=sampleAt;count+=1.;}
    }
    c=total/max(count,1.);
  }
  gl_FragColor=vec4(c,1.);
}
`
