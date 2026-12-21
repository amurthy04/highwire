import * as THREE from 'three'
import { clamp, smooth } from './math'

/** Shape the broad manufactured panels after their lights, handles and borders
 * are set. Shared edges receive the same curvature, including the glazing. */
export function formPanels(src:THREE.BufferGeometry,kind:number,lod:number,w:number,l:number,h:number) {
  if(lod===2)return src
  const pos=Array.from(src.getAttribute('position').array)
  const old=Array.from(src.getAttribute('normal').array)
  const trim=Array.from(src.getAttribute('trim').array)
  const axle=Array.from(src.getAttribute('axle').array)
  const indices=src.index!.array
  const dst:number[]=[]
  const midpointCache=new Map<number,number>()
  const midpoint=(a:number,b:number)=>{
    const key=a<b?a*65536+b:b*65536+a
    const prev=midpointCache.get(key)
    if(prev!==undefined) return prev
    const j=pos.length/3
    for(let i=0;i<3;i++) {
      pos.push((pos[3*a+i]+pos[3*b+i])*.5)
      old.push((old[3*a+i]+old[3*b+i])*.5)
    }
    for(let i=0;i<4;i++) trim.push((trim[4*a+i]+trim[4*b+i])*.5)
    axle.push(0,0)
    midpointCache.set(key,j)
    return j
  }
  const distance=(a:number,b:number)=>{
    const x=pos[a*3]-pos[b*3],z=pos[a*3+2]-pos[b*3+2]
    return x*x+z*z*.25
  }
  const threshold=lod===0?.217:.936
  const divide=(a:number,b:number,c:number,depth:number)=>{
    const ab=distance(a,b),bc=distance(b,c),ca=distance(c,a)
    const longest=Math.max(ab,bc,ca)
    if(longest<threshold || depth<=0) {
      dst.push(a,b,c)
      return
    }
    if(longest===ab) {
      const m=midpoint(a,b)
      divide(a,m,c,depth-1)
      divide(m,b,c,depth-1)
    } else if(longest===bc) {
      const m=midpoint(b,c)
      divide(b,m,a,depth-1)
      divide(m,c,a,depth-1)
    } else {
      const m=midpoint(c,a)
      divide(c,m,b,depth-1)
      divide(m,a,b,depth-1)
    }
  }
  for(let i=0;i<indices.length;i+=3) {
    const a=indices[i],b=indices[i+1],c=indices[i+2]
    const role=trim[a*4+3]
    if((role===1||role===2) && kind!==4) divide(a,b,c,lod===0?4:1)
    else dst.push(a,b,c)
  }

  const curved=kind<=2
  for(let i=0;i<pos.length;i+=3) {
    const x=pos[i],y=pos[i+1],z=pos[i+2]
    const side=Math.min(1.05,Math.abs(x)/w)
    const front=Math.min(1,Math.abs(z)/l)
    const glass=smooth(.79,.92,y)
    const corners=smooth(.746,.999,front)
    const sign=Math.sign(z)
    const width=curved?.156:.031
    const profile=curved?.068:.024
    const curve=side*side
    // Edge roll and softly arched roof. Keep wheels circular below the belt.
    const shoulder=curved?.113:.039
    const roll=curved?.061*smooth(.47,.88,y)+.085*(1-smooth(.19,.42,y)):0
    pos[i+2]-=sign*corners*(width*curve+shoulder*curve*curve*curve+roll)
    if (Math.abs(z)>l+.002) pos[i+2]+=sign*.011
    if(curved) pos[i+2]-=.081*curve*glass*sign*smooth(.18,.7,Math.abs(z))
    pos[i] *= 1.-.061*smooth(.931,.999,front)*corners-.021*glass*smooth(.26,.78,side)
    pos[i+1]+=(1.-curve)*profile*smooth(.48,.89,y)
    if(curved) {
      pos[i+1]-=.026*front*front*front*front*glass*smooth(.60,.94,y)
      pos[i+1]-=.028*smooth(.75,.96,front)*smooth(.33,.87,y)*(1.-glass)
      pos[i+1]+=.042*(1.-smooth(.08,.95,Math.abs(z)/l))*smooth(h-.42,h-.08,y)
    }
  }
  const geom=new THREE.BufferGeometry()
  geom.setAttribute('position',new THREE.Float32BufferAttribute(pos,3))
  geom.setAttribute('trim',new THREE.Float32BufferAttribute(trim,4))
  geom.setAttribute('axle',new THREE.Float32BufferAttribute(axle,2))
  geom.setIndex(dst)
  geom.computeVertexNormals()
  const normal=geom.getAttribute('normal').array as Float32Array
  const groups=new Map<string,number[]>()
  for(let i=0;i<pos.length;i+=3) {
    const role=trim[i/3*4+3]
    if(role!==1 && role!==2) {
      normal[i]=old[i]; normal[i+1]=old[i+1]; normal[i+2]=old[i+2]
      continue
    }
    const id=role+':'+Math.round(pos[i]*1000)+'/'+Math.round(pos[i+1]*1000)+'/'+Math.round(pos[i+2]*1000)
    const group=groups.get(id)
    if(group) group.push(i)
    else groups.set(id,[i])
  }
  const start=normal.slice()
  for(const group of groups.values()) for(const i of group) {
    let x=start[i],y=start[i+1],z=start[i+2]
    for(const j of group) {
      if(j===i)continue
      const similarity=start[i]*start[j]+start[i+1]*start[j+1]+start[i+2]*start[j+2]
      const score=clamp((similarity-.13)*2)
      x+=start[j]*score; y+=start[j+1]*score; z+=start[j+2]*score
    }
    const inv=1/Math.max(.0001,Math.sqrt(x*x+y*y+z*z))
    normal[i]=x*inv; normal[i+1]=y*inv; normal[i+2]=z*inv
  }
  geom.computeBoundingSphere()
  src.dispose()
  return geom
}
