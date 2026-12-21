import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {Motion} from '../../src/motion'
import {carryVault,VAULT_TIME,vaultExit} from '../../src/motion/vault'
import {block,city,north} from './fixtures'

test('The last stride loads and releases smoothly, with no midair turn or loss of sideways speed',()=>{
  const n=new Vector3(.6,0,.8),along=new Vector3(.8,0,-.6)
  for(const rise of [6.2,12,19,27,34,52,77]){
    let reference:Vector3|undefined
    for(const hz of [120,144,180,240]){
      const pos=new Vector3(),v=along.clone().multiplyScalar(13)
      v.y=rise
      const pitch=vaultExit(city(),pos,v,n)
      const previous=new Vector3()
      for(let t=0;t<VAULT_TIME-1e-9;t+=1/hz){
        const dt=Math.min(1/hz,VAULT_TIME-t),before=v.clone()
        carryVault(dt,VAULT_TIME-t,n,v,pitch)
        pos.addScaledVector(v,dt)
        const a=v.clone().sub(before).divideScalar(dt)
        assert.ok(a.length()<230)
        a.y+=9.81
        assert.ok(a.distanceTo(previous)<10500/hz)
        previous.copy(a)
        assert.ok(Math.abs(v.dot(along)-13)<1e-9)
        if(!t)assert.ok(a.length()<15)
        if(t>=(rise<=19?.14:.22))assert.ok(a.length()<1e-8)
      }
      if(reference)assert.ok(v.distanceTo(reference)<.025)
      reference=v
      if(rise===6.2)assert.ok(-pos.dot(n)>1&&pos.y>1)
      if(rise===52){
        const apex=pos.y+v.y*v.y/19.62
        assert.ok(-v.dot(n)>35&&-v.dot(n)<37)
        assert.ok(apex>71&&apex<74)
      }
    }
  }
})

test('Fast wall runs leave the lip without an instant kick and coast over the next tier',()=>{
  const routes=[[52,0,0,35],[52,2.6,9.8,12],[82,.7,10,3]]
  for(const fps of [24,30,47,60,90,120,144,240])for(const [rise,gap,step,carry] of routes){
    const buildings=[block(1,-14,-100,28,100,20)]
    if(gap)buildings.push(block(2,-14,-100,28,100-gap,20+step))
    const m=new Motion(city(buildings))
    m.teleport(new Vector3(0,20-rise*.04,.46),north)
    m.setVelocity(new Vector3(0,rise,-12))
    let launched=false
    for(let i=0;i<fps;i++){
      const p=m.pos.clone(),v=m.vel.clone()
      m.update(1/fps,{forward:north,move:north})
      if(m.mode!=='vault'){
        if(launched)break
        continue
      }
      if(!launched&&fps>=120)assert.ok(Math.abs(m.vel.z)<.12)
      launched=true
      assert.ok(m.vel.distanceTo(v)*fps<230)
      assert.ok(m.pos.distanceTo(p)*fps<=v.length()+1e-6)
      if(gap&&m.pos.z< -gap+.72)assert.ok(m.pos.y>20+step)
    }
    assert.ok(launched&&m.mode==='fall')
    assert.ok(m.vel.z< -carry)
    if(gap)assert.ok(m.pos.z< -gap+.4)
    else assert.ok(m.pos.z< -8&&m.vel.y>32)
  }
})
