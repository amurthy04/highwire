import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import * as T from 'three'
import {loadTile,type GeoTile} from '../../src/geo'
import {Street} from '../../src/street'
import {StreetObstacles} from '../../src/street/obstacles'
import {StreetGraph} from '../../src/street/paths'
import {makeCell} from '../../src/street/network'
import {FixtureTargets} from '../../src/street/targets'
import {hardware} from '../../src/street/hardware'
import {VEHICLES} from '../../src/street/vehicleMesh'
import type {Tree} from '../../src/street/planting'
import {SIGNAL,LAMP,PARKING,BIN,HYDRANT,NEWS,BENCH,STOP,CART,BICYCLE,PLANTER,METER,COLLECTION,RACK,type Site} from '../../src/street/sites'

const tile=(tx=0,tz=0):GeoTile=>({tx,tz,lod:'detail',size:512,areas:[],buildings:[],trees:[],roads:[]})
const site=(kind:number,x:number,z:number,yaw=.71):Site=>({x,z,kind,y:3.7,yaw,style:.625,distance:0,phase:0})
const trunk=(x:number,z:number,size:number):Tree=>({x,z,size,y:5.6,profile:0,turn:.23,hue:.3,value:.64,distance:0})
const close=(a:number,b:number,eps=.0001)=>assert.ok(Math.abs(a-b)<eps,`${a} != ${b}`)

test('Pole, signal and trunk queries use round footprints, real stem scales and stable tile IDs',()=>{
  const index=new StreetObstacles(new StreetGraph()),targets=new FixtureTargets()
  const a=tile(-1,-1),b=tile(0,-1)
  const poles=[site(SIGNAL,-.13,-32),site(LAMP,-5,-32),site(PARKING,-9,-32),site(STOP,-14,-32)]
  const trees=[trunk(.1,-33,1.4),trunk(.1,-35,.19)]
  index.add(a,[],poles)
  index.add(b,trees,[])
  targets.add(a,poles)
  targets.show(poles[0]);targets.show(poles[1])
  const hits=index.query(0,-32,18,[],null)
  assert.equal(hits.length,5)
  const ids=hits.map(o=>o.id).sort()
  assert.equal(new Set(ids).size,5)
  assert.ok(ids.every(Number.isSafeInteger))
  for(const p of targets.perches(0,-32,18))assert.ok(ids.includes(p.id))
  for(const o of hits) {
    assert.equal(o.halfLength,o.halfWidth)
    assert.equal(o.speed,0)
    close(Math.hypot(o.dx,o.dz),1)
    if(o.kind==='tree') {
      close(o.base,trees[0].y)
      close(o.height,o.base+8.69*trees[0].size)
      close(o.halfWidth,.19*trees[0].size)
    } else assert.equal(o.kind,'post')
  }
  // A lamp lies across the bin seam. Its bounding square's corner is air.
  assert.equal(index.query(-4.87,-31.87,0,[],null).length,0)
  assert.equal(index.query(-4.87,-31.87,.03,[],null).length,1)
  assert.equal(index.query(.02,-32,0,[],null).length,1)
  index.remove(a)
  assert.equal(index.query(.02,-32,0,[],null).length,0)
  index.add(a,[],structuredClone(poles))
  assert.deepEqual(index.query(0,-32,18,[],null).map(o=>o.id).sort(),ids)
  assert.equal(index.query(0,-32,-1,[],null).length,0)
  assert.equal(index.query(0,-32,Infinity,[],null).length,0)
})

