import * as T from 'three'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import {RoomEnvironment} from 'three/examples/jsm/environments/RoomEnvironment.js'
import {createLights, EXPOSURE} from '../../src/environment'

const renderer = new T.WebGLRenderer({antialias:true, preserveDrawingBuffer:true})
document.body.appendChild(renderer.domElement)
renderer.toneMapping=T.ACESFilmicToneMapping
renderer.toneMappingExposure=EXPOSURE
const scene=new T.Scene()
const {key}=createLights(scene)
scene.background=new T.Color(0x8496a6)
scene.fog=null
const pmrem=new T.PMREMGenerator(renderer)
scene.environment=pmrem.fromScene(new RoomEnvironment(),.04).texture
pmrem.dispose()
const camera = new T.PerspectiveCamera(36,1,.04,30)
const params = new URLSearchParams(window.location.search)
const raw=params.has('raw')
let hero:any
if (raw) {
  const gltf=await new GLTFLoader().loadAsync('/hero/suit.glb')
  hero={root:gltf.scene, update(){}}
} else {
  const modulePath='/src/hero/index.ts'
  const {createHero}=await import(/* @vite-ignore */ modulePath)
  hero=await createHero()
}
scene.add(hero.root)
const floor = new T.Mesh(new T.PlaneGeometry(100, 100),new T.MeshStandardMaterial({color:0x777e86,roughness:.86}))
floor.rotation.x=-Math.PI/2; floor.position.y=-.001
scene.add(floor)
const state={
  pos:new T.Vector3(0,0,0),vel:new T.Vector3(0,0,0),forward:new T.Vector3(0,0,-1),
  wallNormal:new T.Vector3(0,0,1),anchors:[],mode:'idle',age:2,phase:0,roll:0,trickAxis:'forward',grounded:true,impact:8,
  charge:0,boostCooldown:0,evadeCooldown:0,evadeAge:2,invulnerable:false,level:1,clinging:false
}
const reset=()=>{state.vel.set(0,0,0);state.mode='idle';state.phase=0;state.anchors=[]}
function pose(o:any={}) {
  reset()
  state.mode=o.mode||'idle'
  state.clinging=!!o.clinging
  state.age=o.age??2
  state.phase=o.phase??.5
  state.vel.fromArray(o.vel??(o.mode==='run'?[0,0,-7]:[0,0,0]))
  state.roll=o.roll??0
  state.trickAxis=o.axis??'forward'
  state.wallNormal.fromArray(o.wall??[0,0,1])
  state.charge=o.charge??1
  state.grounded=o.grounded??['idle','run','perch','land','charge'].includes(state.mode)
  const target=o.anchor??[18,25,-17]
  if(o.mode==='swing')state.anchors=[{point:new T.Vector3(...target), side:o.side??1, tension:o.tension??1, age:state.age, length:40, buildingId:1} as never]
  if(o.mode==='charge')state.anchors=[-1,1].map(side=>({point:new T.Vector3(18*side,13,-10),side,tension:1,age:1,length:30,buildingId:1})) as never[]
  const overlay=o.action?{action:o.action,actionPhase:o.phase??.4,aim:new T.Vector3(...(o.aim??[0,0,-1]))}:undefined
  const frames=o.frames??(raw?1:24)
  for(let i=0;i<frames;i++)hero.update(o.dt??1/60,state,overlay)
  floor.visible=o.floor??state.grounded
  key.position.fromArray(o.sun??[-3,2,1.6])
}
function draw(o:any) {
  const {cols=1,rows=1,w=448,h=700,poses=[{}]}=o
  renderer.setSize(cols*w,rows*h)
  renderer.setScissorTest(true)
  for (let i=0;i<poses.length;i++) {
    const view=poses[i]
    pose(view)
    const left=(i%cols)*w
    const top=(rows-1-Math.floor(i/cols))*h
    renderer.setViewport(left,top,w,h)
    renderer.setScissor(left,top,w,h)
    camera.aspect=w/h;camera.fov=view.fov??o.fov??36;camera.updateProjectionMatrix()
    const yaw=(view.az??o.az??0)*Math.PI/180
    const pitch=(view.el??o.el??0)*Math.PI/180
    const target=new T.Vector3(...(view.at??o.at??[0,.95,0]))
    const d=view.d??o.d??3.18
    camera.position.set(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch)).multiplyScalar(d).add(target)
    camera.lookAt(target)
    renderer.render(scene,camera)
  }
  renderer.setScissorTest(false)
  return renderer.info.render
}
Object.assign(window,{draw,pose,scene,hero,state,renderer,camera})
if(!params.has('capture'))draw({cols:3,poses:[{az:180},{az:38},{az:0}]})
document.body.dataset.ready='1'
