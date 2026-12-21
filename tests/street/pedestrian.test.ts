import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import * as T from 'three'
import {commuterPalette,PeopleMesh,type WalkerPose} from '../../src/street/peopleMesh'
import {WalkerGait,strideLength} from '../../src/street/walkerGait'
import {attire,BAG,SPECS,SCARF,HAT,TRIM,COLLAR,HAND} from '../../src/street/commuterDetails'
import {Pedestrians} from '../../src/street/pedestrians'
import {StreetGraph,walkOffset} from '../../src/street/paths'
import {random} from '../../src/street/math'
import {makeCell} from '../../src/street/network'
import {ContactShadows} from '../../src/street/shadows'
import {BENCH,type Site} from '../../src/street/sites'
import type {GeoTile} from '../../src/geo/types'
import type {StreetEvent} from '../../src/street/events'

const walker=(model:number,id=model+31):WalkerPose=>({
  model,id,x:0,y:0,z:0,yaw:0,height:1,width:1,speed:1.4,stride:0,look:0,pitch:0,
  gesture:'none',gestureTime:0,intensity:0,palette:commuterPalette(id,model),
})

async function loaded<P extends {ready:Promise<void>}>(build:()=>P) {
  const fetch=globalThis.fetch
  try {
    globalThis.fetch=async()=>new Response(readFileSync('public/street/people.hwc'))
    const crowd=build()
    await crowd.ready
    return crowd
  } finally {globalThis.fetch=fetch}
}

test('Gait keeps planted feet level and carries distance continuously through a jog',async()=>{
  const mesh=await loaded(()=>new PeopleMesh(new T.Scene(),'high'))
  const cycles=new WalkerGait()
  assert.equal(mesh['models'].length,4)
  for(let model=0;model<4;model++) {
    const h=mesh['models'][model].joints
    for(const speed of [0,.2,1.04,1.28,1.75,2.19,2.21,3.8]) {
      const p=walker(model)
      p.speed=speed
      const length=strideLength(p)
      assert.ok(Math.abs(strideLength({...p,speed:speed+.002})-length)<.003)
      for(let i=0;i<=160;i++) {
        p.stride=(i%160)/160
        cycles.sample(p,h)
        const {right,drop,yaw,roll}=cycles
        const thigh=h[13]-h[16],shin=h[16]-h[19]
        const ankleY=drop+roll*h[12]+thigh+shin-thigh*Math.cos(right.hip)-shin*Math.cos(right.hip+right.knee)
        assert.ok(Math.abs(ankleY-right.rise)<.002,'Foot IK error '+(ankleY-right.rise))
        assert.ok(ankleY>-.002 && ankleY<.41)
        assert.ok(Number.isFinite(right.hip+right.knee+right.pitch))
        if(speed>=1&&speed<1.8&&p.stride>=.17&&p.stride<=.36) {
          assert.ok(Math.abs(right.rise)<.001 && Math.abs(right.pitch)<.001)
          const planted=right.z-yaw*h[12]-length*p.stride
          assert.ok(Math.abs(planted+length*.259)<.0001)
        }
      }
    }
  }
  mesh.dispose()
})

