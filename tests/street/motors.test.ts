import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import * as T from 'three'
import {motorcar} from '../../src/street/motorcar'
import {decodeMotors,decodeMotorDetail,FIRST_FITTED,MOTOR_ATTRIBUTES,preloadMotors,separatePanes} from '../../src/street/motorLibrary'
import {motorDepth,Steering,steeringMotion} from '../../src/street/motorDynamics'
import {Vehicles,VEHICLES,type TrafficVisual} from '../../src/street/vehicleMesh'
import {carMaterial} from '../../src/street/motorFinish'
import {buildingReflectionMaps} from '../../src/city/material'

const file=readFileSync('public/street/motors.hwc')
const raw=Uint8Array.from(gunzipSync(file)).buffer
const detailFile=readFileSync('public/street/motor-detail.hwc')
const detail=Uint8Array.from(gunzipSync(detailFile)).buffer

test('Passenger car pack matches the fallback generator at both detail levels',()=>{
  const models=decodeMotors(raw)
  assert.equal(models.size,6)
  for(let kind=0;kind<3;kind++)for(const level of [0,1]){
    const model=models.get(kind*3+level)!
    const built=motorcar(kind,VEHICLES[kind],level===0)
    assert.ok(model.index!.count/3<=(level===0?12000:1100),'vehicle triangle budget')
    assert.deepEqual(model.index!.array,built.index!.array)
    for(const [name] of MOTOR_ATTRIBUTES)assert.deepEqual(model.getAttribute(name).array,built.getAttribute(name).array,
      'Rebuild public/street/motors.hwc with tools/street/bake-motors.ts')
    built.dispose()
    model.dispose()
  }
})

test('Fitted bodies and transparent glass share the baked vertices, occupancy and pivots',()=>{
  const models=decodeMotorDetail(detail)
  assert.equal(models.size,3)
  for(let kind=0;kind<3;kind++){
    const model=models.get(FIRST_FITTED+kind)!
    const built=separatePanes(motorcar(kind,VEHICLES[kind],true,true))
    const idx=model.index!.array,trim=model.getAttribute('trim')
    assert.ok(idx.length/3<=62000,'close passenger vehicle triangle budget')
    assert.deepEqual(model.groups,built.groups)
    assert.deepEqual(idx,built.index!.array)
    for(const [name] of MOTOR_ATTRIBUTES)assert.deepEqual(model.getAttribute(name).array,
      built.getAttribute(name).array,'Rebuild motor-detail.hwc with tools/street/bake-motor-detail.ts')
    assert.equal(model.groups.length,2)
    const [body,panes]=model.groups
    assert.equal(body.start,0)
    assert.equal(panes.start,body.count)
    assert.equal(body.materialIndex,0)
    assert.equal(panes.materialIndex,1)
    assert.equal(body.count+panes.count,idx.length)
    const tags=new Set<number>()
    for(let i=0;i<idx.length;i++){
      const tag=trim.getW(idx[i])
      tags.add(tag)
      assert.equal(tag===2||tag===10||tag===11,i>=body.count,'Only glass may enter the second pass')
    }
    for(const tag of [2,10,11,14,15,16,17,18,19])assert.ok(tags.has(tag),'Missing physical subassembly '+tag)
    built.dispose()
    model.dispose()
  }
})

test('Malformed car packs fail before use',()=>{
  assert.throws(()=>decodeMotors(raw.slice(8)))
  assert.throws(()=>decodeMotors(raw.slice(0,-4)))
  const copy=raw.slice(0)
  const view=new DataView(copy)
  view.setUint16(12+view.getUint32(4,true)*48,65535,true)
  assert.throws(()=>decodeMotors(copy),/index/)
  assert.throws(()=>decodeMotorDetail(raw),/header/)
  assert.throws(()=>decodeMotors(detail),/header/)
  assert.throws(()=>decodeMotorDetail(detail.slice(0,-4)),/dimensions/)
  const corrupt=detail.slice(0)
  const header=new DataView(corrupt)
  header.setUint32(12,header.getUint32(8,true),true)
  assert.throws(()=>decodeMotorDetail(corrupt),/glazing/)
  header.setUint32(12,7,true)
  assert.throws(()=>decodeMotorDetail(corrupt),/glazing/)
})

