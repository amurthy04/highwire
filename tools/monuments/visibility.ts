import type { BufferGeometry } from 'three'

/**
 * Uniform Fibonacci directions and a software orthographic depth rasterizer.
 * Estimate visibility weighted by the projected solid angle at each vertex.
 * Samples use a sub-texel jitter to soften contact shadows on chamfered stone.
 */
export function occlusion(g:BufferGeometry,directions=38,resolution=960,strength=.83){
  const pos=g.getAttribute('position').array as Float32Array
  const normal=g.getAttribute('normal').array as Float32Array
  const color=g.getAttribute('color').array as Float32Array
  const index=g.index!.array
  const N=pos.length/3
  const projected=new Float32Array(pos.length)
  const blocked=new Float32Array(N),totals=new Float32Array(N)
  const size=resolution
  const image=new Float32Array(size*size)
  for(let k=0;k<directions;k++){
    const y=(k+.5)*2/directions-1,turn=2.39996323*(k+.1)
    const c=Math.cos(turn),s=Math.sin(turn),q=Math.sqrt(1-y*y),x=c*q,z=s*q
    const ux=-s,uz=c,vx=y*c,vy=-q,vz=y*s
    let minA=Infinity,minB=Infinity,maxA=-Infinity,maxB=-Infinity
    for(let i=0;i<pos.length;i+=3){
      const a=ux*pos[i]+uz*pos[i+2]
      const b=vx*pos[i]+vy*pos[i+1]+vz*pos[i+2]
      projected[i]=a
      projected[i+1]=b
      projected[i+2]=x*pos[i]+y*pos[i+1]+z*pos[i+2]
      minA=Math.min(minA,a);maxA=Math.max(maxA,a)
      minB=Math.min(minB,b);maxB=Math.max(maxB,b)
    }
    const scaleA=(size-3)/(maxA-minA+1e-8),scaleB=(size-3)/(maxB-minB+1e-8)
    const jitterA=.5+Math.abs(Math.sin(k*5)),jitterB=.5+Math.abs(Math.sin(k*8))
    for(let i=0;i<pos.length;i+=3){
      projected[i]=(projected[i]-minA)*scaleA+jitterA
      projected[i+1]=(projected[i+1]-minB)*scaleB+jitterB
    }
    image.fill(-Infinity)
    for(let i=0;i<index.length;i+=3){
      const a=3*index[i],b=3*index[i+1],d=3*index[i+2]
      const ax=projected[a],ay=projected[a+1],az=projected[a+2]
      const u=projected[b]-ax,v=projected[b+1]-ay,w=projected[b+2]-az
      const l=projected[d]-ax,m=projected[d+1]-ay,n=projected[d+2]-az
      const det=u*m-v*l
      if(Math.abs(det)<.00001)continue
      const inv=1/det
      const x0=Math.ceil(ax+Math.min(0,u,l)),x1=Math.floor(ax+Math.max(0,u,l))
      const y0=Math.ceil(ay+Math.min(0,v,m)),y1=Math.floor(ay+Math.max(0,v,m))
      for(let py=y0;py<=y1;py++){
        const qy=py-ay
        for(let px=x0;px<=x1;px++){
          const qx=px-ax,h=(qx*m-qy*l)*inv
          if(h<0||h>1)continue
          const j=(qy*u-qx*v)*inv
          if(j<0||h+j>1)continue
          const p=py*size+px,depth=az+h*w+j*n
          if(depth>image[p])image[p]=depth
        }
      }
    }
    const bias=Math.min(.21,.44/scaleA+.44/scaleB)
    for(let i=0,j=0;i<pos.length;i+=3,j++){
      const w=x*normal[i]+y*normal[i+1]+z*normal[i+2]
      if(w<=.005)continue
      const diff=image[Math.round(projected[i+1])*size+Math.round(projected[i])]-projected[i+2]
      const b=bias/(.35+w)
      if(diff>b)blocked[j]+=w*Math.min(1,(diff-b)/b)
      totals[j]+=w
    }
  }
  for(let i=0,j=0;i<pos.length;i+=3,j++){
    const value=1-strength*Math.pow(blocked[j]/Math.max(.01,totals[j]),.86)
    color[i]*=value
    color[i+1]*=value
    color[i+2]*=value
  }
}