test('Crowd keeps 12 draw batches with the real clothed meshes, gestures and shadow data',async()=>{
  const scene=new T.Scene()
  const mesh=await loaded(()=>new PeopleMesh(scene,'high'))
  const shadows=new ContactShadows(scene)
  const items=scene.children.filter(c=>c.name.startsWith('Passersby')) as T.InstancedMesh[]
  assert.equal(items.length,12)
  assert.deepEqual(items.filter(o=>o.userData.firstFlight).map(o=>o.name),['Passersby 0 LOD 0'])
  for(const o of items) {
    const g=o.geometry
    const pos=g.getAttribute('position'),weight=g.getAttribute('rigBones'),outfit=g.getAttribute('garment')
    const normals=g.getAttribute('normal')
    assert.equal(normals.count,pos.count)
    assert.ok(g.index!.array.every(x=>x<pos.count))
    assert.equal(weight.count,pos.count)
    assert.equal(outfit.count,pos.count)
    // The near tier uses original human hands and heads with shared UVs.
    // Six bodies draw at most 192k triangles at this tier, including the
    // adaptively refined shoulder, elbow and sleeve silhouette.
    const near=o.name.endsWith('LOD 0')
    assert.ok(g.index!.count/3<(near?32_000:5_000),o.name+' triangles '+g.index!.count/3)
    let face=0,hands=0
    const digits=new Set<number>()
    assert.ok(pos.array.every(x=>Number.isFinite(x)&&Math.abs(x)<2))
    assert.ok(pos.count<65536)
    for(let i=0;i<weight.count;i++) {
      assert.ok(weight.getX(i)<16&&weight.getY(i)<16)
      assert.ok(outfit.getX(i)<HAND)
      const norm=Math.hypot(normals.getX(i),normals.getY(i),normals.getZ(i))
      assert.ok(norm>.89&&norm<1.1)
      assert.ok(weight.getZ(i)>=0&&weight.getZ(i)<=1)
      if(near&&outfit.getX(i)===0){
        const flags=-1-outfit.getW(i)
        assert.ok(flags>=0&&flags<96)
        if(flags){
          assert.ok((flags&15)>0&&pos.getY(i)<1.072)
          digits.add((flags>>4)*Math.sign(pos.getX(i)))
        }
        assert.ok(outfit.getY(i)>0&&outfit.getY(i)<1)
        assert.ok(outfit.getZ(i)>0&&outfit.getZ(i)<1)
        if(pos.getY(i)>1.53)face++
        else hands++
      }
    }
    if(near){
      assert.ok(face>=4200&&hands>=3000,'original portrait and hand vertices are present')
      assert.equal(digits.size,10,'each hand has five independent digit chains')
    }
  }
  const gestures:WalkerPose['gesture'][]=['wave','selfie','cheer','point','flinch','nod','chat','phone','shelter','none']
  mesh.begin()
  for(let i=0;i<171;i++){
    const p=walker(i%4,i+91)
    p.gesture=gestures[i%gestures.length]
    p.gestureTime=.36+(i%10)*.19
    p.speed=i%5
    p.stride=(i*.153)%1
    p.intensity=1
    mesh.draw(p,i*.95,.85,shadows)
    assert.equal(mesh.motionIds[i],p.id)
  }
  mesh.end()
  assert.equal(items.reduce((n,o)=>n+o.count,0),171)
  assert.equal(items.filter(o=>o.name.endsWith('LOD 0')).reduce((n,o)=>n+o.count,0),6)
  assert.ok(mesh['rows'].every(Number.isFinite))
  mesh.dispose()
  shadows.dispose()
  assert.equal(scene.children.length,0)
})

test('Stopping, weight transfers and a held photo keep the same planted feet',async()=>{
  const mesh=await loaded(()=>new PeopleMesh(new T.Scene(),'high'))
  for(let model=0;model<4;model++) {
    const p=walker(model),h=mesh['models'][model].joints
    const ankle=(bone:number)=>new T.Vector3().fromArray(h,bone*3).applyMatrix4(mesh['bones'][bone])
    const draw=(time:number)=>{mesh.begin();mesh.draw(p,1,time);mesh.end()}
    p.stride=.273
    draw(0)
    p.speed=0
    draw(1/60)
    const stopping=mesh['rows'].slice(0,16*16)
    draw(1/60)
    assert.deepEqual(mesh['rows'].slice(0,16*16),stopping,'redraw at the same instant cannot advance the pose')
    draw(.5)
    const rest=[ankle(6),ankle(9)]
    p.manual=true
    p.gesture='selfie'
    p.phoneSide=model%2?1:-1
    for(let i=0;i<=120;i++) {
      const t=i/30
      p.intensity=Math.min(1,t,4-t)
      p.gestureTime=t
      draw(.5+t)
      for(let k=0;k<2;k++){
        const planted=ankle(6+3*k)
        assert.ok(planted.distanceTo(rest[k])<.005,'foot slide '+planted.distanceTo(rest[k]))
        assert.ok(Math.abs(planted.y-h[19+9*k])<.005,'ankle height '+(planted.y-h[19+9*k]))
      }
    }
  }
  mesh.dispose()
})

