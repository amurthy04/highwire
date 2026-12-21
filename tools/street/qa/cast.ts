import * as T from 'three'
import { PeopleMesh, commuterPalette, type Gesture, type WalkerPose } from '../../../src/street/peopleMesh'
import { createLights, EXPOSURE } from '../../../src/environment'
const scene=new T.Scene()
const quality='high'
const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
renderer.setSize(window.innerWidth,window.innerHeight)
renderer.toneMapping=T.ACESFilmicToneMapping
renderer.toneMappingExposure=EXPOSURE
renderer.shadowMap.enabled=true
renderer.shadowMap.type=T.PCFSoftShadowMap
document.body.appendChild(renderer.domElement)
const camera=new T.PerspectiveCamera(46,window.innerWidth/window.innerHeight,.025,110)
const lights=createLights(scene)
lights.key.position.set(-2,4,-3)
lights.key.shadow.camera.left=-6
lights.key.shadow.camera.right=6
lights.key.shadow.camera.top=6
lights.key.shadow.camera.bottom=-6
lights.key.shadow.camera.updateProjectionMatrix()
lights.key.shadow.normalBias=.01
lights.key.shadow.bias=-.000003
lights.key.shadow.camera.near=.1
lights.key.shadow.camera.far=55
lights.key.shadow.camera.updateProjectionMatrix()
scene.background=new T.Color(0x7c92a1)
const ground=new T.Mesh(new T.PlaneGeometry(40,40),new T.MeshLambertMaterial({color:0x808080}))
ground.rotation.x=-Math.PI/2
ground.receiveShadow=true
scene.add(ground)
const people = new PeopleMesh(scene,quality)
// The comparison set retains the original seed order unless an accessory check is requested.
const ids=new URLSearchParams(location.search).has('kit')?[14,5,1,30]:[27,28,29,30]
const actors:WalkerPose[]=Array.from({length:4},(_,j)=>({
  id:ids[j],model:j,x:j*1.04-1.56,y:0,z:0,yaw:0,height:1,width:1,look:0,pitch:0,speed:0,stride:.1,
  gesture:'none',intensity:0,gestureTime:0,palette:commuterPalette(ids[j],j)
}))
people.ready.then(()=>{
 const render=(a:number[],b:number[],gesture:Gesture|'walk'|'run'='none',time=0,lod=0)=>{
   camera.position.fromArray(a)
   camera.lookAt(b[0],b[1],b[2])
   camera.updateMatrixWorld()
   people.begin()
   for(let k=0;k<actors.length;k++) {
     const p=actors[k]
     p.gesture=gesture==='walk'||gesture==='run'?'none':gesture
     p.gestureTime=time
     p.intensity=p.gesture==='none'?0:1
     p.speed=gesture==='walk'?1.48:gesture==='run'?4.1:0
     p.stride=(time+k*.25)%1
     p.pitch=gesture==='selfie'?.15:0
     people.draw(p,lod,time)
   }
   people.end()
   renderer.render(scene,camera)
   return {calls:renderer.info.render.calls,tris:renderer.info.render.triangles}
 }
 Object.assign(window,{render,actors,people,scene,renderer,camera,ready:true})
})