test('Car streaming handles gzip, server decompression and disposal during fetch',async t=>{
  const previous=Object.getOwnPropertyDescriptor(globalThis,'document')
  Object.defineProperty(globalThis,'document',{configurable:true,value:{}})
  t.after(()=>{
    if(previous)Object.defineProperty(globalThis,'document',previous)
    else Reflect.deleteProperty(globalThis,'document')
  })
  let fetchSignal:AbortSignal|undefined
  const requested:string[]=[]
  let compressed=false
  t.mock.method(globalThis,'fetch',async (url:string,options:RequestInit)=>{
    requested.push(url)
    fetchSignal=options.signal??undefined
    const fitted=url==='/street/motor-detail.hwc'
    return new Response(compressed?Uint8Array.from(fitted?detailFile:file).buffer:(fitted?detail:raw).slice(0))
  })
  const controller=new AbortController()
  for(const fitted of [false,true])for(const gzip of [false,true]){
    compressed=gzip
    const models=await preloadMotors(controller.signal,fitted)
    assert.equal(requested.at(-1),fitted?'/street/motor-detail.hwc':'/street/motors.hwc')
    assert.equal(fetchSignal,controller.signal)
    assert.equal(models?.size,fitted?3:6)
    for(const geometry of models!.values())geometry.dispose()
  }
  const scene=new T.Scene()
  requested.length=0
  const cars=new Vehicles(scene,'high',new T.Texture(),new T.Texture())
  cars.dispose()
  assert.ok(fetchSignal?.aborted)
  await cars.ready
  assert.deepEqual(requested,['/street/motors.hwc','/street/motor-detail.hwc'])
  requested.length=0
  const low=new Vehicles(scene,'low',new T.Texture(),new T.Texture())
  await low.ready
  low.dispose()
  assert.deepEqual(requested,['/street/motors.hwc'])
  assert.equal(scene.children.length,0)
})

test('Road contact, fender and hood geometry stay above ground with consistent winding',()=>{
  const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3(),n=new T.Vector3()
  for(const [id,model] of [...decodeMotors(raw),...decodeMotorDetail(detail)]){
    const fitted=id>=FIRST_FITTED
    const {width,height,length,axle,wheel}=VEHICLES[fitted?id-FIRST_FITTED:Math.floor(id/3)]
    model.computeBoundingBox()
    const box=model.boundingBox!
    assert.ok(Math.abs(box.min.y)<.00001,'Tires touch the road')
    assert.ok(box.max.y>=height-.01&&box.max.y<=height+.16)
    assert.ok(box.max.x<=width*.5+.23&&Math.abs(box.max.x+box.min.x)<.001)
    assert.ok(Math.max(Math.abs(box.min.z),box.max.z)<=length*.5+.06)
    const pos=model.getAttribute('position'),ns=model.getAttribute('normal'),hinge=model.getAttribute('axle')
    const hubs=new Set<string>(),carriers=new Set<string>()
    for(let i=0;i<pos.count;i++){
      assert.ok(Math.abs(n.fromBufferAttribute(ns,i).length()-1)<.0005)
      if(hinge.getX(i)!==0){
        assert.ok(Math.abs(Math.abs(hinge.getX(i))-wheel)<.0001)
        assert.ok(Math.abs(Math.abs(hinge.getY(i))-axle)<.0001)
        const set=hinge.getX(i)>0?hubs:carriers
        set.add(Math.sign(pos.getX(i))+','+Math.sign(hinge.getY(i)))
      }
    }
    if(fitted||id%3===0)assert.equal(hubs.size,4)
    if(fitted)assert.deepEqual(carriers,hubs,'Calipers share a steering pivot without spinning')
    const idx=model.index!.array
    for(let i=0;i<idx.length;i+=3){
      const x=idx[i],y=idx[i+1],z=idx[i+2]
      a.fromBufferAttribute(pos,x)
      b.fromBufferAttribute(pos,y).sub(a).cross(c.fromBufferAttribute(pos,z).sub(a))
      assert.ok(b.length()>1e-8,'No zero-area triangles')
      n.fromBufferAttribute(ns,x).add(a.fromBufferAttribute(ns,y)).add(c.fromBufferAttribute(ns,z))
      assert.ok(b.normalize().dot(n.normalize())>-.15,'No flipped panel normals')
    }
    model.dispose()
  }
})

