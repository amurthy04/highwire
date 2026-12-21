import * as T from 'three'
import { Vehicles, paintColor, type VehicleKind } from '../../../src/street/vehicleMesh'
import { createLights, EXPOSURE, lightCycle } from '../../../src/environment'
import { ContactShadows } from '../../../src/street/shadows'
const scene=new T.Scene()
const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
renderer.setSize(window.innerWidth,window.innerHeight)
renderer.toneMapping=T.ACESFilmicToneMapping
renderer.toneMappingExposure=EXPOSURE
renderer.shadowMap.enabled=true
renderer.shadowMap.type=T.PCFSoftShadowMap
document.body.appendChild(renderer.domElement)
const camera=new T.PerspectiveCamera(48,window.innerWidth/window.innerHeight,.04,180)
const lights=createLights(scene)
lights.key.position.set(-10,9,-6)
Object.assign(lights.key.shadow.camera,{left:-12,right:12,top:12,bottom:-12,near:.1,far:70})
lights.key.shadow.camera.updateProjectionMatrix()
lights.key.shadow.normalBias=.023;lights.key.shadow.bias=-.00003
scene.background=new T.Color(0x9bbbd3)
const ground=new T.Mesh(new T.PlaneGeometry(60,60),new T.MeshLambertMaterial({color:0x777470}))
ground.rotation.x=-Math.PI/2
ground.receiveShadow=true
scene.add(ground)
const pano=new T.TextureLoader().load('/street/chrome.webp')
pano.colorSpace=T.SRGBColorSpace
pano.wrapS=T.RepeatWrapping
const decals=new T.TextureLoader().load('/street/decals.webp')
decals.flipY=false
decals.colorSpace=T.SRGBColorSpace
const vehicles=new Vehicles(scene,'high',pano,decals)
const shadows=new ContactShadows(scene)
const render=(a:number[],b:number[],lod=0,night=0)=>{
  camera.position.fromArray(a)
  camera.lookAt(b[0],b[1],b[2])
  camera.updateMatrixWorld()
  lightCycle.night.value=night
  lights.key.intensity=3.5*(1.-night*.94)
  lights.hemi.intensity=1.62*(1.-night*.70)
  vehicles.begin();shadows.begin()
  for(let j=0;j<5;j++) {
    const kind=j as VehicleKind
    const x=(j-2)*3.1,z=j===4?2.9:0
    const p={x,z,y:.015,yaw:0,pitch:0,roll:0,wheel:.38,brake:night,kind,paint:paintColor(kind,j+23),flash:0}
    vehicles.draw(p,lod)
    shadows.add(x,.018,z,0,1.54,j===4?7.2:3.1,.87)
  }
  vehicles.end();shadows.end()
  renderer.render(scene,camera)
  return {calls:renderer.info.render.calls,tris:renderer.info.render.triangles}
}
Object.assign(window,{render,scene,camera,renderer,ready:true})
