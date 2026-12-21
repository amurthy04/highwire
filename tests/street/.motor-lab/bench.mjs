import {readFileSync} from 'node:fs'
import * as T from 'three'
import {Vehicles,VEHICLES} from '../../../src/street/vehicleMesh.ts'
import {random} from '../../../src/street/math.ts'
const scene=new T.Scene(),CAR_COUNT=260
const cars=Array.from({length:CAR_COUNT},(_,i)=>({kind:i<4?i%3:Math.floor(random(i)*5),x:i*1.23,y:.32,z:0,pitch:0,yaw:0,roll:0,paint:0x8095a1,flash:0,brake:0,id:4294967295-i,parked:i%3===2,wheel:0}))
globalThis.document={}
globalThis.fetch=async url=>new Response(readFileSync('public'+url))
const traffic=new Vehicles(scene,'high',new T.Texture(),new T.Texture())
await traffic.ready
let elapsed=[],draws=0,tri=0,fit=0
for(let frame=0;frame<480;frame++){
 const start=performance.now()
 traffic.begin()
 for(const [i,car] of cars.entries()) {
  if(!car.parked){car.wheel+=.156/VEHICLES[car.kind].wheel;car.yaw+=.0029}
  traffic.draw(car,car.x+4)
 }
 traffic.end()
 if(frame>=80)elapsed.push(performance.now()-start)
}
for(const m of scene.children){
 if(!m.visible)continue
 const fitted=Array.isArray(m.material)
 draws+=fitted?m.geometry.groups.length:1
 tri+=m.count*m.geometry.index.count/3
 if(fitted)fit+=m.count*m.geometry.index.count/3
}
const q=x=>elapsed[Math.floor(elapsed.length*x)].toFixed(3)
elapsed.sort((a,b)=>a-b)
console.log({cars:CAR_COUNT,draws,tri,fit,p50ms:q(.5),p90ms:q(.9),p99ms:q(.99),cpuOnly:true})
traffic.dispose()
