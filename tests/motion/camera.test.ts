import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Scene,Mesh,Vector3} from 'three'
import type {Hero} from '../../src/hero'
import {Motion} from '../../src/motion'
import {ChaseCamera} from '../../src/engine/camera'
import {Strands} from '../../src/engine/strands'
import {city,north,still} from './fixtures'

test('Hard landing eases vertical lens speed without losing the subject',()=>{
  const w=city(),m=new Motion(w),camera=new ChaseCamera(w)
  const input={move:still.clone(),forward:north.clone(),yaw:0,pitch:0,zoom:0,horizontal:0,vertical:0,strike:false,snare:false,surge:false}
  m.teleport(new Vector3(0,42,0),north)
  m.vel.set(0,-37,-24)
  camera.resize(1920,1080)
  camera.reset(m)
  let y=camera.lens.position.y,vy=0
  for(let i=0;i<150;i++){
    const dt=1/60
    camera.steer(dt,m,input)
    const ground=m.grounded
    m.update(dt,input)
    if(!ground&&m.grounded)camera.land(1)
    camera.update(dt,m)
    const speed=(camera.lens.position.y-y)/dt
    if(i>0)assert.ok(Math.abs(speed-vy)<8)
    y=camera.lens.position.y
    vy=speed
    assert.ok(Math.abs(m.pos.clone().add(new Vector3(0,1,0)).project(camera.lens).y)<.36)
  }
})
test('A rendered wrapped web includes the exact bend and far hook as ribbon vertices',()=>{
  const scene=new Scene(),web=new Strands(scene),m=new Motion(city())
  const elbow=new Vector3(6,13,-9),hook=new Vector3(12,24,-7)
  m.anchors.push({point:elbow,bends:[hook],side:1,length:17,age:.46,buildingId:3,tension:.7})
  const hand={wrist:(_side:number,p:Vector3)=>p.set(1,1,1)} as Hero
  web.update(1/60,m,hand,1080)
  const mesh=scene.children.find(x=>x.visible) as Mesh
  const positions=mesh.geometry.getAttribute('position')
  const vertices=Array.from({length:positions.count},(_,i)=>new Vector3().fromBufferAttribute(positions,i).add(mesh.position))
  assert.ok(vertices.some(p=>p.distanceTo(elbow)<1e-6))
  assert.ok(vertices.at(-1)!.distanceTo(hook)<1e-6)
  web.dispose()
})
