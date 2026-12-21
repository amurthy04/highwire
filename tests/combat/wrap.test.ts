import test from 'node:test'
import assert from 'node:assert/strict'
import {Group,Mesh,Matrix4,Vector3} from 'three'
import {ArmorWrap} from '../../src/combat/wrap'
import {Fighter} from '../../src/combat/actors'
import {BUILDERS,Rig,RigLibrary} from '../../src/combat/rigs'

test('snare follows both animated arms and contacts the armor without tunneling through it',t=>{
 const p=new Vector3(315522,210,-205428)
 const e=new Fighter({id:'wrap',kind:'doom',position:p},p)
 const lib=new RigLibrary(),rig=new Rig(lib,e)
 t.after(()=>{rig.dispose();lib.dispose()})
 BUILDERS.doom(rig)
 const wrap=new ArmorWrap()
 assert.equal(wrap.fit(new Group()),false)
 const pose=(time:number)=>{
   e.elapsed=time;e.yaw=3.2*time;e.web=.75;e.stun=.8-time*.5;e.recoil=.75-time*.5
   e.enter('stunned')
   rig.update(1/60)
   assert.ok(wrap.fit(rig.root))
   const inv=rig.root.matrixWorld.clone().invert(),m=new Matrix4(),v=new Vector3()
   let closest=Infinity,points=0,furthest=0
   rig.root.traverse(o=>{
    if(!(o instanceof Mesh)||!/(Pauldron|Gauntlet|Brigandine|Belt|Disc|Palm|Fingers|Tabard|Thigh)$/.test(o.name))return
    m.multiplyMatrices(inv,o.matrixWorld)
    const positions=o.geometry.getAttribute('position')
    for(let i=0;i<positions.count;i++){
      v.fromBufferAttribute(positions,i).applyMatrix4(m)
      if(Math.abs(v.y)>.296)continue
      const r=Math.hypot(v.x,v.z)
      if(r<.005)continue
      const shell=wrap.radius(v.x/r,v.z/r,v.y)
      assert.ok(Number.isFinite(shell)&&shell<1.1)
      closest=Math.min(closest,shell-r)
      furthest=Math.max(furthest,shell)
      points++
    }
   })
   assert.ok(closest>=.0058&&closest<.013,'nearest gap in metres '+closest)
   assert.ok(furthest>.43&&points>4200)
   return wrap.radius(-1,0,0)
 }
 const first=pose(.14),second=pose(.87)
 assert.ok(Math.abs(first-second)>.001)
 for(let i=0;i<101;i++){
   const a=i*.127,h=(i/100-.5)*.6
   const loc=wrap.position(a,h,new Vector3())
   const r=Math.hypot(loc.x,loc.z)
   assert.ok(.1<r&&r<1)
   assert.equal(loc.y,h)
 }
})
