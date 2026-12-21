import * as T from 'three'
import {campusSites, campusBuildings} from '../../src/world/landmarks/campus'
import {loadTerrain, terrain, elevateTile} from '../../src/terrain'
import {loadTile} from '../../src/geo'
import {createLights, EXPOSURE, SUN, lightCycle} from '../../src/environment'

const query = new URLSearchParams(location.search)
const target = campusSites.find(e=>e.name===query.get('place'))??campusSites[0]
const all = query.has('full')
const scene = new T.Scene()
const camera = new T.PerspectiveCamera(49,innerWidth/innerHeight,.18,2900)
const renderer = new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true})
renderer.shadowMap.enabled=true
renderer.shadowMap.type=T.PCFSoftShadowMap
renderer.toneMapping=T.ACESFilmicToneMapping
renderer.toneMappingExposure=EXPOSURE
renderer.setSize(innerWidth,innerHeight)
document.body.appendChild(renderer.domElement)
const sky = query.has('sky')?new (await import('../../src/engine/sky')).Sky(scene,'high'):null
const lights=sky??createLights(scene)
const key=lights.key
const {x,z} = target
await loadTerrain(x,z)
const selected = campusSites.filter(e=>e===target||(all&&Math.hypot(e.x-x,e.z-z)<1400))
const start = performance.now()
let loaded=false
const barrier = new Promise<void>(resolve=>{
  T.DefaultLoadingManager.onLoad=()=>{loaded=true;resolve()}
})
const models=selected.map(a=>a.build())
const built=performance.now()-start
for(const m of models)scene.add(m.site.root)
const focus=models[selected.indexOf(target)].site
const city=all?new (await import('../../src/city')).City(scene,'high'):null
const street=all?new (await import('../../src/street')).Street(scene,'high'):null
if(city&&street) {
  camera.position.set(x,terrain(x,z)+27,z)
  city.update(0,camera.position,camera)
  const radius=Number(query.get('radius')??1)
  for(let i=-radius;i<=radius;i++)for(let j=-radius;j<=radius;j++){
    const tx=Math.floor(x/512)+i,tz=Math.floor(z/512)+j
    const raw=await loadTile(tx,tz)
    await loadTerrain(tx*512,tz*512)
    const tile=elevateTile(raw)
    city.add(campusBuildings(tile));street.add(tile)
  }
  await Promise.all([city.ready,city.whenSettled(),street.ready])
}else{
  const landscape=new T.PlaneGeometry(1200,1200,120,120)
  landscape.rotateX(-Math.PI/2)
  const p=landscape.getAttribute('position')
  for(let i=0;i<p.count;i++)p.setY(i,terrain(x+p.getX(i),z+p.getZ(i)))
  landscape.computeVertexNormals()
  const ground=new T.Mesh(landscape,new T.MeshStandardMaterial({color:0x676f4f}))
  ground.position.set(x,0,z)
  ground.receiveShadow=true
  scene.add(ground)
}
await Promise.all([barrier,sky?.ready])
function point(u:number,y:number,v:number){
  const [x,z]=focus.point(u,v)
  return new T.Vector3(x,focus.y+y,z)
}
const shot=async ([u,y,v,a,b,c,night=0,sun=0,fov=49]:number[])=>{
  camera.fov=fov
  camera.updateProjectionMatrix()
  camera.position.copy(point(u,y,v))
  const look=point(a,b,c)
  camera.lookAt(look)
  camera.updateMatrixWorld()
  key.target.position.copy(look)
  const ray = sun===0?SUN:new T.Vector3(Math.sin(sun),.57,-Math.cos(sun)).normalize()
  key.position.copy(look).addScaledVector(ray,400)
  const radius=Math.max(30,Math.min(126,camera.position.distanceTo(look)*1.3))
  Object.assign(key.shadow.camera,{left:-radius,right:radius,top:radius,bottom:-radius})
  key.shadow.camera.updateProjectionMatrix()
  lightCycle.night.value=night
  if(sky){
    sky.set(night?'night':'afternoon',true)
    sky.update(.016,camera.position,camera)
  }else{
    lights.key.intensity=night?.56:3.5
    const fill=scene.children.find(e=>e instanceof T.HemisphereLight) as T.HemisphereLight
    fill.intensity=night?.29:1.62
    scene.background=new T.Color(night?0x1b2940:0x9cbbd3)
  }
  const then=performance.now()
  for(const m of models)m.update?.(0,camera.position)
  const detail=performance.now()-then
  city?.update(.016,camera.position,camera)
  street?.update(.016,camera.position,camera)
  await city?.whenSettled()
  renderer.render(scene,camera)
  return {calls:renderer.info.render.calls,triangles:renderer.info.render.triangles,
          milliseconds:[Math.round(built),Math.round(detail)],
          forms:focus.forms.length,image:renderer.domElement.toDataURL('image/png')}
}
Object.assign(window,{shot,scene,camera,renderer,models,ready:loaded})
