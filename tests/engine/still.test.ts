import {test} from 'node:test'
import assert from 'node:assert/strict'
import {PerspectiveCamera,Vector3} from 'three'
import {StillLens,lensSample,stillSize} from '../../src/engine/still'

test('Still photos preserve the selected lens plane and restore the full camera after every sample',()=>{
 const lens=new StillLens()
 const camera=new PerspectiveCamera(55,16/9,.03,7000)
 camera.position.set(-210945,725,-188797)
 camera.lookAt(-210944,726,-188795)
 camera.rotateZ(.27)
 camera.updateMatrixWorld(true)
 const origin=camera.position.clone(), projection=camera.projectionMatrix.clone()
 const world=(z:number)=>new Vector3(.12,.25,z).applyMatrix4(camera.matrixWorld)
 const points=[world(-3.22),world(-1.4),world(-43)]
 const screen=points.map(p=>p.clone().project(camera))
 const sampleSum=[0,0,0,0]
 for(let index=0;index<32;index++){
   lens.begin(camera,1920,1080,3.22,.009,{index,count:32})
   const {x,y,jx,jy}=lensSample(index,32)
   assert.ok(x*x+y*y<=1)
   assert.ok(Math.max(Math.abs(jx),Math.abs(jy))<=.5)
   sampleSum[0]+=x;sampleSum[1]+=y;sampleSum[2]+=jx;sampleSum[3]+=jy
   const [focus,near,far]=points.map((p,i)=>p.clone().project(camera).sub(screen[i]).add(new Vector3(jx/960,jy/540,0)))
   assert.ok(focus.length()<1e-8,'focus shift '+focus.length())
   assert.ok(near.length()>.0001&&far.length()>.0001)
   assert.ok(near.dot(far)<0,'the front and rear defocus discs should go in opposite directions')
   lens.end(camera)
   assert.deepEqual(camera.position,origin)
   assert.deepEqual(camera.projectionMatrix,projection)
   assert.ok(points[0].clone().project(camera).distanceTo(screen[0])<1e-10)
 }
 assert.ok(sampleSum.every(n=>Math.abs(n)<1e-9))
})

test('4K export keeps scene aspect ratio, portrait support and texture budget',()=>{
 assert.deepEqual(stillSize(1280,720),{width:3840,height:2160})
 assert.deepEqual(stillSize(720,1280),{width:2160,height:3840})
 for(const [w,h] of [[800,800],[1440,900],[320,852],[5120,1600]]){
  const size=stillSize(w,h)
  assert.ok(size.width*size.height<8_300_000)
  assert.ok(Math.abs(size.width/size.height-w/h)<.001)
  assert.ok(Math.max(size.width,size.height)<=3840)
 }
})