test('Rotated street furniture fits the detailed bodies, with room above a hard planter rim',()=>{
  const index=new StreetObstacles(new StreetGraph()),owner=tile()
  for(const kind of [BIN,HYDRANT,NEWS,BENCH,BICYCLE,METER,COLLECTION,RACK,CART,PLANTER]){
    const s=site(kind,31.98,64.03)
    index.add(owner,[],[s])
    const [o]=index.query(s.x,s.z,0,[],null)
    assert.equal(o.kind,'fixture')
    assert.equal(o.base,s.y)
    close(Math.hypot(o.dx,o.dz),1)
    const shape=hardware(kind,true)
    shape.computeBoundingBox()
    const {min,max}=shape.boundingBox!
    shape.dispose()
    if(kind===PLANTER){
      close(o.height-o.base,.57*(.93+.16*s.style))
      assert.ok(o.height<s.y+max.y)
    } else {
      close(o.height-o.base,max.y,.004)
      if(kind===CART) {
        close(Math.abs(o.dx),Math.abs(Math.cos(s.yaw)))
        close(o.halfLength,1.09)
      } else {
        close(Math.abs(o.dx),Math.abs(Math.sin(s.yaw)))
        close(o.halfLength,(max.z-min.z)*.5,.007)
        close(o.halfWidth,(max.x-min.x)*.5,.009)
        close(o.x-s.x,Math.cos(s.yaw)*(max.x+min.x)*.5,.01)
      }
    }
    const x=o.x+o.dx*(o.halfLength+.3)-o.dz*(o.halfWidth+.4)
    const z=o.z+o.dz*(o.halfLength+.3)+o.dx*(o.halfWidth+.4)
    assert.equal(index.query(x,z,.499,[],null).length,0)
    assert.equal(index.query(x,z,.501,[],null).length,1)
  }
})

test('Plaza furniture follows live frontage updates, including same-length replacement, without stale hits',()=>{
  const index=new StreetObstacles(new StreetGraph()),owner=tile(-2,1)
  const objects=Array.from({length:80},(_,i)=>site(BENCH,-980+3*i,530))
  index.add(owner,[],objects)
  const all=index.query(-880,530,300,[],null)
  assert.equal(all.length,80)
  const baseIds=new Set(all.map(o=>o.id))
  const a=site(BENCH,-940,620),b=site(PLANTER,-945,644)
  objects.push(a)
  const near=index.query(a.x,a.z,1,[],null)
  const id=near[0].id
  assert.ok(!baseIds.has(id))
  objects[80]=b
  assert.equal(index.query(a.x,a.z,1,[],null).length,0)
  assert.notEqual(index.query(b.x,b.z,1,[],null)[0].id,id)
  objects.push(a)
  assert.equal(index.query(a.x,a.z,1,[],null)[0].id,id)
  assert.equal(index.query(-880,530,300,[],null).length,82)
  objects.length=80
  assert.equal(index.query(a.x,a.z,1,[],null).length,0)
  index.remove(owner)
  assert.equal(index.query(-880,530,300,[],null).length,0)
})

test('Bumpers, parked cars and a moving pursuit van follow live poses across substeps and eviction',()=>{
  const graph=new StreetGraph(),index=new StreetObstacles(graph)
  const owner=tile()
  owner.roads.push({id:7,kind:'primary',points:[0,30,500,30],lanes:3,width:10,oneWay:true,tunnel:false,bridge:false})
  const cell=makeCell(owner,1)
  graph.add(cell)
  const vehicle=(id:number,kind:number,x:number,z:number,parked:boolean)=>({
    ...VEHICLES[kind],id,kind,x,z,parked,y:28.25,yaw:-Math.PI/2,speed:12,route:cell.routes[0],
    direction:1 as const,rank:0,s:0,side:0,flashTime:0,
  })
  const bus=vehicle(0xffffffff,4,13.73,30,false),sedan=vehicle(0,0,32,30,true),van=vehicle(-392137,3,60,30,false)
  const cars=[bus,sedan]
  const [front]=index.query(0,30,8,cars,van)
  assert.equal(front.id,bus.id)
  assert.equal(front.speed,bus.speed)
  close(front.dx,1);close(front.dz,0)
  assert.equal(index.query(0,30,7.97,cars,van).length,0)
  const [parked]=index.query(32,30,0,cars,van)
  assert.equal(parked.id,sedan.id)
  assert.equal(parked.speed,0)
  close(parked.height,sedan.y+VEHICLES[sedan.kind].height)
  const first=index.query(60,30,1,cars,van)
  assert.equal(first[0].id,van.id)
  van.x=74;van.yaw=.82;van.speed=18.4;van.y=20
  cars.reverse()
  assert.equal(index.query(60,30,1,cars,van).length,0)
  const moved=index.query(74,30,1,cars,van)
  assert.equal(first,moved)
  assert.equal(moved[0],first[0])
  assert.equal(moved[0].id,van.id)
  close(moved[0].base,20);close(moved[0].speed,18.4)
  close(moved[0].dx,-Math.sin(.82));close(moved[0].dz,-Math.cos(.82))
  assert.equal(index.query(74,30,1,cars,null).length,0)
  graph.remove(cell)
  assert.equal(index.query(0,30,100,cars,van).length,0)
})

