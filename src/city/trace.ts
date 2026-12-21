/** Front-to-back ray test shared by the glass, visor and close lighting
 * probe. The root and each branch encode a depth-first escape address.
 * Only the closest surface's parcel seed needs a fourth texture fetch. */
export const districtTraceGLSL=/* glsl */ `
ivec2 boxRecord(int i) { return ivec2((i&63)*4,i>>6); }
vec3 safeInverse(vec3 r) {
  return mix(vec3(-1.),vec3(1.),step(vec3(0.),r))/max(vec3(.00001),abs(r));
}
float districtRay(vec3 origin,vec3 ray,float startAt,out vec3 hit,out vec3 n,
  out vec4 metric,out float style,out float seed){
  vec3 p=vec3(origin.xz-uDistrictOrigin.xy,origin.y);
  vec3 dir=ray.xzy;
  vec3 inv=safeInverse(dir);
  int end=int(texelFetch(uDistrictPlanes,ivec2(3,0),0).a+.5);
  int index=0;
  ivec2 record=ivec2(0);
  float best=242.;
  hit=vec3(0.);
  n=vec3(0.);
  metric=vec4(0.);
  style=-1.;seed=0.;
  for(int k=0;k<78;k++) {
    if(index>=end) break;
    ivec2 loc=boxRecord(index);
    vec4 bounds=texelFetch(uDistrictPlanes,loc,0);
    vec4 limits=texelFetch(uDistrictPlanes,loc+ivec2(1,0),0);
    ++index;
    if (limits.z>.5) {
      vec3 a=(vec3(bounds.xy,limits.x)-p)*inv;
      vec3 b=(vec3(bounds.zw,limits.y)-p)*inv;
      vec3 enter=min(a,b),exitT=max(a,b);
      float from=max(max(enter.x,enter.y),max(.06,enter.z));
      float to=min(min(exitT.x,exitT.y),min(best,exitT.z));
      if(from>=to) index=int(limits.z+.5);
      continue;
    }
    vec4 shape=texelFetch(uDistrictPlanes,loc+ivec2(2,0),0);
    vec2 u=shape.xy,v=vec2(-u.y,u.x);
    vec2 delta=p.xy-bounds.xy;
    vec3 localPos=vec3(dot(delta,u),dot(delta,v),p.z);
    vec3 localDir=vec3(dot(dir.xy,u),dot(dir.xy,v),dir.z);
    vec3 inLocal=safeInverse(localDir);
    vec3 a=(vec3(-bounds.zw,limits.x)-localPos)*inLocal;
    vec3 b=(vec3(bounds.zw,limits.y)-localPos)*inLocal;
    vec3 enter=min(a,b),exitT=max(a,b);
    float t=max(max(enter.x,enter.y),enter.z);
    float outT=min(min(exitT.x,exitT.y),exitT.z);
    // Ignore a ray starting inside its own broad-phase volume.
    if(t<startAt || t>=min(best,outT)) continue;
    best=t;
    style=limits.w;record=loc;
    vec3 q=localPos+t*localDir;
    float roof=step(max(enter.x,enter.y),enter.z);
    bool side=enter.x>enter.y;
    vec2 facing=side?-sign(localDir.x)*u:-sign(localDir.y)*v;
    n=vec3(facing.x,roof,facing.y);
    hit=vec3(side?q.y:-sign(localDir.y)*q.x,q.z-limits.x,limits.y-q.z);
    if(style>=64.) {
      if(side || roof>.5) style=57.;
    }
    metric=vec4(shape.zw,side?bounds.w:bounds.z,limits.y-limits.x);
  }
  if(style>=0.)seed=texelFetch(uDistrictPlanes,record+ivec2(3,0),0).x;
  return best;
}
`