test('Changing direction on the spot transfers weight between the feet before settling',async()=>{
  const mesh=await loaded(()=>new PeopleMesh(new T.Scene(),'high'))
  for(const direction of [-1,1]){
    const p=walker(1)
    p.manual=true;p.speed=0;p.gesture='wave'
    const steps=[0,0]
    for(let i=0;i<86;i++){
      p.yaw=direction*.077*Math.min(i,40)
      mesh.begin();mesh.draw(p,1,i/60);mesh.end()
      const {left,right}=mesh['gait']
      assert.ok(Math.min(left.rise,right.rise)<.001,'one planted heel during a turn')
      if(left.rise>.027)steps[0]++
      if(right.rise>.027)steps[1]++
      if(i>80)assert.ok(Math.max(left.rise,right.rise)<.001)
    }
    assert.ok(steps[0]>=3&&steps[1]>=3)
  }
  mesh.dispose()
})

test('Only the waving hand opens. Fingers close early and the eyes stay open around the shutter.',async()=>{
  const mesh=await loaded(()=>new PeopleMesh(new T.Scene(),'high'))
  const p=walker(1)
  p.manual=true;p.speed=0;p.gesture='wave';p.gestureTime=1.04;p.intensity=1
  const read=()=>{mesh.begin();mesh.draw(p,1,p.gestureTime);mesh.end();return mesh['rows']}
  const digits=(mesh['texture'].image.width-1)*4,grip=(64+HAND)*4
  const palm=read()
  assert.ok(palm[digits]<.22&&palm[digits+1]>.68)
  assert.equal(palm[grip+3],0)
  p.gesture='selfie';p.gestureTime=.23;p.intensity=.038
  assert.ok(read()[grip+3]>.25&&read()[grip+3]<.65)
  assert.equal(read()[(64+8)*4+3],0)
  p.intensity=1
  for(p.id=1;p.id<81;p.id++)for(p.gestureTime=1.42;p.gestureTime<=1.68;p.gestureTime+=.11){
    assert.equal(read()[64*4+3],0)
    assert.equal(read()[grip+3],1)
  }
  mesh.dispose()
})

test('A gaze leads the head and follows the correct hand for each photographed pose',async()=>{
  const mesh=await loaded(()=>new PeopleMesh(new T.Scene(),'high'))
  const read=(p:WalkerPose,time:number)=>{
    mesh.begin();mesh.draw(p,2,time);mesh.end()
    const features=16*4+HAND+1
    return mesh['rows'].slice(features*4,(features+2)*4)
  }
  for(let model=0;model<4;model++){
    const p=walker(model)
    p.manual=true;p.speed=0;p.intensity=1;p.pitch=.15;p.eyePitch=.15;p.eyeYaw=.45
    p.gesture='wave';p.gestureTime=1.6
    const turning=read(p,.65)
    p.look=p.eyeYaw
    const settled=read(p,.7)
    assert.ok(turning[4]<-.002&&Math.abs(settled[4])<.00032)
    p.look=0;p.gesture='selfie';p.phoneSide=1
    const right=read(p,1.6)
    p.phoneSide=-1
    const left=read(p,1.6)
    assert.deepEqual(right.slice(0,4),turning.slice(0,4))
    assert.ok(right[4]>.002&&left[4]<-.002)
    assert.ok(right[6]>settled[6]&&left[6]>settled[6])
    assert.ok(Math.abs(right[5])<.003&&Math.abs(left[5])<.003)
    assert.deepEqual(read({...p},1.6),left)
  }
  mesh.dispose()
})