test('Steering wraps heading across pi, holds at lights and ignores old or teleported samples',()=>{
  const car:TrafficVisual={id:59273,x:0,y:0,z:0,yaw:Math.PI-.012,pitch:0,roll:0,
    wheel:0,brake:0,kind:0,paint:0x332211,flash:0}
  const rack=new Steering(),d=VEHICLES[0]
  const update=(yaw:number,travel:number)=>{
    car.yaw=yaw
    car.wheel+=travel/d.wheel
    rack.begin()
    return rack.angle(car,d)
  }
  assert.equal(update(car.yaw,0),0)
  const deflection=update(-Math.PI+.012,.37)
  const expected=Math.atan(2*d.axle*.024/.37)*(1-Math.exp(-.37*2.95))
  assert.ok(Math.abs(deflection-expected)<1e-8)
  assert.equal(update(car.yaw,0),deflection)
  assert.equal(update(car.yaw+.24,4),0)
  assert.ok(update(car.yaw-.01,.16)<0)
  car.parked=true
  assert.equal(update(car.yaw+.1,.19),0)
  car.parked=false
  assert.ok(update(car.yaw+.31,.1)>0)
  for(let i=0;i<6;i++)rack.begin()
  assert.equal(update(car.yaw+.04,.19),0)
})

test('Close range hysteresis and instance IDs survive camera-driven order changes',async()=>{
  for(const [quality,count,range] of [['high',3,17],['medium',1,8.5]] as const){
    const scene=new T.Scene(),batch=new Vehicles(scene,quality,new T.Texture(),new T.Texture())
    await batch.ready
    const fleet:TrafficVisual[]=[0xfffffffe,0xffffffff,0,287].map((id,i)=>({
      id,x:i*4,y:.3,z:.5,yaw:.2,pitch:-.02,roll:.01,wheel:.7,brake:.2,kind:0,paint:0xefbf86,flash:0
    }))
    const draw=(cars:TrafficVisual[],base:number)=>{
      batch.begin()
      for(let i=0;i<cars.length;i++)batch.draw(cars[i],base+i*.4)
      batch.end()
    }
    const get=(name:string)=>scene.getObjectByName(name) as T.InstancedMesh
    const ids=(m:T.InstancedMesh)=>{
      assert.ok(m.userData.motionIds instanceof Float64Array)
      return Array.from(m.userData.motionIds.slice(0,m.count))
    }
    draw(fleet,4)
    const close=get('Sedans LOD 0'),regular=get('Sedans LOD 0 road'),tire=get('Tire contact patches')
    assert.equal(close.count,count)
    assert.equal(regular.count,4-count)
    assert.deepEqual(ids(close),fleet.slice(0,count).map(c=>c.id))
    assert.deepEqual(ids(regular),fleet.slice(count).map(c=>c.id))
    assert.deepEqual(ids(tire),fleet.map(c=>c.id))
    const materials=close.material as T.Material[]
    assert.equal(materials.length,2)
    assert.equal(materials[0].transparent,false)
    assert.equal(materials[1].transparent,true)
    assert.equal(materials[1].depthWrite,false)
    assert.ok(close.customDepthMaterial)
    fleet.reverse()
    fleet[0].yaw+=.034
    fleet[0].wheel+=.3
    draw(fleet,4)
    assert.deepEqual(ids(close),fleet.slice(0,count).map(c=>c.id))
    assert.deepEqual(ids(tire),fleet.map(c=>c.id))
    const rack=close.geometry.getAttribute('rack')
    assert.ok(rack.getX(0)>0)
    assert.ok(Math.abs(rack.getY(0)-(.5*VEHICLES[0].width-.118))<1e-5)
    const first=fleet.slice(0,1)
    draw(first,range+1.3)
    assert.equal(close.count,1)
    draw(first,range+2.4)
    assert.equal(close.count,0)
    assert.deepEqual(ids(regular),[first[0].id])
    draw(first,range+.1)
    assert.equal(close.count,0)
    draw(first,range-.1)
    assert.equal(close.count,1)
    batch.dispose()
    assert.equal(scene.children.length,0)
  }
})

