import * as T from 'three'
import { EXPOSURE } from '../../src/environment'
import { Sky } from '../../src/engine/sky'
import { Fighter } from '../../src/combat/actors'
import { Rig, RigLibrary } from '../../src/combat/rigs/skeleton'
import { BUILDERS as build } from '../../src/combat/rigs'

const scene = new T.Scene()
const camera = new T.PerspectiveCamera(33, innerWidth / innerHeight, .04, 600)
const renderer = new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
renderer.setSize(innerWidth,innerHeight)
renderer.toneMapping = T.ACESFilmicToneMapping
renderer.toneMappingExposure = EXPOSURE
document.body.appendChild(renderer.domElement)
const sky = new Sky(scene,'high')
await sky.ready
const library = new RigLibrary()
const center = new T.Vector3()
let rig: Rig
let e: Fighter
const point = new T.PointLight(0x39ff7d,0,3.5,1.5)
point.position.set(-.34,.4,.71)
scene.add(point)
window.draw = async (o = {}) => {
  const {kind='doom', distance=4.8, theta=0, pitch=.022, y=-.21, charge=0, threat='hex',
          age=0, t=3, weather='afternoon', glow=0, background='#253747', fov=33, yaw=0,
          behavior='charge', shield=0, sim=30} = o
  if (!rig || kind!==e.kind) {
    rig?.dispose()
    e = new Fighter({id:'preview', kind, position:center},center)
    rig = new Rig(library,e)
    const start = performance.now()
    if(!new URLSearchParams(location.search).has('unpacked')) await library.preload(kind)
    build[kind](rig)
    console.log('rig built in', performance.now()-start,'ms')
    scene.add(rig.root)
  }
  e.elapsed = t
  e.behavior = behavior
  e.shield = shield
  e.threat = threat
  e.age = age
  e.charge = charge
  e.yaw = yaw
  e.distance = distance
  for(let i=0;i<sim;i++) rig.update(1/60)
  if(library.map.image)await library.map.image.decode()
  else await new Promise(resolve=>{T.DefaultLoadingManager.onLoad=resolve})
  sky.set(weather,true)
  if(background) {
    scene.getObjectByName('High clouds').visible=false
    scene.background=new T.Color(background)
  } else {
    scene.getObjectByName('High clouds').visible=true
    scene.background=null
  }
  point.intensity=glow
  camera.fov=fov
  camera.updateProjectionMatrix()
  camera.position.set(Math.sin(theta)*Math.cos(pitch)*distance, y+Math.sin(pitch)*distance, Math.cos(theta)*Math.cos(pitch)*distance)
  camera.lookAt(0,y,0)
  renderer.render(scene,camera)
  return { ...renderer.info.render, bounds:new T.Box3().setFromObject(rig.root).getSize(new T.Vector3()).toArray() }
}
document.body.dataset.ready='true'
