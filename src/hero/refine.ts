import {BufferAttribute, Vector3, type BufferGeometry, type SkinnedMesh, type TypedArray} from 'three'

type Attrib=ReturnType<BufferGeometry['getAttribute']>

/**
 * Curve one edge of a cubic point-normal patch, evaluated at its midpoint.
 * The correction is measured in metres. Very short or strongly creased
 * edges are parts like the lens bezel and the ends of the fingers.
 */
function bow(p:TypedArray,n:TypedArray,i:number,j:number,k:number) {
  i*=3;j*=3;k*=3
  const ax=n[i],ay=n[i+1],az=n[i+2],bx=n[j],by=n[j+1],bz=n[j+2]
  const agreement=ax*bx+ay*by+az*bz
  if(agreement<.50)return
  const x=p[j]-p[i],y=p[j+1]-p[i+1],z=p[j+2]-p[i+2]
  const aa=ax*x+ay*y+az*z,bb=bx*x+by*y+bz*z
  const dx=bb*bx-aa*ax,dy=bb*by-aa*ay,dz=bb*bz-aa*az
  const d2=dx*dx+dy*dy+dz*dz
  if(d2<1e-16)return
  const span2=x*x+y*y+z*z
  const limit=Math.sqrt(Math.min(.0025**2,.12**2*span2)/d2)
  const gain=Math.min(limit,.125)*Math.min(1,(agreement-.50)/.32)
  p[k]+=dx*gain;p[k+1]+=dy*gain;p[k+2]+=dz*gain
}

// Work on *raw* normalized GLTF values. Keep the endpoints bit-identical,
// including signed byte offsets, coverage masks and the two baked AO radii.
function expand(source:Attrib,from:Uint32Array,to:Uint32Array,size:number) {
  const split='isInterleavedBufferAttribute' in source
  const components=source.itemSize
  const step=split?source.data.stride:components
  const offset=split?source.offset:0
  const {array,count}=source
  const C=array.constructor as {new(n:number):TypedArray}
  const data=new C((count+size)*components)
  if(!split)data.set(array)
  else for(let i=0;i<count;i++){
    const first=i*step+offset
    for(let c=0;c<components;c++)data[i*components+c]=array[first+c]
  }
  const integer=!(data instanceof Float32Array||data instanceof Float64Array)
  for(let i=0;i<size;i++){
    const a=from[i]*components,b=to[i]*components,k=(count+i)*components
    for(let c=0;c<components;c++){
      const mid=(data[a+c]+data[b+c])*.5
      data[k+c]=integer?Math.round(mid):mid
    }
  }
  return new BufferAttribute(data,components,source.normalized)
}

function directions(n:TypedArray,size:number,count:number,from:Uint32Array,to:Uint32Array,target:boolean) {
  const d=target?4:3
  for(let i=0;i<size;i++){
    const a=d*from[i],b=d*to[i],k=d*(count+i)
    const wa=target?n[a+3]:1,wb=target?n[b+3]:1
    const x=n[a]*wa+n[b]*wb, y=n[a+1]*wa+n[b+1]*wb,z=n[a+2]*wa+n[b+2]*wb
    const length=Math.sqrt(x*x+y*y+z*z)
    if(length<1e-7){
      n[k]=n[a];n[k+1]=n[a+1];n[k+2]=n[a+2]
    }else if(target){
      n[k]=Math.round(127*x/length);n[k+1]=Math.round(127*y/length);n[k+2]=Math.round(127*z/length)
    }else{
      n[k]=x/length;n[k+1]=y/length;n[k+2]=z/length
    }
  }
}

/** Blend by *joint identity*. Neighbouring vertices often list the same
 * joints in a different order. Preserve the four largest contributions, a
 * stable reference for quaternion alignment, and an exact UNORM8 sum. */