test('Shadows and visible body use identical steering and occupant transforms',()=>{
  const shaders=new Set<string>()
  for(const pass of ['coach','glass','depth'] as const){
    const depth=pass==='depth'
    const mat=depth?motorDepth():carMaterial(new T.Texture(),new T.Texture(),'high',pass)
    const shader={...T.ShaderLib[depth?'depth':'lambert'],uniforms:{}} as Parameters<T.Material['onBeforeCompile']>[0]
    mat.onBeforeCompile(shader,{} as T.WebGLRenderer)
    assert.ok(shader.vertexShader.includes(steeringMotion))
    assert.match(shader.vertexShader,/attribute vec2 rack/)
    if(!depth){
      assert.match(shader.vertexShader,/steerWheel\(\)\*objectNormal.xz/)
      assert.equal(shader.uniforms.uSigns,buildingReflectionMaps.uSigns)
    }
    shaders.add(mat.customProgramCacheKey())
    mat.dispose()
  }
  assert.equal(shaders.size,3)
})

test('Traffic batches share geometry and retain mode, rolling, stop and turn signals',async()=>{
  const scene=new T.Scene()
  const batch=new Vehicles(scene,'high',new T.Texture(),new T.Texture())
  await batch.ready
  const sedan:TrafficVisual={x:0,y:0,z:0,yaw:0,pitch:0,roll:0,wheel:2.2,brake:.841,kind:0,paint:0xfefeff,flash:.38}
  batch.begin()
  batch.draw(sedan,5)
  batch.draw({...sedan,x:5,parked:true},7)
  batch.draw({...sedan,x:9,kind:2},11)
  batch.draw({...sedan,x:80},80)
  batch.draw({...sedan,x:200},200)
  batch.end()
  assert.equal(scene.children.length,5)
  const tires=scene.getObjectByName('Tire contact patches') as T.InstancedMesh
  assert.equal(tires.count,3)
  const pair=scene.getObjectByName('Sedans LOD 0') as T.InstancedMesh
  assert.equal(pair.count,2)
  const drive=pair.geometry.getAttribute('drive')
  assert.ok(Math.abs(drive.getX(0)-2.2)<1e-5)
  assert.ok(Math.abs(drive.getY(0)-.841)<1e-5)
  assert.ok(Math.abs(drive.getZ(0)-.38)<1e-5)
  assert.equal(drive.getW(1)-drive.getW(0),4)
  const suv=scene.getObjectByName('Crossovers LOD 0') as T.InstancedMesh
  assert.equal(Math.floor(suv.geometry.getAttribute('drive').getW(0)/8),2)
  batch.begin()
  batch.end()
  assert.ok(scene.children.every(o=>!o.visible))
  batch.dispose()
  assert.equal(scene.children.length,0)
})