test('The seated pose plants both feet and rests the free hand on the thigh at different heights',async()=>{
  const mesh=await loaded(()=>new PeopleMesh(new T.Scene(),'high'))
  for(let model=0;model<4;model++)for(const height of [.87,.98,1.054]){
    const p=walker(model,87),joints=mesh['models'][model].joints
    p.speed=0;p.seated=true;p.width=p.height=height
    const point=(k:number)=>new T.Vector3().fromArray(joints,3*k).applyMatrix4(mesh['bones'][k])
    for(let i=0;i<=32;i++){
      p.gesture='phone';p.gestureTime=i/8;p.intensity=Math.min(1,p.gestureTime,4-p.gestureTime)
      p.pitch=-.43*p.intensity
      mesh.begin();mesh.draw(p,2,p.gestureTime);mesh.end()
      const hip=point(7),knee=point(8)
      const palm=new T.Vector3().fromArray(joints,3*15).add(new T.Vector3(.012,-.106,0)).applyMatrix4(mesh['bones'][15])
      const heightAboveThigh=palm.y-hip.y-(knee.y-hip.y)*Math.min(1,palm.z/knee.z)
      assert.ok(heightAboveThigh>.088&&heightAboveThigh<.15,'free hand '+heightAboveThigh)
      assert.ok(Math.abs(hip.y*height-.489-.1*height)<.004,'seat height')
      for(const ankle of [6,9]){
        assert.ok(Math.abs(point(ankle).y-joints[ankle*3+1])<.001)
        assert.ok(point(ankle).z<-.29)
      }
      assert.equal(mesh['rows'][(64+BAG)*4+3],0)
    }
  }
  mesh.dispose()
})

test('A streamed bench accepts a sitter who can greet and take a photo without drifting off it',async()=>{
  const scene=new T.Scene(),graph=new StreetGraph()
  const crowd=await loaded(()=>new Pedestrians(scene,graph,'high',()=>{}))
  const shadows=new ContactShadows(scene)
  const cell=makeCell({tx:-8,tz:6,size:512,lod:'detail',buildings:[],areas:[],trees:[],
    roads:[{id:20,kind:'residential',lanes:2,width:8,tunnel:false,bridge:false,oneWay:false,points:[-4094,3422,-3680,3422]}]},1)
  graph.add(cell)
  graph.slots=()=>{}
  const sites:Site[]=[]
  const bench:Site={kind:BENCH,x:-4081.88215,y:2.458744,z:3455.16484,yaw:1.42143471,style:.838639618,distance:0,phase:0}
  const dx=-Math.cos(bench.yaw),dz=Math.sin(bench.yaw)
  const hero=new T.Vector3(bench.x+2*dx,bench.y,bench.z+2*dz)
  const cam=new T.PerspectiveCamera(61,16/9,.112,180)
  cam.position.set(hero.x+dx,hero.y+1.54,hero.z+dz)
  cam.lookAt(bench.x,bench.y+1.16,bench.z);cam.updateMatrixWorld()
  const tick=(count:number)=>{for(let i=0;i<count;i++){shadows.begin();crowd.update(1/30,hero,cam,shadows);shadows.end()}}
  crowd.add(cell,sites)
  tick(3)
  assert.equal(crowd['people'].length,0)
  sites.push(bench)
  tick(15)
  const p=crowd['people'][0]
  assert.ok(p?.seated)
  const {x,y,z,yaw}=p
  assert.ok(Math.abs(dx+Math.sin(yaw))<.0001&&Math.abs(dz+Math.cos(yaw))<.0001)
  assert.equal(crowd.greet()?.id,p.id)
  tick(40)
  assert.ok(p.pitch>.056)
  const pose=crowd.greet(true)?.pose
  assert.ok(pose&&!pose.paired&&pose.phoneY<y+1.55)
  tick(116)
  assert.deepEqual([p.x,p.y,p.z,p.yaw],[x,y,z,yaw])
  sites.length=0
  tick(2)
  assert.equal(crowd['people'].length,0,'removing the bench must also remove its occupant')
  shadows.dispose()
  crowd.dispose()
})

