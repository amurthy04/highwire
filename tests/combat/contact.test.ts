import {test} from 'node:test'
import assert from 'node:assert/strict'
import {BufferAttribute,BufferGeometry,Group,MeshStandardMaterial,Quaternion,Raycaster,SkinnedMesh,Vector3} from 'three'
import {Arena} from '../../src/combat/arena'
import {BUILDERS,Rig,RigLibrary} from '../../src/combat/rigs'
import {CHAIN,STRIKES} from '../../src/combat/strikes'
import {Player} from '../../src/hero'
import {action} from '../../src/hero/action'
import {resetScratch,SIDES} from '../../src/hero/pose'
import {Motion} from '../../src/motion'
import {attribute,model,motion,primitive,suit} from '../hero/fixture'
import {makeProbe} from '../hero/skin'

const world={floor:()=>0,water:()=>false,query:()=>[]}
const north=new Vector3(0,0,-1)
const frame={move:new Vector3(),forward:north}
const held={aim:north,strike:true,snare:false,surge:false,level:1,energy:100,alive:true}

// Mirror the interpolated player bones through the CPU copy of the
// actual four-weight skin shader. The production rig normalises its own
// bind pose, so undo the fixture's first pass before constructing it.
function fighter(){
  const {skeleton,root}=suit()
  skeleton.bones.forEach((b,i)=>b.position.fromArray(model.nodes[model.skins[0].joints[i]].translation))
  const g=new BufferGeometry()
  g.setAttribute('position',new BufferAttribute(attribute(primitive.attributes.POSITION),3))
  const mesh=new SkinnedMesh(g,new MeshStandardMaterial())
  mesh.name='SpiderSuit'
  mesh.bind(skeleton)
  const player=new Player(new Group().add(root,mesh))
  const suitFrame=player.root.children[0]
  const {rig,transform,groups,update,palette}=makeProbe()
  return {
    player,
    sample(){
      rig.base.copy(suitFrame.position)
      rig.orientation.copy(suitFrame.quaternion)
      for(const b of skeleton.bones)rig.at(b.name).local.copy(b.quaternion)
      update()
    },
    gap(zone:number,point:Vector3){
      const local=point.clone().sub(player.root.position).applyQuaternion(player.root.quaternion.clone().invert())
      return Math.sqrt(groups[zone].reduce((d,i)=>Math.min(d,local.distanceToSquared(transform(i))),Infinity))
    },
    penetration(zone:number,point:Vector3,direction:Vector3){
      const inverse=player.root.quaternion.clone().invert()
      const axis=direction.clone().applyQuaternion(inverse)
      const plane=point.clone().sub(player.root.position).dot(direction)
      return groups[zone].reduce((d,i)=>Math.max(d,transform(i).dot(axis)-plane),0)
    },
    dispose(){player.dispose();palette.depth.dispose()}
  }
}

test('A staggered aerial combo meets the moving sensor and armor on the rendered hit frame',()=>{
  const library=new RigLibrary()
  try{
    for(const [fps,kind] of [[30,'sentry'],[60,'sentry'],[120,'sentry'],[30,'doom']] as const){
      const m=new Motion(world),hero=fighter()
      const start=new Vector3(245,61,-318)
      m.teleport(start,north)
      const arena=new Arena(m,world)
      // A higher-rank sentry survives long enough for the fifth strike.
      const e=arena.spawn({id:'1/0',kind,level:24,position:start.clone().add(new Vector3(8.3,-2.1,4))})
      // Isolate the larger shoulder recoil while the shield is down.
      if(kind==='doom'){e.shield=0;e.shieldCooldown=7}
      const enemy=new Rig(library,e)
      BUILDERS[kind](enemy)
      const material=kind==='sentry'?'sentry/Sensor':'doom/Brigandine'
      let hit:Vector3|undefined
      arena.onEffect=effect=>{if(effect.kind==='hit')hit=effect.point}
      const landed=[]
      try{
        hero.player.update(1/fps,m)
        for(let k=0;k<fps*2.2&&landed.length<5;k++){
          for(let sub=0;sub<120/fps;sub++){
            const before=m.pos.clone()
            m.update(1/120,frame)
            arena.step(1/120,held)
            assert(m.pos.distanceTo(before)<.601,'approach exceeded 72 m/s')
          }
          const view=arena.state.hero
          hero.player.update(1/fps,m,view,undefined,e.position)
          enemy.update(1/fps)
          if(!hit)continue
          assert(view.contact&&view.action&&view.actionPhase>=.4&&view.actionPhase<.525)
          const normal=m.pos.clone().sub(e.position)
          normal.y=0
          normal.normalize()
          const ray=new Raycaster(hit.clone().addScaledVector(normal,1),normal.negate())
          const [surface]=ray.intersectObjects(enemy.root.children,true)
          assert(surface&&surface.object.name===material)
          hero.sample()
          const zones=view.action==='kick'?[1]:view.action==='slam'?[4,5]:view.action==='punchL'?[4]:[5]
          for(const zone of zones){
            const markerGap=hero.gap(zone,hit),meshGap=hero.gap(zone,surface.point)
            assert(markerGap<.055,`${fps} Hz ${view.action} misses hit effect by ${markerGap}m`)
            assert(meshGap<.065,`${fps} Hz ${view.action} misses ${material} by ${meshGap}m`)
          }
          landed.push(view.action)
          hit=undefined
        }
        assert.deepEqual(landed,CHAIN)
      }finally{hero.dispose();enemy.dispose()}
    }
  }finally{library.dispose()}
})

