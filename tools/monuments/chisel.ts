import { finish } from '../../src/combat/rigs/forge'
import type { Forge, Point } from '../../src/combat/rigs/forge'
export { Forge, ZERO, TAU, HALF, shade, finish } from '../../src/combat/rigs/forge'
export type { Point, Ring, Finish } from '../../src/combat/rigs/forge'

export const patina=finish(0x70b1a1)
export const pale=finish(0x83bdae)
export const shadeGreen=finish(0x599787)
export const raw=finish(0x3e655b)
export const deep=finish(0x1e3b35)
export const black=finish(0x14282a)
export const gold=finish(0xffc44e)
export const highlight=finish(0xffdf82)
export const bronze=finish(0xbb6921)
export const clamp=(x:number)=>Math.min(1,Math.max(0,x))
export const sq=(x:number)=>x*x
export const gauss=(d:number,scale=1)=>Math.exp(-sq(d/scale))
export const signpow=(x:number,p:number)=>Math.sign(x)*Math.pow(Math.abs(x),p)
export const mix=(a:number,b:number,w:number)=>a+(b-a)*w
export function smooth(a:number,b:number,x:number){
  const t=clamp((x-a)/(b-a))
  return t*t*(3-2*t)
}
export function hermite(a:number,b:number,c:number,d:number,t:number){
  return b+.5*t*(c-a+t*(2*a-5*b+4*c-d+t*(3*(b-c)+d-a)))
}
/** Cubic interpolation in an irregular profile. The first column is the query axis. */
export function section(points:number[][],k:number):number[] {
  let j=0
  while(j<points.length-2&&points[j+1][0]<k)j++
  const b=points[j],c=points[j+1]
  const a=points[j-1]??b,d=points[j+2]??c
  const t=clamp((k-b[0])/(c[0]-b[0]))
  const out=[]
  for(let i=1;i<b.length;i++)out.push(hermite(a[i],b[i],c[i],d[i],t))
  return out
}

/** Smooth swept drapery, hand and hair profiles. Each cross section is
 * specified in its own local orientation and interpolated along a rail. */
export function flowing(b:Forge,rows:number,cols:number,rail:number[][],color=patina,variation=0) {
  b.grid(cols,rows,(u,v)=>{
    const [x,y,z,rx,ry,rz,tx,ty,tz]=section(rail,v*(rail.length-1))
    const a=u*Math.PI*2
    const q=1+variation*Math.sin(a*6+v*1.3)
    const c=Math.cos(a)*q,s=Math.sin(a)*q
    return [x+rx*c+tx*s,y+ry*c+ty*s,z+rz*c+tz*s]
  },color,true)
}
