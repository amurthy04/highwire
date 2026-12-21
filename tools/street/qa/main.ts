import * as T from 'three'
import { City } from '../../../src/city'
import { Street } from '../../../src/street'
import { createLights, EXPOSURE, lightCycle } from '../../../src/environment'
import { gridTile } from './fixtures'
import { loadTile } from '../../../src/geo'
import { loadTerrain,elevateTile,terrain } from '../../../src/terrain'
const params = new URLSearchParams(location.search)
const quality = (params.get('q') ?? 'medium') as 'high'|'medium'|'low'
const scene = new T.Scene()
const lights=createLights(scene)
if(params.has('night')){
  lightCycle.night.value=1
  lights.key.intensity=.14
  lights.key.color.setHex(0x9bbdda)
  lights.hemi.intensity=.33
  lights.hemi.color.setHex(0x879abd)
  scene.fog!.color.setHex(0x1d283f)
  scene.background=new T.Color(0x1d283f)
}
if(params.has('storm')){
  lightCycle.storm.value=1
  lights.key.intensity*=.38
  lights.hemi.intensity*=.74
}
const renderer = new T.WebGLRenderer({preserveDrawingBuffer:true,antialias:true})
renderer.setSize(window.innerWidth,window.innerHeight)
renderer.toneMapping=T.ACESFilmicToneMapping
renderer.toneMappingExposure=EXPOSURE
renderer.shadowMap.enabled=quality!=='low'
renderer.shadowMap.type=T.PCFSoftShadowMap
document.body.appendChild(renderer.domElement)
const camera = new T.PerspectiveCamera(55,window.innerWidth/window.innerHeight,.12,6500)
const street = new Street(scene,quality)
const city=params.has('city')?new City(scene,quality):undefined
const x=Number(params.get('x') ?? 256),z=Number(params.get('z') ?? 256),r=Number(params.get('r') ?? 0)
const real = params.has('real')
const pos = new T.Vector3(x,1,z)
const log:any[]=[]
street.onEvent=e=>log.push(e)
const meshes:any[]=[]
function boxes(tile:any) {
  if(params.has('empty'))return
  const cube=new T.BoxGeometry()
  const mat=new T.MeshLambertMaterial({color:0x9b9289})
  const group=new T.InstancedMesh(cube,mat,tile.buildings.length)
  let n=0
  for(const b of tile.buildings) {
    if (b.points.length!==8 || real) continue
    const [x,z,x1,, ,z1]=b.points
    const m=new T.Matrix4().makeScale(x1-x,b.height-b.minGround,z1-z).setPosition((x+x1)/2,(b.height+b.minGround)/2,(z+z1)/2)
    group.setMatrixAt(n++,m)
  }
  group.count=n
  group.castShadow=true; group.receiveShadow=true
  scene.add(group); meshes.push(group)
}
const stats = {time:0,max:0,count:0}
async function run() {
  console.log('loading')
  await Promise.all([street.ready,city?.ready])
  console.log('textures ready')
  if(real || params.has("terrain")) await loadTerrain(x,z)
  for(let dz=-r;dz<=r;dz++) for(let dx=-r;dx<=r;dx++){
    const tx=Math.floor(x/512)+dx,tz=Math.floor(z/512)+dz
    const tile = elevateTile(real ? await loadTile(tx,tz) : gridTile(tx,tz))
    const t=performance.now()
    street.add(tile)
    const cost=performance.now()-t
    stats.time+=cost; stats.max=Math.max(stats.max,cost); stats.count++
    if (city) city.add(tile); else boxes(tile)
    meshes.push(tile)
  }
  pos.y = terrain(x,z)+.16
  city?.update(1/60,pos,camera)
  await Promise.all([city?.whenSettled(),street.whenSettled()])
  lights.key.position.add(pos)
  lights.key.target.position.copy(pos)
  const render=(a:number[],b:number[],frames=1,hero?:number[])=>{
    if(hero) pos.set(hero[0],hero[1],hero[2])
    camera.position.set(a[0],a[1],a[2])
    camera.lookAt(b[0],b[1],b[2])
    camera.updateMatrixWorld()
    city?.update(1/60,pos,camera)
    const time=performance.now()
    for(let i=0;i<frames;i++) street.update(1/60,pos,camera)
    const update=performance.now()-time
    renderer.render(scene,camera)
    const objects=scene.children.filter((o:any)=>o.geometry).map((o:any)=>[o.name || 'object',(o.geometry.index?.count??o.geometry.attributes.position.count)/3*(o.count??o.geometry.instanceCount??1)])
    return {pop:(street as any).people.people.length,stats, update, calls:renderer.info.render.calls, triangles:renderer.info.render.triangles, log, objects, contact:street.nearby}
  }
  console.log('initial render')
  render([x+4,pos.y+5,z+42],[x,pos.y+3,z],3)
  Object.assign(window,{street,city,render,scene,camera,renderer,pos,log,meshes,terrain,ready:true})
}
run()
