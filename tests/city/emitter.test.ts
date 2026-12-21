import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import type {DisplaySurface} from '../../src/city/geometry'
import {BoardLights,plazaField} from '../../src/city/emitter'
import {skyCycle} from '../../src/environment'

function sign(x=0,z=-1000,style=64):DisplaySurface {
 return {id:45,points:[x-3,z-.3,x+3,z-.3,x+3,z,x-3,z],base:1.32,height:6.68,
   kind:'commercial',style,displaySeed:0}
}
const eye=new Vector3(0,3,-990)

test('sign radiance and texture indices use the billboard carousel even while standing still', t=>{
 const boards=new BoardLights(),before=skyCycle.clock.value
 t.after(()=>{boards.dispose();skyCycle.clock.value=before})
 boards.add(5,[sign(0,-1000,79)])
 const carousel=(phase:number)=>{skyCycle.clock.value=phase/.059;boards.update(eye)}
 carousel(0)
 const color=plazaField.uBoardLumen.value[0],blend=plazaField.uBoardBlend.value[0]
 const frame=plazaField.uBoardFrame.value[0],center=plazaField.uBoardCenter.value[0]
 assert.equal(plazaField.uBoardCount.value,1)
 assert.deepEqual(frame.toArray(),[1,0,6-.174,6.68-1.32-.154])
 assert.equal(center.w,frame.z*frame.w)
 assert.equal(center.y,4)
 assert.equal(color.w,15)
 assert.equal(blend.x,10)
 const start=color.x
 carousel(.961)
 assert.ok(Math.abs(blend.y-.5)<.001)
 const between=color.x
 carousel(1.01)
 assert.equal(color.w,10)
 assert.equal(blend.x,13)
 assert.ok(Math.abs(between-(color.x+start)*.5)<1e-5)
 carousel(-.01)
 assert.ok(color.toArray().every(Number.isFinite))
})

test('measure sign visibility on the emitting face and release vacant city cells',t=>{
 const boards=new BoardLights()
 t.after(()=>boards.dispose())
 const signs=Array.from({length:19},(_,i)=>sign(4*i))
 boards.add(2,signs.reverse())
 boards.add(5,[sign(0,-976),sign(0,-1290)])
 boards.update(eye)
 assert.equal(plazaField.uBoardCount.value,12)
 assert.deepEqual(plazaField.uBoardCenter.value.map(c=>c.x),Array.from({length:12},(_,i)=>i*4))
 boards.add(2,[])
 boards.update(eye)
 assert.equal(plazaField.uBoardCount.value,0)
 boards.update(new Vector3(0,3,-969))
 assert.equal(plazaField.uBoardCount.value,1)
 boards.remove(5)
 boards.update(eye)
 assert.equal(plazaField.uBoardCount.value,0)
})

test('invalid or degenerate board surfaces never reach a shader uniform',t=>{
 const boards=new BoardLights()
 t.after(()=>boards.dispose())
 boards.add(1,[
   {...sign(),points:[]}, {...sign(),base:8,points:Array(8).fill(0)},
   {...sign(),displaySeed:Infinity}, {...sign(),height:NaN},
   sign(0,-1000,80),sign(0,-1000,64.5),sign(0,-1000,102),sign(6)
 ])
 boards.update(eye)
 assert.equal(plazaField.uBoardCount.value,1)
 assert.equal(plazaField.uBoardCenter.value[0].x,6)
 for(const slot of [plazaField.uBoardCenter,plazaField.uBoardFrame,plazaField.uBoardLumen,plazaField.uBoardBlend])
   assert.ok(slot.value[0].toArray().every(Number.isFinite))
})
