import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {lightGloves,gauntletField} from '../../src/combat/illumination'
import {Fighter} from '../../src/combat/actors'
import {BUILDERS,Rig,RigLibrary} from '../../src/combat/rigs'

test('spell light follows two moving gauntlets and releases the environment on exit',t=>{
 const x=new Vector3(-5587,5,5484)
 const actor=new Fighter({id:'vis',kind:'doom',position:x},x)
 const lib=new RigLibrary(),rig=new Rig(lib,actor)
 BUILDERS.doom(rig)
 t.after(()=>{lightGloves();rig.dispose();lib.dispose()})
 const testAt=(elapsed:number,charge:number)=>{
   actor.elapsed=elapsed;actor.charge=charge
   rig.update(1/60)
   lightGloves(rig)
   const gloves=gauntletField.uGauntlet.value
   const sockets=rig.emitters.filter(e=>e.role==='palm')
   assert.equal(sockets.length,2)
   for(let n=0;n<2;n++){
     assert.deepEqual(gloves[n].toArray().slice(0,3),sockets[n].at.toArray())
     assert.ok(Number.isFinite(gloves[n].w))
   }
   return gloves[0].w
 }
 const initial=testAt(.02,0)
 assert.ok(initial>0)
 assert.ok(testAt(.4,.99)>initial*1.8)
 actor.enter('finisher');actor.age=2.1
 assert.equal(testAt(2.34,1),0)
 lightGloves()
 assert.equal(gauntletField.uGauntlet.value[1].w,0)
})