test('The finishing kick reaches the bowed breastplate without burying the foot',()=>{
  const hero=fighter(),m=new Motion(world),library=new RigLibrary()
  m.teleport(new Vector3(0,50,0),north)
  const arena=new Arena(m,world)
  const e=arena.spawn({id:'1/0',kind:'doom',position:new Vector3(0,52,-2)})
  const enemy=new Rig(library,e)
  BUILDERS.doom(enemy)
  try{
    arena.strike(e,e.hp,new Vector3(0,0,-1),0,true,true)
    let hit:Vector3|undefined
    arena.onEffect=effect=>{if(effect.kind==='hit')hit=effect.point}
    for(let k=0;k<90&&!hit;k++){
      for(let sub=0;sub<2;sub++){
        m.update(1/120,frame)
        arena.step(1/120,held)
      }
      hero.player.update(1/60,m,arena.state.hero,undefined,e.position)
      enemy.update(1/60)
    }
    assert(hit&&arena.state.hero.action==='kick')
    const ray=new Raycaster(hit.clone().sub(north),north)
    const [plate]=ray.intersectObjects(enemy.root.children,true)
    assert(plate&&plate.object.name==='doom/Brigandine')
    assert(hit.distanceTo(plate.point)<.032)
    hero.sample()
    assert(hero.gap(1,plate.point)<.03)
    assert(hero.gap(1,hit)<.02)
    assert(hero.penetration(1,plate.point,north)<.024)
  }finally{hero.dispose();enemy.dispose();library.dispose()}
})

test('The feet drive opposite the punching shoulder, wrists stay aligned and the stance clears the ground',()=>{
  const {rig,groups,transform,update,palette}=makeProbe()
  try{
    for(const kind of CHAIN)for(const grounded of [true,false]){
      const spec=STRIKES[kind],ticks=Math.round(spec.time*120)
      const s=motion({grounded,mode:grounded?'idle':'fall'})
      const prev=new Map<string,Quaternion>()
      const contact=new Vector3(0,spec.height,-spec.reach)
      const fistY=[],bootZ=[]
      const lead=kind==='punchL'?-1:1
      for(let k=0;k<=ticks;k++){
        resetScratch()
        const t=k/ticks
        action(rig,s,{stride:0,time:t,heading:0,bank:0,previousSide:1},
          {action:kind,actionPhase:t,aim:north,contact})
        for(const [name,b] of rig.joints){
          const old=prev.get(name)
          if(old)assert(b.local.angleTo(old)<.72,kind+' joint flip '+name)
          prev.set(name,b.local.clone())
        }
        for(const side of SIDES){
          const arm=rig.arms.get(side)!,hand=rig.hands.get(side)!,leg=rig.legs.get(side)!
          assert(arm.lower.position.distanceTo(leg.lower.position)>.17)
          assert(arm.end.position.distanceTo(leg.lower.position)>.14)
          if(t>.38&&t<.47){
            const axis=hand.forward.clone().applyQuaternion(arm.end.rotation)
            assert(axis.angleTo(arm.end.position.clone().sub(arm.lower.position))<.48)
          }
        }
        fistY.push(rig.base.y+rig.arms.get(lead)!.end.position.y)
        bootZ.push(rig.legs.get(lead)!.end.position.z)
        if(grounded&&k%3===0){
          update()
          const sole=(side:number)=>groups[side].reduce((d,j)=>Math.min(d,transform(j).y),3)
          assert(Math.abs(Math.min(sole(0),sole(1)))<.003)
        }
      }
      if(kind==='uppercut'||kind==='slam')assert(Math.max(...fistY)-Math.min(...fistY)>.81)
      if(!grounded&&kind.startsWith('punch'))assert(Math.max(...bootZ)-Math.min(...bootZ)>.67)
    }
  }finally{palette.depth.dispose()}
})

test('A clear chest-height sightline cannot grant a punch through a waist-high obstruction',()=>{
  const obstacle={id:42,points:[-3,-.66,3,-.66,3,-.43,-3,-.43],base:0,height:10.61}
  const street={...world,query:()=>[obstacle]}
  const m=new Motion(street)
  m.teleport(new Vector3(0,10,0),north)
  const arena=new Arena(m,street)
  const e=arena.spawn({kind:'sentry',id:'lower',position:new Vector3(0,11.242,-1.76)})
  let attempted=false
  for(let i=0;i<31;i++){
    m.update(1/120,frame)
    arena.step(1/120,held)
    if(arena.state.hero.action==='punchR'&&arena.state.hero.actionPhase>.4)attempted=true
  }
  assert(attempted&&arena.state.canStrike)
  assert.equal(e.hp,e.maxHp)
  assert.equal(arena.state.combo,0)
})
