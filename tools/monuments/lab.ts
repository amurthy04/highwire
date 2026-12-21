// @ts-nocheck
import * as T from 'three'
import { Sky } from '../../src/engine/sky'
import { Cinema } from '../../src/engine/cinema'
import { loadTerrain } from '../../src/terrain'
import { flag } from '../../src/world/landmarks/harbor/flag'
import { Foundry } from '../../src/world/landmarks/harbor/surface'
import { decodeHarbor } from '../../src/world/landmarks/harbor/stream'
import { harborSite } from '../../src/world/landmarks/harbor/plan'
import { silhouette } from '../../src/world/landmarks/harbor/skyline'
const canvas=document.createElement('canvas')
document.body.appendChild(canvas)
const scene=new T.Scene()
const camera=new T.PerspectiveCamera(38,innerWidth/innerHeight,.065,6200)
const sky=new Sky(scene,'high')
const cinema=new Cinema(canvas,'high')
cinema.motionBlur=false
cinema.resize(innerWidth,innerHeight,1)
const probe=new T.DirectionalLight(0xffeed1,0)
scene.add(probe,probe.target)
const models=new Map()
const lib=new Foundry()
await Promise.all([sky.ready,loadTerrain(-4965,6572)])
async function get(name,tier) {
  const id=name+tier
  if(!models.has(id)){
    const site=harborSite(name)
    if(tier==='far')site.root.add(silhouette(name,site))
    else{
      const response=await fetch('/monuments/'+name+'-'+tier+'.coast')
      const bytes=await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
      const root=decodeHarbor(bytes,tier,lib)
      site.root.add(root)
    }
    flag(site,name)
    models.set(id,site)
    scene.add(site.root)
  }
  return models.get(id)
}
window.draw=async (o={})=>{
  const {name='liberty',tier='near',weather='afternoon',background=null,focus=[0,70,0],fov=38,
      distance=78,theta=0,pitch=.015,shadows=true,key=0,denoise=false}=o
  const site=await get(name,tier)
  for(const item of models.values())item.root.visible=item===site
  await Promise.all([...lib.loaded.values()].map(async tex=>{
    for(let i=0;i<200&&!tex.image;i++)await new Promise(r=>setTimeout(r,10))
    if(tex.image)await tex.image.decode()
  }))
  const center=site.root.localToWorld(new T.Vector3(...focus))
  camera.fov=fov
  camera.updateProjectionMatrix()
  camera.position.set(Math.sin(theta)*Math.cos(pitch)*distance,Math.sin(pitch)*distance,Math.cos(theta)*Math.cos(pitch)*distance)
  camera.position.applyQuaternion(site.root.quaternion).add(center)
  camera.lookAt(center)
  sky.set(weather,true)
  sky.update(1/60,center,camera)
  scene.getObjectByName('High clouds').visible=!background
  scene.background=background?new T.Color(background):null
  probe.position.copy(center).add(new T.Vector3(.22,.84,1))
  probe.target.position.copy(center)
  probe.intensity=key
  cinema.renderer.shadowMap.enabled=shadows
  cinema.reset()
  cinema.draw(scene,camera,1/60)
  let triangles=0,calls=0
  site.root.traverse(m=>{if(m.isMesh){triangles+=m.geometry.index.count/3;calls++}})
  return {triangles,calls}
}
document.body.dataset.ready='true'
