import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Raycaster,Vector3} from 'three'
import {ChaseCamera} from '../../src/engine/camera'
import {controlsAtPhysicsRate} from '../../src/engine/steps'
import {directionFor,landing} from '../../src/game/patrol'
import {PICKS} from '../../src/game/places'
import {CHAPTERS} from '../../src/game/story'
import {loadTile} from '../../src/geo'
import {wall} from '../../src/hero/movement'
import {resetScratch} from '../../src/hero/pose'
import {Motion,raycast} from '../../src/motion'
import {makeCell} from '../../src/street/network'
import {elevateTile,loadTerrain} from '../../src/terrain'
import {empire,surveyedTowers} from '../../src/world/landmarks/manhattan'
import {EMPIRE} from '../../src/world/landmarks/manhattan/profiles'
import {edges,type P} from '../../src/world/landmarks/manhattan/works'
import {applySurveys,loadRoofs} from '../../src/world/roofs'
import {SpatialIndex} from '../../src/world/spatial'
import {motion} from '../hero/fixture'
import {makeProbe} from '../hero/skin'

test('Empire State stonework meets the climb surface on every tier and the Fifth Avenue portal',async()=>{
  const model=empire(),site=model.site,world=new SpatialIndex()
  world.register(site,site.forms)
  const point=([x,y,z]:P)=>new Vector3(x,y,z).applyMatrix4(site.root.matrixWorld)
  try{
    await model.prepare?.(4)
    site.root.updateMatrixWorld(true)
    const cast=new Raycaster()
    const check=(start:P,end:P,d:number,skin=false)=>{
      const a=point(start),b=point(end),hit=raycast(world,a,b)
      assert(hit)
      assert(Math.abs(2-hit.distance-d)<.001,`${start}: depth ${2-hit.distance} vs ${d}`)
      if(!skin)return
      cast.set(a,b.sub(a).normalize())
      const [front]=cast.intersectObjects(site.root.children)
      assert(front)
      assert(Math.abs(front.distance-hit.distance)<.001,`${start}: skin depth ${2-front.distance}`)
    }
    for(const t of EMPIRE.parts.slice(0,8)){
      const y=(t.hi+t.lo)*.5
      for(const {f,w} of edges(t.p)){
        // The portal has its own projecting door bank, lintel and jambs.
        const portal=f.x===64.16
        const at=(u:number,skin=false)=>check(f.pt(u,y,2),f.pt(u,y,-.1),.06,skin)
        for(const u of [-.36*w,0,.36*w])if(!portal||Math.abs(u)>8)at(u)
        const n=Math.round(w/t.bay)
        if(n>4)at((2-n*.5+.122)*w/n,true) // First full fluted pier.
      }
    }
    for(const [z,y,d] of [[0,2,.607],[0,4.12,.9535],[6.84,13,.8835],[0,18.2,.865]]){
      check([66.16,y,z],[64,y,z],d,y===4.12||z===6.84)
    }
    // From below, the first contact is the bottom of the lowest course.
    check([0,23.2,29.23],[0,25.2,29.23],.61,true)
    // Follow the bevel at the four street corners and again on the
    // observation deck. A rectangular collider misses these returns.
    for(const [tier,y,d] of [[0,25.65,.257],[7,323.15,.257],[7,324.5,.318]]){
      for(const {f,w,a} of edges(EMPIRE.parts[tier].p)){
        const u=-w*.5+a*d+.025
        check(f.pt(u,y,2),f.pt(u,y,-.1),d)
      }
    }
  }finally{world.unregister(site);site.dispose();model.dispose?.()}
})

test('The packaged suit keeps the loaded glove and opposite sole on an oblique facade',()=>{
  const {rig,groups,palette,transform,update}=makeProbe()
  const up=new Vector3(0,1,0),angle=EMPIRE.angle,heading=-.31
  const wallNormal=new Vector3(0,0,1).applyAxisAngle(up,-angle)
  const normal=wallNormal.clone().applyAxisAngle(up,heading)
  const gap=(group:number)=>groups[group].reduce((d,i)=>Math.min(d,.4+normal.dot(transform(i))),3)
  try{
    for(const speed of [-18,0,18])for(const push of [0,.25,.5,1])for(let k=0;k<12;k++){
      const vel=new Vector3(speed,19-Math.abs(speed)*.55,0).applyAxisAngle(up,-angle)
      resetScratch()
      wall(rig,motion({mode:'wallrun',vel,wallNormal,grounded:false}),
        {stride:k/12,time:1,heading,wallHeading:angle,bank:0,previousSide:1,push})
      update()
      const feet=[gap(0),gap(1)],hands=[gap(4),gap(5)]
      assert(Math.min(...feet,...hands)>-.002)
      for(const side of [-1,1] as const){
        const arm=rig.arms.get(side)!,hand=rig.hands.get(side)!
        const forearm=arm.end.position.clone().sub(arm.lower.position)
        const fingers=hand.forward.clone().applyQuaternion(arm.end.rotation)
        assert(fingers.angleTo(forearm)<Math.PI*.5)
        assert(arm.lower.position.distanceTo(rig.legs.get(side)!.lower.position)>.16)
      }
      if(push)continue
      const stance=k<6?0:1
      assert(feet[stance]<.002&&hands[1-stance]<.002)
    }
  }finally{palette.depth.dispose()}
})

test('Street-level W and G+W routes hold through the Empire State cornice and climb the next setback',async t=>{
  const world=new SpatialIndex(),cells=[]
  t.mock.method(globalThis,'fetch',async(url:string)=>new Response(new Uint8Array(await readFile('public'+url))))
  for(const x of [-512,0])for(const z of [-512,0])await loadTerrain(x,z)
  for(const x of [-1,0])for(const z of [-1,0]){
    const roofs=await loadRoofs(Math.floor(x/4),Math.floor(z/4))
    const tile=surveyedTowers(applySurveys(elevateTile(await loadTile(x,z)),roofs))
    cells.push(makeCell(tile))
    world.add(tile)
  }
  const model=empire(),site=model.site
  world.register(site,site.forms)
  try{
    const pin={...PICKS.find(p=>p.name==='Empire State Building')!,street:true}
    const {base,forward}=landing(world,pin,directionFor(pin,CHAPTERS[1]),undefined,cells)
    for(const grip of [false,true]){
      const m=new Motion(world),camera=new ChaseCamera(world)
      m.level=2
      m.teleport(base,forward)
      camera.resize(880,495)
      camera.reset(m)
      const input={move:new Vector3(),forward:forward.clone(),vertical:0,horizontal:0,glide:false,
        yaw:0,pitch:0,zoom:0,strike:false,snare:false,surge:false}
      let caught=false,over=false
      for(let k=0;k<60*(grip?11:8);k++){
        const side=k/60<(grip?.8:.65)
        input.horizontal=side?1:0
        input.vertical=side?0:1
        input.glide=grip&&!side
        controlsAtPhysicsRate(1/60,input,dt=>{camera.steer(dt,m,input);m.update(dt,input)})
        camera.update(1/60,m)
        if(m.mode==='wallrun')caught=true
        if(m.mode==='vault')over=true
        if(caught&&!over)assert.equal(m.mode,'wallrun')
        assert.notEqual(m.mode,'glide')
      }
      assert(caught&&over)
      assert.equal(m.mode,'wallrun')
      assert(m.pos.y-site.y>(grip?26:105))
    }
  }finally{world.unregister(site);site.dispose();model.dispose?.()}
})