function influences(joints:TypedArray,weights:TypedArray,count:number,from:Uint32Array,to:Uint32Array,size:number){
  const id=new Uint16Array(8),w=new Uint16Array(8)
  for(let i=0;i<size;i++){
    let n=0
    for(let j=0;j<8;j++){
      const k=(j<4?from[i]:to[i])*4+(j&3)
      if(!weights[k])continue
      let l=0
      while(l<n&&id[l]!==joints[k])l++
      if(l===n){id[l]=joints[k];w[l]=0;n++}
      w[l]+=weights[k]
    }
    let total=0
    for(let j=0;j<4;j++){
      if(j>=n){w[j]=id[j]=0;continue}
      let best=j
      for(let l=j+1;l<n;l++)if(w[l]>w[best]||(w[l]===w[best]&&id[l]<id[best]))best=l
      const oldId=id[j],oldWeight=w[j]
      id[j]=id[best];w[j]=w[best];id[best]=oldId;w[best]=oldWeight
      total+=w[j]
    }
    let left=255
    const k=(count+i)*4
    for(let j=3;j>0;j--){
      joints[k+j]=id[j]
      left-=weights[k+j]=total>0?Math.round(w[j]*255/total):0
    }
    joints[k]=id[0];weights[k]=left
    for(let l=k;l<k+3&&weights[l]<weights[l+1];l++){
      const temp=weights[l],joint=joints[l]
      weights[l]=weights[l+1];weights[l+1]=temp
      joints[l]=joints[l+1];joints[l+1]=joint
    }
  }
}

export function refineSuit(g:BufferGeometry) {
  const index=g.index
  const {position,normal,skinIndex,skinWeight}=g.attributes
  if(!index||!position||!normal||index.count%3||g.groups.length||
    !skinIndex||!(skinWeight?.array instanceof Uint8Array)||!skinWeight.normalized||
    position.count>100000||g.userData.curvedSuit)return
  const n=position.count
  const length=index.count
  const from=new Uint32Array(length),to=new Uint32Array(length),uses=new Uint8Array(length)
  const edges=new Map<number,number>()
  const cuts=new Uint32Array(length*5)
  function edge(i:number,j:number){
    const lo=Math.min(i,j),hi=Math.max(i,j),key=lo*n+hi
    let k=edges.get(key)
    if(k===undefined){
      k=edges.size;edges.set(key,k)
      from[k]=lo;to[k]=hi
    }
    uses[k]++
    return k+n
  }
  for(let i=0;i<length;i+=3){
    const a=index.array[i],b=index.array[i+1],c=index.array[i+2]
    const ab=edge(a,b),bc=edge(b,c),ca=edge(c,a),j=i*4
    cuts[j]=a;cuts[j+1]=ab;cuts[j+2]=ca
    cuts[j+3]=ab;cuts[j+4]=b;cuts[j+5]=bc
    cuts[j+6]=ca;cuts[j+7]=bc;cuts[j+8]=c
    cuts[j+9]=ab;cuts[j+10]=bc;cuts[j+11]=ca
  }
  const count=edges.size
  cuts.set(index.array,length*4)
  for(const [name,attrib] of Object.entries(g.attributes)) {
    const expanded=expand(attrib,from,to,count)
    if(name==='normal'||/^h(Stride|Tuck|Crouch)Normal$/.test(name)){
      directions(expanded.array,count,n,from,to,name!=='normal')
    }
    g.setAttribute(name,expanded)
  }
  const {position:p,normal:norm,skinIndex:j,skinWeight:w}=g.attributes
  influences(j.array,w.array,n,from,to,count)
  // Stay linear along unpaired chart boundaries, preventing a microscopic
  // light leak across a UV split with differing imported normals.
  for(let i=0;i<count;i++)if(uses[i]===2)bow(p.array,norm.array,from[i],to[i],i+n)
  g.setIndex(new BufferAttribute(cuts,1))
  g.setDrawRange(0,length*4)
  g.userData.curvedSuit=true
  g.boundingBox=null;g.boundingSphere=null
  return {length,vertices:n+count,faces:length*4/3}
}

export function fitCurvedSuit(mesh:SkinnedMesh) {
  const ranges=refineSuit(mesh.geometry)
  if(!ranges)return
  let detail=true
  const center=new Vector3()
  mesh.onBeforeRender=(renderer,_,camera,geometry)=>{
    const z=center.set(0,1,0).applyMatrix4(mesh.matrixWorld).applyMatrix4(camera.matrixWorldInverse).z
    const pixels=.92*renderer.domElement.height*camera.projectionMatrix.elements[5]/Math.max(.1,-z)
    detail=pixels>(detail?98:122)
    geometry.setDrawRange(detail?0:4*ranges.length,(detail?4:1)*ranges.length)
  }
}
