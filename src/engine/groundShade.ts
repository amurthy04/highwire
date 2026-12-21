import * as T from 'three'
import { SUN } from '../environment'

// Bind-space offsets put the end caps inside the actual heel and toe,
// beneath their pivots. The toe joint bends independently during push-off.
const joints=[
  ['pelvis',.153,-.016,0],['spine01',.185,0,-.024],['head',.116,.077,-.021],
  ...['_L','_R'].flatMap(side=>[
    ['upperleg'+side,.098,0,0],['lowerleg'+side,.069,0,0],
    ['foot'+side,.051,-.050,.006],['toe'+side,.047,0,-.034],
    ['upperarm'+side,.073,0,0],['lowerarm'+side,.052,0,0],['wrist'+side,.047,-.043,-.031],
    ['finger3-3'+side,.029,0,0],
  ] as const)
] as const

export const groundField={
  uGroundOrigin:{value:new T.Vector3()},
  uBodyPoints:{value:new Float32Array(4*joints.length)},
  uGroundLight:{value:SUN},
  uGroundStrength:{value:0},
}

/** The armature is detached from its drawn mesh. Apply both transforms
 * before rounding to float, keeping a shared, nearby origin for the suit
 * and receiving surface. No pose sampling, additional draw, or depth map. */
export class GroundShade {
  private skeleton?:T.Skeleton
  private bones:(T.Bone|undefined)[]=[]
  private point=new T.Vector3()

  update(eye:T.Vector3,mesh?:T.SkinnedMesh,overhead=false) {
    const origin=groundField.uGroundOrigin.value
    origin.copy(eye).multiplyScalar(1/64).round().multiplyScalar(64)
    groundField.uGroundStrength.value=0
    if(!mesh)return
    if(mesh.skeleton!==this.skeleton){
      this.skeleton=mesh.skeleton
      this.bones=joints.map(([bone])=>mesh.skeleton.getBoneByName(bone))
    }
    const points=groundField.uBodyPoints.value
    for(let i=0;i<joints.length;i++){
      const bone=this.bones[i]
      if(!bone)return
      const [,radius,y,z]=joints[i]
      this.point.set(0,y,z).applyMatrix4(bone.matrixWorld)
        .applyMatrix4(mesh.matrixWorld).sub(origin).toArray(points,i*4)
      points[i*4+3]=radius
    }
    // High already resolves very short-range contact in its depth pass.
    groundField.uGroundStrength.value=overhead?.43:1
  }
}

export const groundShadeGLSL=/* glsl */`
uniform vec3 uGroundOrigin;
uniform vec4 uBodyPoints[${joints.length}];
uniform float uGroundStrength;
uniform vec3 uGroundLight;

// Ambient occlusion underneath a nearby tapered segment. Its penumbra
// expands as it rises, and the occluded solid angle falls with distance.
float nearShade(vec3 p,vec4 a,vec4 b){
  vec3 d=b.xyz-a.xyz,q=a.xyz-p;
  float t=clamp(-dot(q,d)/max(.00001,dot(d,d)),0.,1.);
  q+=t*d;
  float r=mix(a.w,b.w,t);
  float lift=max(0.,q.y-r);
  float footprint=2.13*r+.59*lift;
  float cover=1./(1.+dot(q.xz,q.xz)/(footprint*footprint));
  return cover*cover*smoothstep(-.05,.017,q.y)/(1.+1.81*lift/r);
}

#ifndef USE_SHADOWMAP
// The direct-to-screen preset has no shadow passes. Project each limb
// into the plane normal to sunlight, so even a sloped receiver can pick
// up a lifted heel and a planted toe at two different distances.
float castShade(vec3 p,vec4 a,vec4 b){
  vec3 q=a.xyz-p,d=b.xyz-a.xyz;
  float z=dot(q,uGroundLight),dz=dot(d,uGroundLight);
  q-=uGroundLight*z;
  d-=uGroundLight*dz;
  float t=clamp(-dot(q,d)/max(.00001,dot(d,d)),0.,1.);
  z+=dz*t;
  float width=.016+.009*max(0.,z);
  float r=mix(a.w,b.w,t);
  return smoothstep(-.025,.075,z)*(1.-smoothstep(r-width,r+width,length(q+t*d)));
}
#endif

// Returns ambient and direct light transmission separately. A person in
// building shade should still occlude skylight at the soles.
vec2 groundShade(vec3 p){
  if(uGroundStrength<=0.)return vec2(1.);
  vec3 delta=uBodyPoints[0].xyz-p;
  float ambient=1.,sun=1.;
  float d2=dot(delta,delta);
  if(d2<5.76) {
    float cover=.69*nearShade(p,uBodyPoints[0],uBodyPoints[1]);
    for(int i=3;i<=11;i+=8){
      float shoe=nearShade(p,uBodyPoints[i+2],uBodyPoints[i+3]);
      float calf=nearShade(p,uBodyPoints[i+1],uBodyPoints[i+2]);
      float thigh=nearShade(p,uBodyPoints[i],uBodyPoints[i+1]);
      float arm=nearShade(p,uBodyPoints[i+5],uBodyPoints[i+6]);
      float palm=nearShade(p,uBodyPoints[i+6],uBodyPoints[i+7]);
      cover+=.86*shoe+.27*calf+.52*thigh+.65*arm+.78*palm;
    }
    ambient-=uGroundStrength*min(.92,cover)*(1.-smoothstep(3.24,5.76,d2));
  }
  #ifndef USE_SHADOWMAP
    float z=dot(delta,uGroundLight);
    if(d2-z*z<2.25 && z> -1.5 && z<12.){
      float shadow=max(castShade(p,uBodyPoints[0],uBodyPoints[1]),castShade(p,uBodyPoints[1],uBodyPoints[2]));
      for(int i=3;i<=11;i+=8){
        shadow=max(shadow,castShade(p,uBodyPoints[i],uBodyPoints[i+1]));
        shadow=max(shadow,castShade(p,uBodyPoints[i+1],uBodyPoints[i+2]));
        shadow=max(shadow,castShade(p,uBodyPoints[i+2],uBodyPoints[i+3]));
        shadow=max(shadow,castShade(p,uBodyPoints[i+4],uBodyPoints[i+5]));
        shadow=max(shadow,castShade(p,uBodyPoints[i+5],uBodyPoints[i+6]));
        shadow=max(shadow,castShade(p,uBodyPoints[i+6],uBodyPoints[i+7]));
      }
      sun-=.97*shadow*(1.-smoothstep(8.,12.,z));
    }
  #endif
  return vec2(ambient,sun);
}
`
