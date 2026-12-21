import * as T from 'three'
import {clamp} from './math'
import type {TrafficVisual} from './vehicleMesh'
import type {Dimensions} from './motorcar'

interface History{yaw:number;wheel:number;rack:number;frame:number;fitted:boolean}

/** Traffic already integrates contact-point travel and changes of heading.
 * Recover the bicycle-model angle from curvature, without an extra route
 * lookup. At a red light the steering rack holds its last angle. */
export class Steering {
  private history=new WeakMap<TrafficVisual,History>()
  private frame=0
  begin(){this.frame++}
  angle(car:TrafficVisual,d:Dimensions){
    let h=this.history.get(car)
    if(!h){
      h={yaw:car.yaw,wheel:car.wheel,rack:0,frame:this.frame,fitted:false}
      this.history.set(car,h)
    }
    const distance=(car.wheel-h.wheel)*d.wheel
    if(car.parked||distance<0||distance>3||this.frame-h.frame>5)h.rack=0
    else if(distance>.00001){
      const yaw=car.yaw-h.yaw
      const delta=Math.atan2(Math.sin(yaw),Math.cos(yaw))
      const target=clamp(Math.atan(2*d.axle*delta/distance),-.526,.526)
      h.rack+=(target-h.rack)*(1-Math.exp(-distance*2.95))
    }
    h.frame=this.frame
    h.wheel=car.wheel
    h.yaw=car.yaw
    return h.rack
  }
  /** Hysteresis keeps queued vehicles from changing glass at the threshold. */
  fit(car:TrafficVisual,distance:number,limit:number){
    const h=this.history.get(car)
    if(!h)return false
    return h.fitted=limit>0&&distance<(h.fitted?limit+2.3:limit)
  }
}

export const steeringInputs=/* glsl */`
  attribute vec2 rack;
  // Ackermann correction. Positive yaw turns towards -X in car space.
  mat2 steerWheel(){
    if(axle.y>=0.)return mat2(1.);
    float side=sign(position.x);
    float base=-2.*axle.y;
    float slope=tan(rack.x);
    float a=atan(base*slope,base+side*rack.y*slope);
    float c=cos(a),s=sin(a);
    return mat2(c,-s,s,c);
  }
`
export const steeringMotion=/* glsl */`
  if(axle.y<0.){
    vec2 pivot=vec2(sign(position.x)*rack.y,axle.y);
    transformed.xz=pivot+steerWheel()*(transformed.xz-pivot);
  }
  if(trim.w==15.&&mod(drive.w,8.)>=4.&&drive.w<64.)transformed=vec3(0.,.42,0.);
`

export function motorDepth(){
  const depth=new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking})
  depth.customProgramCacheKey=()=> 'motor-shadows-v2'
  depth.onBeforeCompile=shader=>{
    shader.vertexShader='attribute vec4 trim; attribute vec2 axle; attribute vec4 drive;\n'+
      steeringInputs+shader.vertexShader.replace('#include <begin_vertex>',/* glsl */`
        #include <begin_vertex>
        if(axle.x>0.){
          float c=cos(drive.x),s=sin(drive.x);
          transformed.yz=axle+mat2(c,-s,s,c)*(transformed.yz-axle);
        }
        ${steeringMotion}
      `)
  }
  return depth
}