test('A nearby photographer stays on the mark after the shutter until taking the first step back',async()=>{
  const scene=new T.Scene(),graph=new StreetGraph()
  const crowd=await loaded(()=>new Pedestrians(scene,graph,'high',()=>{}))
  const shadows=new ContactShadows(scene)
  const cell=makeCell({tx:0,tz:0,size:512,lod:'detail',buildings:[],areas:[],trees:[],
    roads:[{id:20,kind:'residential',lanes:2,width:8,tunnel:false,bridge:false,oneWay:false,points:[20,248,480,248]}]},1)
  graph.add(cell)
  graph.slots=()=>{}
  const p=crowd['spawn'](cell.routes[0],218,316)!
  const hero=new T.Vector3(p.x+p.direction*.53,p.y,p.z+1.11)
  const cam=new T.PerspectiveCamera(61,16/9,.112,180)
  cam.position.set(hero.x+.18,p.y+1.52,p.z+2.42)
  cam.lookAt(hero.x,p.y+1.09,p.z);cam.updateMatrixWorld()
  const tick=()=>{shadows.begin();crowd.update(1/24,hero,cam,shadows);shadows.end()}
  for(let i=0;i<64;i++){
    if(i===12)assert.equal(crowd.greet()?.id,p.id)
    tick()
  }
  const pose=crowd.greet(true)?.pose
  assert.ok(pose?.paired)
  for(let i=0;i<94;i++){
    tick()
    if(i>=36&&i<=72){
      assert.ok(Math.hypot(pose.x-p.x,pose.z-p.z)<.001)
      assert.equal(p.speed,0)
    }
  }
  assert.ok(p.speed>.6)
  assert.ok(Math.hypot(pose.x-p.x,pose.z-p.z)>.3)
  shadows.dispose()
  crowd.dispose()
})

test('Street contacts greet, take one photo, break away in danger and respect building walls',async()=>{
  const scene=new T.Scene(),graph=new StreetGraph()
  const contacts:StreetEvent[]=[]
  const crowd=await loaded(()=>new Pedestrians(scene,graph,'high',event=>contacts.push(event)))
  const shadows=new ContactShadows(scene)
  const tile:GeoTile={tx:0,tz:0,size:512,lod:'detail',buildings:[],areas:[],trees:[],
    roads:[{id:20,kind:'residential',lanes:2,width:8,tunnel:false,bridge:false,oneWay:false,points:[20,248,480,248]}]}
  const cell=makeCell(tile,1)
  graph.add(cell)
  const player=new T.Vector3(240,.15,248),cam=new T.PerspectiveCamera(60,1,.01,180)
  const tick=(n:number)=>{
    for(let i=0;i<n;i++) {
      shadows.begin()
      crowd.update(1/60,player,cam,shadows)
      shadows.end()
    }
  }
  tick(1)
  const list=crowd['people']
  assert.ok(list.length>4)
  assert.ok(list.every(p=>Math.hypot(p.x-player.x,p.z-player.z)>4.7),'spawn overlaps hero')
  const person=list.find(p=>p.cruise>0)!
  player.set(person.x-Math.sin(person.yaw)*1.8,person.y,person.z-Math.cos(person.yaw)*1.8)
  cam.position.copy(player);cam.position.y+=1.5;cam.lookAt(person.x,person.y+1,person.z);cam.updateMatrixWorld()
  tick(2)
  const home=crowd.nearby
  const first=crowd.greet()
  assert.ok(first&&home&&first.id===home.id)
  tick(48)
  const actor=list.find(p=>p.id===first.id)!
  assert.equal(actor.gesture,first.gesture)
  assert.ok(actor.intensity>.98)
  const selfie=crowd.greet(true)
  assert.equal(selfie?.gesture,'selfie')
  assert.equal(selfie?.id,first.id)
  tick(108)
  assert.equal(contacts.filter(x=>x.kind==='shutter').length,1)
  crowd.react(player.x,player.y,player.z,1.46)
  tick(26)
  assert.ok(actor.stress>1)
  assert.equal(actor.gesture,'flinch')
  tick(90)
  assert.ok(Math.hypot(actor.x-first.x,actor.z-first.z)>1)
  tick(320)
  player.set(actor.x-.9,actor.y,actor.z-.9)
  cam.position.copy(player);cam.position.y+=1.54;cam.lookAt(actor.x,actor.y+1.4,actor.z);cam.updateMatrixWorld()
  tick(1)
  assert.equal(crowd.nearby?.id,actor.id)
  // The incoming game tests exact polygon sweeps. Insert a real thin wall
  // in the view, and invalidate the cached neighborhood as a tile load does.
  const x=actor.x,z=actor.z-.48
  tile.buildings.push({id:30,base:0,height:6,kind:'office',points:[x-10,z,x+10,z,x+10,z+.02,x-10,z+.02]})
  crowd.add(cell,[])
  tick(1)
  assert.equal(crowd.greet(),null)
  graph.remove(cell)
  tick(1)
  assert.equal(list.length,0)
  crowd.dispose();shadows.dispose()
})

