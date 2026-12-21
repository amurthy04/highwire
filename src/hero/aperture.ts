import {Vector3} from 'three'
import type {MotionBuilding,MotionWorld} from '../motion/types'

// Polar skyline around the torso. Integrating the visible area of each
// sector is much cheaper and less noisy than re-rendering a cubemap.
const sectors=64,turn=2*Math.PI,scale=sectors/turn
const dx=Float64Array.from({length:sectors},(_,i)=>Math.cos(i/scale))
const dz=Float64Array.from({length:sectors},(_,i)=>Math.sin(i/scale))
const far=234,fade=154
const near=.032

/** Sine of the elevation of each local roof. Keep only geometry above
 * the receiver. Both outer polygons and courtyard rings face the sky. */
function skyline(out:Float32Array,solid:MotionBuilding,x:number,y:number,z:number){
  const rise=solid.height-y
  if(rise<=.025)return
  const p=solid.points,holes=solid.holes,n=holes?.length??0
  for(let start=0,ring=0;ring<=n;ring++){
    const end=ring===n?p.length:2*holes![ring]
    let ax=p[end-2]-x,az=p[end-1]-z,a=Math.atan2(az,ax)*scale
    for(let i=start;i<end;i+=2){
      const bx=p[i]-x,bz=p[i+1]-z,b=Math.atan2(bz,bx)*scale
      let span=b-a
      if(span>sectors/2)span-=sectors
      if(span< -sectors/2)span+=sectors
      const from=Math.ceil(Math.min(a,a+span)),to=Math.floor(Math.max(a,a+span))
      const ex=bx-ax,ez=bz-az,dividend=ax*bz-az*bx
      for(let j=from;j<=to;j++){
        const k=j&(sectors-1)
        const divisor=dx[k]*ez-dz[k]*ex
        if(Math.abs(divisor)<1e-9)continue
        const d=dividend/divisor
        if(d<near||d>=far)continue
        const h=rise/Math.sqrt(rise*rise+d*d)
        if(h>out[k]){
          const t=Math.max(0,(d-fade)/(far-fade))
          out[k]=Math.max(out[k],h*(1-t*t*(3-2*t)))
        }
      }
      ax=bx;az=bz;a=b
    }
    start=end
  }
}

/** Integrate max(0, n·w) over the occluded solid angle using the first
 * three bands of the clamped cosine. The vertical integral is analytic
 * in sin(elevation). This preserves both sides of a narrow street, where
 * a single bent normal would incorrectly treat the sky as circular. */
function coefficients(out:Float32Array,arc:Float32Array){
  let c=0,x=0,y=0,z=0,xx=0,yy=0,zz=0,xz=0,xy=0,yz=0
  for(let i=0;i<sectors;i++){
    const h=arc[i]
    if(h===0)continue
    const f=dx[i],g=dz[i],a=h*h,b=Math.sqrt(Math.max(0,1-a))
    const first=.5*(Math.asin(h)+h*b),mixed=(1-b*b*b)/3
    const flat=h-h*a/3
    c+=h
    x+=f*first;y+=a*.5;z+=g*first
    xx+=f*f*flat;yy+=h*a/3;zz+=g*g*flat
    xz+=f*g*flat;xy+=f*mixed;yz+=g*mixed
  }
  const c0=(3/32)*2/sectors,c1=1/sectors,c2=(15/32)*2/sectors
  out[0]=c0*c;out[1]=c1*x;out[2]=c1*y;out[3]=c1*z
  out[4]=c2*xx;out[5]=c2*yy;out[6]=c2*zz;out[7]=2*c2*xz
  out[8]=2*c2*xy;out[9]=2*c2*yz;out[10]=c/sectors
  out[11]=0
  // The specular lobe needs a narrower footprint. Reserve 32 values for
  // a tent-filtered polar contour, co-located with the diffuse moments.
  for(let i=0;i<32;i++){
    const j=2*i
    out[12+i]=.5*arc[j]+.25*(arc[(j+1)&63]+arc[(j+63)&63])
  }
}