test('Street follows live Midtown instances and keeps the parked vehicle solid after a rescue',async t=>{
  t.mock.method(globalThis,'fetch',async (url:string)=>new Response(await readFile('public'+url)))
  t.mock.method(T.TextureLoader.prototype,'load',(_url:string,loaded?:(tex:T.Texture)=>void)=>{
    const texture=new T.Texture()
    queueMicrotask(()=>loaded?.(texture))
    return texture
  })
  const scene=new T.Scene(),street=new Street(scene,'low')
  t.after(()=>street.dispose())
  const mapped=await loadTile(0,-3)
  street.add(mapped)
  await Promise.all([street.ready,street.whenSettled()])
  const camera=new T.PerspectiveCamera(59,16/9,.06,4400)
  const feet=new T.Vector3(40,.135,-1086)
  camera.position.set(41.71,2.03,-1088.46)
  camera.lookAt(40,1.03,-1086)
  camera.updateMatrixWorld()
  street.update(1/60,feet,camera)
  const fleet=street.audibleCars
  assert.ok(fleet.some(v=>v.parked)&&fleet.some(v=>v.speed>0))
  let checkedCars=0,checkedPosts=0
  const m=new T.Matrix4(),p=new T.Vector3()
  for(const child of scene.children){
    const mesh=child as T.InstancedMesh
    if(!mesh.visible||!mesh.isInstancedMesh)continue
    const vehicle=/^(Sedans|City cabs|Crossovers|Delivery vans|Buses)/.test(mesh.name)
    const post=/^(Traffic signals|Streetlights|Street signs)/.test(mesh.name)
    if(!vehicle&&!post)continue
    for(let n=0;n<mesh.count;n++){
      mesh.getMatrixAt(n,m)
      p.setFromMatrixPosition(m)
      const hits=street.obstacles(p.x,p.z,0)
      if(vehicle){
        const o=hits.find(s=>s.kind==='vehicle'&&s.id===mesh.userData.motionIds[n])
        assert.ok(o)
        close(o.x,p.x);close(o.z,p.z);close(o.base,p.y)
        const forward=new T.Vector3(0,0,-1).transformDirection(m).setY(0).normalize()
        close(o.dx,forward.x);close(o.dz,forward.z)
        checkedCars++
      } else {
        assert.ok(hits.some(s=>s.kind==='post'&&Math.hypot(s.x-p.x,s.z-p.z)<.0001))
        checkedPosts++
      }
    }
  }
  assert.ok(checkedCars>0&&checkedCars<fleet.length&&checkedPosts>0)
  for(const car of fleet)assert.ok(street.obstacles(car.x,car.z,0).some(o=>o.id===car.id))
  street.onIncident=()=>{}
  for(let i=0;i<60&&!street.incident;i++)street.update(.25,feet,camera)
  const at=street.incident
  assert.ok(at)
  const car=fleet.find(v=>v.x===at.x&&v.z===at.z)
  assert.ok(car?.parked)
  const side=Math.sign(car.side*car.direction)
  feet.set(car.x+side*Math.cos(car.yaw)*1.5,.135,car.z-side*Math.sin(car.yaw)*1.5)
  street.update(1/60,feet,camera)
  assert.ok(street.rescue())
  street.update(1/60,feet,camera)
  assert.equal(street.incident,null)
  assert.ok(street.obstacles(feet.x,feet.z,1).some(o=>o.kind==='vehicle'&&o.id===car.id&&o.speed===0))
  street.remove(mapped)
  assert.equal(street.obstacles(feet.x,feet.z,900).length,0)
})
