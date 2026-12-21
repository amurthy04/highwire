import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {SkyAperture} from '../../src/hero/aperture'
import type {MotionWorld,MotionBuilding} from '../../src/motion/types'

const box=(x:number,z:number,dx:number,dz:number,height:number)=>({
  id:1,base:0,height,points:[x,z,x+dx,z,x+dx,z+dz,x,z+dz]
})
const street=(...buildings:MotionBuilding[]):MotionWorld=>({
  query:()=>buildings,
  floor:()=>0,water:()=>false
})
const along=(h:Float32Array,x:number,y:number,z:number)=>h[0]+x*h[1]+y*h[2]+z*h[3]+
  x*x*h[4]+y*y*h[5]+z*z*h[6]+x*z*h[7]+x*y*h[8]+y*z*h[9]

test('A uniform courtyard masks the same sky as a cone of the same elevation',()=>{
  const camera=new SkyAperture(),h=camera.lobes
  const radius=12
  const b=box(-25,-25,50,50,13.21)
  const curve=[]
  for(let k=0;k<64;k++)curve.push(radius*Math.cos(k*Math.PI/32),-radius*Math.sin(k*Math.PI/32))
  b.points.push(...curve)
  camera.update(street({...b,holes:[4]}),new Vector3(),0)
  const root=.5**.5
  assert.ok(Math.abs(h[10]-root)<.0001)
  assert.ok(Math.abs(along(h,0,1,0)-.5)<.013)
  for(const v of h.subarray(12))assert.ok(Math.abs(v-root)<.0001)
  assert.ok(Math.abs(along(h,1,0,0)-along(h,0,0,1))<1e-5)
  camera.update(undefined,new Vector3(),.016)
  assert.ok(h.every(c=>c===0))
})

test('A single wall masks one shoulder, with a continuous contour across the azimuth seam',()=>{
  const camera=new SkyAperture(),h=camera.lobes,w=street(box(6,-89,13,178,43))
  camera.update(w,new Vector3(),0)
  assert.ok(along(h,1,0,0)>.44)
  assert.ok(Math.abs(along(h,-1,0,0))<.04)
  assert.ok(Math.abs(h[12+31]-h[13])<.0001)
  assert.ok(h[12]>.97&&h[28]===0)
  const blocked=h[10]
  camera.update(w,new Vector3(0,14,0),1/30)
  assert.ok(h[10]>0&&h[10]<blocked)
  camera.update(w,new Vector3(0,45,0),1/60)
  assert.ok(h.every(c=>c===0))
})

test('A rising player sheds the two sides of an avenue smoothly, even as distant buildings stream',()=>{
  const camera=new SkyAperture(),h=camera.lobes
  const buildings=[box(-39,-100,27,200,45),box(12,-100,27,200,45)]
  let queries=0
  const w={...street(),query:()=>{queries++;return buildings}}
  const p=new Vector3()
  camera.update(w,p,0)
  assert.ok(along(h,1,0,0)>along(h,0,0,1)+.07)
  assert.ok(Math.abs(along(h,1,0,0)-along(h,-1,0,0))<1e-6)
  const initial=h[10]
  for(let frame=0;frame<120;frame++){
    const prev=h[10]
    p.y+=.5
    camera.update(w,p,1/60)
    assert.ok(h[10]<=prev+.00001&&prev-h[10]<.064)
  }
  assert.ok(initial>.62&&h[10]<.001)
  assert.ok(queries<50)
  buildings.push(box(-50,235,100,50,200))
  camera.update(w,p,.02,true)
  assert.ok(h.every(c=>c===0))
  buildings.push(box(10,-15,25,30,90))
  for(let k=0;k<60;k++)camera.update(w,p,1/60)
  assert.ok(h[10]>.18)
})