export class SkyAperture {
  private readonly last=new Vector3()
  private readonly arc=new Float32Array(sectors)
  private readonly next=new Float32Array(44)
  private age=1
  private live=false
  readonly lobes=new Float32Array(44)

  update(world:MotionWorld|undefined,p:Vector3,dt:number,snap=false){
    if(!world){
      if(this.live)this.lobes.fill(0)
      this.live=false
      return
    }
    const dist=this.last.distanceToSquared(p)
    const cut=snap||!this.live||dist>900
    this.age+=dt
    if(cut||this.age>.38||this.age>=1/34&&dist>1.44){
      this.live=true
      this.last.copy(p)
      this.age=0
      this.arc.fill(0)
      for(const b of world.query(p.x,p.z,far))skyline(this.arc,b,p.x,p.y+1.21,p.z)
      coefficients(this.next,this.arc)
    }
    const t=cut?1:-Math.expm1(-24*dt)
    for(let i=0;i<this.lobes.length;i++)this.lobes[i]+=(this.next[i]-this.lobes[i])*t
  }
}

export const apertureGLSL=/* glsl */ `
  uniform vec4 hRoofArc[11];
  float blockedCosine(vec3 n){
    return clamp(dot(hRoofArc[0],vec4(1.,n))+
      dot(hRoofArc[1],vec4(n*n,n.x*n.z))+
      dot(hRoofArc[2].xy,n.xz*n.y),0.,1.);
  }
  float skylineElevation(int k){
    int i=k & 31;
    return hRoofArc[3+i/4][i%4];
  }
  float skylineAt(float a){
    int i=int(floor(a));
    return mix(skylineElevation(i),skylineElevation(i+1),fract(a));
  }
  float skyMask(vec3 ray,float r){
    // A conical filter as the lobe broadens. Flatten azimuth variation
    // around the pole, where atan(0,0) would otherwise be undefined.
    float horizontal=dot(ray.xz,ray.xz);
    float a=(horizontal>1.e-7?atan(ray.z,ray.x):0.)*5.092958179;
    float spread=.046+1.23*r*r;
    float offset=clamp(.43+4.7*spread*inversesqrt(.1+horizontal),.5,6.0);
    vec3 edge=vec3(skylineAt(a-offset),skylineAt(a),skylineAt(a+offset));
    edge=mix(vec3(hRoofArc[2].z),edge,smoothstep(.001,.08,horizontal));
    vec3 through=smoothstep(edge-spread,edge+spread,vec3(ray.y));
    return dot(through,vec3(.24,.52,.24));
  }
`

export const apertureFinish=/* glsl */ `
  // Only modulate the ambient sky. Baked returns, emissive signs, the
  // streetlamp pool, combat light and the direct sun are separate paths.
  float hBlocked=blockedCosine(nSuit);
  float hCaptured=trust*(1.-sqrt(openSky));
  float hWindow=1.-.54*hBlocked+.23*hCaptured;
  reflectedLight.indirectDiffuse*=clamp(hWindow,.48,1.);
  #ifdef USE_ENVMAP
    vec3 hRay=reflect(-inverseTransformDirection(geometryViewDir,viewMatrix),nSuit);
    float hOpen=skyMask(hRay,material.roughness);
    float hHorizon=smoothstep(-.26,.23,hRay.y);
    float hRange=smoothstep(.02,.41,hRoofArc[2].z);
    vec3 hFilter=mix(vec3(.41,.444,.507),vec3(1.37,1.44,1.55),hOpen);
    reflectedLight.indirectSpecular*=mix(vec3(1.),hFilter,hHorizon*hRange*(1.-hLens));
  #endif
  #ifdef USE_SHEEN
    sheenSpecularIndirect*=1.-.57*hBlocked;
  #endif
`
