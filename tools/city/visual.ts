import * as THREE from 'three'
import { City } from '../../src/city'
import { SpatialIndex } from '../../src/world/spatial'
import { Landmarks } from '../../src/world/landmarks'
import { surveyedTowers } from '../../src/world/landmarks/manhattan'
import { createLights, EXPOSURE, SUN, lightCycle, type Quality } from '../../src/environment'
import { loadTile } from '../../src/geo'
import { loadTerrain, elevateTile, terrain } from '../../src/terrain'
import { loadRoofs, applySurveys } from '../../src/world/roofs'

const q = new URLSearchParams(location.search)
const cityName=q.get('place')||'midtown'
const quality=(q.get('quality')??'high') as Quality
const radius=Number(q.get('radius')??1)
const streets=q.has('streets')
const scene=new THREE.Scene()
const sky=q.has('sky')?new (await import('../../src/engine/sky')).Sky(scene,quality):null
const lights=sky??createLights(scene), key=lights.key
if(q.has('skyfirst')) {
  const dome=scene.getObjectByName('High clouds')
  if(dome)dome.renderOrder=-1000
}
const city = new City(scene,quality)
const grid = new SpatialIndex()
const sites = q.has('sites') ? new Landmarks(scene,grid) : null
city.onProps=(owner,forms)=>forms ? grid.register(owner,forms) : grid.unregister(owner)
const street=streets?new (await import('../../src/street')).Street(scene,quality):null
const camera=new THREE.PerspectiveCamera(55,innerWidth/innerHeight,.12,6650)
const cinema=q.has('cinema')?new (await import('../../src/engine/cinema')).Cinema(document.createElement('canvas'),quality):null
const renderer=cinema?.renderer??new THREE.WebGLRenderer({antialias:quality!=='low',preserveDrawingBuffer:true})
cinema?.resize(innerWidth,innerHeight)
renderer.setSize(innerWidth,innerHeight)
renderer.toneMapping=THREE.ACESFilmicToneMapping
renderer.toneMappingExposure=EXPOSURE
renderer.shadowMap.enabled=quality!=='low'
renderer.shadowMap.type=THREE.PCFSoftShadowMap
document.body.appendChild(renderer.domElement)
const stats={buildings:0,raw:0,setup:0,near:0,coarse:0}
const before=performance.now()
let x=0,z=0
if(cityName==='princeton') { x=-57000; z=44400 }
if(q.has('x'))x=Number(q.get('x'))
if(q.has('z'))z=Number(q.get('z'))
city.focus({x,z},q.has('clear')?4:0)
await sites?.focus({x,z})
const px=Math.floor(x/512),pz=Math.floor(z/512)
if (!streets) {
  const floor=new THREE.Mesh(new THREE.PlaneGeometry(10000,10000),new THREE.MeshLambertMaterial({color:0x6d6b66}))
  floor.rotation.x=-Math.PI/2
  floor.receiveShadow=true
  floor.position.set(x,0,z)
  scene.add(floor)
}

const tiles=[]
for(let i=px-radius;i<=px+radius;i++)for(let j=pz-radius;j<=pz+radius;j++) tiles.push([i,j])
if(q.has('far')) {
  const fx=Math.floor(px/4),fz=Math.floor(pz/4)
  const r=Number(q.get('far'))
  for(let i=fx-r;i<=fx+r;i++)for(let j=fz-r;j<=fz+r;j++)tiles.push([i,j,1])
}
for (const [tx,tz,far] of tiles) {
  const span=far?2048:512
  const tile=await loadTile(tx,tz,far?'distant':'detail')
  await loadTerrain(tx*span,tz*span)
  stats.raw+=tile.buildings.length
  const t=elevateTile(tile)
  const b=far||q.has('skip')?t:applySurveys(t,await loadRoofs(Math.floor(tx/4),Math.floor(tz/4)))
  stats.buildings+=b.buildings.length
  city.add(sites?surveyedTowers(b):b)
  street?.add(t)
}
await Promise.all([city.ready,city.whenSettled(),street?.ready,sky?.ready])
for (const o of scene.children) {
  if(!(o as THREE.Mesh).geometry || !o.name.startsWith('Architecture'))continue
  const n=(o as THREE.Mesh).geometry.index!.count/3
  if(o.name.includes('detail'))stats.near+=n
  else if(o.visible) stats.coarse+=n
}
stats.setup=performance.now()-before
console.log('stats',JSON.stringify(stats))
const shoot = async (args:number[]) => {
  const [x,y,z,tx,ty,tz,night=0,storm=0,dusk=0]=args
  camera.position.set(x,y,z)
  camera.lookAt(tx,ty,tz)
  camera.updateMatrixWorld()
  lights.key.target.position.set(x,y,z)
  lights.key.position.copy(camera.position).addScaledVector(SUN,400)
  lightCycle.night.value=night
  lightCycle.storm.value=storm
  if(sky) {
    sky.set(night?'night':storm?'rain':dusk?'sunset':'afternoon',true)
    sky.update(.016,camera.position,camera)
  } else if(scene.fog) {
    scene.fog.color.set(night?0x162a43:storm?0xa1b6cd:0xc0d2e3)
    scene.background=scene.fog.color.clone()
  }
  sites?.update(.016,camera.position)
  city.update(.016,camera.position,camera)
  street?.update(.016,camera.position,camera)
  await city.whenSettled()
  if(cinema) {cinema.reset();cinema.draw(scene,camera,.016)}
  else renderer.render(scene,camera)
  return {calls:renderer.info.render.calls,count:renderer.info.render.triangles,
    bytes:renderer.info.memory.geometries,ground:terrain(x,z)}
}
Object.assign(window,{ready:true,shoot,city,camera,renderer,scene,grid})