test('Pursuit, trapped and parked vans share their detailed commercial body and independent lights',async()=>{
  const scene=new T.Scene()
  const batch=new Vehicles(scene,'high',new T.Texture(),new T.Texture())
  await batch.ready
  const van:TrafficVisual={kind:3,id:-392137,x:0,y:0,z:0,yaw:.32,pitch:-.053,roll:.01,
    wheel:4.2,brake:.8,paint:0xf55715,flash:1}
  batch.begin()
  batch.draw(van,52,'pursuit')
  batch.draw({...van,x:7,parked:true},43,'rescue')
  batch.draw({...van,x:14,parked:true,flash:0},16)
  batch.draw({...van,kind:4,z:20},21)
  batch.draw({...van,z:89},89)
  batch.draw({...van,z:155},155)
  batch.end()
  const chase=scene.getObjectByName('Delivery vans LOD 0') as T.InstancedMesh
  assert.equal(chase.count,3)
  assert.equal(chase.userData.motionIds[0],-392137)
  const data=chase.geometry.getAttribute('drive')
  assert.equal(data.getW(0),3*8,'commercial front plate')
  assert.equal(data.getW(1),3*8+4+64,'trapped driver, engine off')
  assert.equal(data.getW(2),3*8+4,'driver extracted')
  assert.deepEqual([data.getZ(0),data.getZ(1),data.getZ(2)],[1,1,0])
  const pos=new T.Vector3()
  const matrix=new T.Matrix4()
  chase.getMatrixAt(0,matrix)
  assert.ok(pos.setFromMatrixPosition(matrix).length()<.001)
  const paint=new T.Color()
  chase.getColorAt(0,paint)
  assert.equal(paint.getHex(),van.paint)
  const far=scene.getObjectByName('Delivery vans LOD 2') as T.InstancedMesh
  const farTrim=far.geometry.getAttribute('trim')
  assert.ok(Array.from({length:farTrim.count},(_,i)=>farTrim.getW(i)).includes(4),'Headlamps remain visible at distance')
  for(const name of ['Delivery vans LOD 0','Delivery vans LOD 1','Buses LOD 0']){
    const body=scene.getObjectByName(name) as T.InstancedMesh
    const trim=body.geometry.getAttribute('trim')
    const panes=new Set<number>()
    const roles=new Set<number>()
    for(let i=0;i<trim.count;i++){
      const tag=trim.getW(i)
      roles.add(Math.floor(tag))
      if(tag!==2)continue
      panes.add(trim.getZ(i))
      assert.ok(trim.getY(i)>=0&&trim.getY(i)<=1)
    }
    assert.ok(panes.has(1)&&panes.has(3),name+' retains windshield and side-window coordinates')
    assert.ok(roles.has(4)&&roles.has(5),name+' lamps')
    if(name.includes('LOD 0'))assert.ok(roles.has(7)&&roles.has(24),name+' signals and plate')
  }
  batch.dispose()
  assert.equal(scene.children.length,0)
})

test('Vehicle glass reads the shared live city and sign atlases only on High',()=>{
  for(const q of ['high','medium','low'] as const){
    const material=carMaterial(new T.Texture(),new T.Texture(),q)
    const shader={...T.ShaderLib.lambert,uniforms:{}} as Parameters<T.Material['onBeforeCompile']>[0]
    material.onBeforeCompile(shader,{} as T.WebGLRenderer)
    if(q==='high'){
      assert.equal(shader.uniforms.uBays,buildingReflectionMaps.uBays)
      assert.equal(shader.uniforms.uSigns,buildingReflectionMaps.uSigns)
    }else assert.ok(!shader.uniforms.uBays)
    assert.match(shader.vertexShader,/objectNormal.yz=wheelRoll/)
    assert.match(shader.fragmentShader,/upholstery\(vCarSpace/)
    assert.match(shader.fragmentShader,/cabinLight\(vBody.rgb/)
    material.dispose()
  }
})