test('Accessory selection is stable across streaming and keeps hair and collars clear',()=>{
  const rows=new Float32Array(4*(HAND+1))
  const worn=(slot:number)=>rows[slot*4+3]===1
  for(let model=0;model<4;model++){
    const choices=new Set<number>(),necks=new Set<number>()
    for(let id=0;id<96;id++) {
      attire(rows,0,id,model,false)
      const flags=()=>[BAG,HAT,SPECS,SCARF].reduce((v,k)=>2*v+Number(worn(k)),0)
      const first=flags()
      choices.add(first)
      necks.add(Number(worn(COLLAR))+2*Number(worn(SCARF)))
      assert.ok(!worn(SCARF)||!worn(COLLAR))
      assert.equal(worn(TRIM),worn(BAG))
      if(model%2)assert.equal(worn(HAT),false)
      attire(rows,0,id,model,true)
      assert.ok(!worn(BAG)&&!worn(SCARF))
      attire(rows,0,id,model,false)
      assert.equal(first,flags())
    }
    assert.ok(choices.size>=7)
    assert.equal(necks.size,3)
  }
})

test('Paired walkers share pace and have separate reactions when interrupted',async()=>{
  const scene=new T.Scene(),graph=new StreetGraph()
  const crowd=await loaded(()=>new Pedestrians(scene,graph,'high',()=>{}))
  const shadows=new ContactShadows(scene)
  const tile:GeoTile={tx:0,tz:0,size:512,lod:'detail',buildings:[],areas:[],trees:[],
    roads:Array.from({length:6},(_,i)=>({id:i+1,kind:'primary',lanes:2,width:8,tunnel:false,bridge:false,oneWay:false,
      points:[24,182+26*i,492,182+26*i]}))}
  const cell=makeCell(tile,1)
  graph.add(cell)
  const player=new T.Vector3(256,.14,247),cam=new T.PerspectiveCamera(60,1,.01,180)
  const tick=(n:number)=>{
    for(let i=0;i<n;i++) {
      shadows.begin()
      crowd.update(1/60,player,cam,shadows)
      shadows.end()
    }
  }
  tick(1)
  const pair=crowd['people'].find(p=>p.friend&&p.dist>250)
  assert.ok(pair?.friend)
  const other=pair.friend
  assert.equal(pair.direction,other.direction)
  assert.equal(pair.cruise,other.cruise)
  assert.equal(pair.hold,0)
  const x=pair.x,z=pair.z
  tick(44)
  assert.ok(Math.hypot(pair.x-x,pair.z-z)>.55)
  assert.ok(Math.hypot(pair.x-other.x,pair.z-other.z)>.83)
  player.set(pair.x,pair.y,pair.z-.54)
  cam.position.set(pair.x,player.y+1.62,pair.z-2.2)
  cam.lookAt(pair.x,pair.y+1.36,pair.z)
  cam.updateMatrixWorld()
  tick(1)
  const hello=crowd.greet()
  assert.ok(hello?.id===pair.id||hello?.id===other.id)
  assert.equal(pair.friend,undefined)
  assert.equal(other.friend,undefined)
  crowd.dispose();shadows.dispose()
})

test('Arrival clearance and prop avoidance leave a real rescue driver free to exit onto the curb',async()=>{
  const scene=new T.Scene(),graph=new StreetGraph()
  const events:StreetEvent[]=[]
  const crowd=await loaded(()=>new Pedestrians(scene,graph,'high',ev=>events.push(ev)))
  const shadows=new ContactShadows(scene)
  graph.slots=()=>{}
  const tile:GeoTile={tx:1,tz:0,size:512,lod:'detail',buildings:[],areas:[],trees:[],
    roads:[{id:53,kind:'primary',lanes:2,width:6,tunnel:false,bridge:false,oneWay:false,points:[532,10,532,180]}]}
  const cell=makeCell(tile,1)
  graph.add(cell)
  const route=cell.routes[0],id=237
  const side=walkOffset(route)*(random(id+2)<.5?1:-1)
  const x=532-side
  const player=new T.Vector3(x,.123,41.7),cam=new T.PerspectiveCamera(55,1,.01,180)
  cam.position.set(x,1.67,43)
  cam.lookAt(x,1.52,40)
  cam.updateMatrixWorld()
  const tick=(n=1)=>{
    for(let i=0;i<n;i++){
      shadows.begin()
      crowd.update(1/60,player,cam,shadows)
      shadows.end()
    }
  }
  // Begin with an existing world and travel one 512 m tile.
  const origin=makeCell({...tile,tx:0,roads:[{...tile.roads[0],points:[20,10,20,180]}]},1)
  graph.add(origin)
  player.x=x-512
  const prior=crowd['spawn'](origin.routes[0],120,371)
  assert.ok(prior)
  tick()
  assert.equal(crowd['populated'],true)
  player.x=x
  tick()
  assert.equal(crowd['populated'],false)
  assert.equal(crowd['people'].length,0)
  assert.equal(crowd['spawn'](route,30,id),undefined)
  cell.barriers.addObject(x,51,.55)
  assert.equal(crowd['spawn'](route,41,id),undefined)
  const clear=crowd['spawn'](route,49,id)
  assert.ok(clear)
  const exit={route,s:30,id:119,side,doorX:x+1.26*Math.sign(side),doorZ:40,x,z:40,y:.04}
  crowd.evacuate(exit)
  crowd.evacuate(exit)
  const driver=crowd['people'].find(p=>p.id===exit.id)!
  assert.equal(crowd['people'].filter(p=>p.id===exit.id).length,1)
  assert.equal(driver.x,exit.doorX)
  assert.equal(driver.escape,exit)
  tick(9)
  assert.ok(Math.abs(driver.x-x)>.1&&Math.abs(driver.x-x)<1.26)
  const whileExiting=crowd.nearby
  assert.equal(whileExiting,null)
  tick(50)
  assert.equal(driver.escape,undefined)
  assert.ok(Math.abs(driver.x-x)<.025)
  assert.equal(driver.gesture,'wave')
  assert.equal(crowd.nearby?.id,driver.id)
  assert.match(crowd.greet()!.line,/got me out/)
  assert.match(crowd.greet()!.line,/ride|hands/)
  assert.ok(events.some(e=>e.kind==='gasp'))
  crowd.dispose();shadows.dispose()
})
