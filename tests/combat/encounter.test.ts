import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Scene, Vector3 } from 'three'
import { Combat, POWERS } from '../../src/combat'
import type { CombatEvent, CombatInput, EnemyKind } from '../../src/combat'
import { Motion } from '../../src/motion'
import type { MotionBuilding } from '../../src/motion'
import { sweptDistance } from '../../src/combat/opposition'

const v = (x=0,y=0,z=0) => new Vector3(x,y,z)
const DT = 1/120
const north = v(0,0,-1)
const noMove = v()
const wall: MotionBuilding = { id: 1, points: [-7,-10,7,-10,7,-8,-7,-8], height: 22, base: 0 }

function setup(options: { level?: number; start?: Vector3; buildings?: MotionBuilding[]; rate?: number } = {}) {
  const scene = new Scene()
  const world = {
    floor: () => 0,
    water: () => false,
    query: () => options.buildings ?? [],
  }
  const movement = new Motion(world)
  const start = options.start ?? v()
  movement.teleport(start, north)
  const events: CombatEvent[] = []
  const controls: CombatInput = { strike: false, snare: false, surge: false, energy: 100, aim: north.clone(), level: options.level??1, alive: true }
  const vitals = { hp: 100, xp: 0 }
  const combat = new Combat(scene, movement, world, event => {
    events.push(event)
    if (event.type === 'damage') vitals.hp -= event.amount
    if (event.type === 'energy') controls.energy = Math.max(0,Math.min(100,controls.energy+event.delta))
    if (event.type === 'defeat') vitals.xp += event.xp
  })
  const spawn = (kind: EnemyKind, offset: Vector3, id: string=kind) =>
    combat.spawn({id,kind,position:start.clone().add(offset),level:controls.level})
  const dt = options.rate ? 1/options.rate : DT
  function step(n=1, dodge=false) {
    for (let i=0;i<n;i++) {
      movement.update(dt,{move:noMove, forward:controls.aim, evade:dodge})
      combat.step(dt,controls)
      assert.ok(Number.isFinite(movement.pos.x+movement.pos.y+movement.pos.z))
      assert.ok(controls.energy >= 0 && controls.energy <= 100)
    }
  }
  return { scene, movement, combat, state:combat.state, events, controls, vitals, spawn, step }
}

test('enemy IDs are stable and invisible targets cannot be struck through a building', () => {
  const f = setup({buildings:[wall]})
  const hidden=f.spawn('sentry',v(0,1,-16))
  assert.equal(f.spawn('sentry',v(4,5,-5)),hidden)
  assert.equal(f.state.enemies.length,1)
  Object.assign(f.controls,{strike:true,snare:true,surge:true})
  f.step(460)
  assert.equal(f.state.target,null)
  assert.equal(f.controls.energy,100)
  assert.equal(hidden.hp,hidden.maxHp)
  assert.deepEqual(f.movement.pos.toArray(),[0,0,0])
  const roof=f.spawn('tempest',v(0,1,-9),'roof')
  assert.ok(roof.position.y>=wall.height+3.6)
  f.combat.dispose()
})

test('lock, camera weighting, cycling and fallback after despawn', () => {
  const f=setup()
  const a=f.spawn('sentry',v(0,4,-23),'a')
  const b=f.spawn('sentry',v(21,4,0),'b')
  const c=f.spawn('sentry',v(-23,4,0),'c')
  f.step()
  assert.equal(f.state.target,a)
  assert.equal(f.combat.cycle(),b)
  assert.equal(f.combat.cycle(),c)
  assert.equal(f.combat.cycle(-1),b)
  f.combat.lock(c.id)
  f.step()
  assert.equal(f.state.target,c)
  f.combat.remove(c.id)
  f.step()
  assert.equal(f.state.target,a)
  f.combat.clear()
  assert.equal(f.combat.cycle(),null)
  f.combat.dispose()
})

test('automatic web-assisted strike closes a vertical gap with bounded motion', () => {
  const f=setup()
  const e=f.spawn('sentry',v(0,51,-16))
  f.controls.strike=true
  let peak=0, web=false
  for(let i=0; i<420 && e.hp>0; i++) {
    const prev=f.movement.pos.clone()
    f.step()
    peak=Math.max(peak,prev.distanceTo(f.movement.pos)/DT)
    if(f.state.hero.action==='snare')web=true
  }
  assert.equal(e.hp,0)
  assert.ok(web&&peak<74)
  assert.equal(f.vitals.xp,25)
  assert.ok(f.state.combo>=3)
  assert.equal(f.events.filter(e=>e.type==='defeat').length,1)
  f.step(350)
  assert.equal(f.state.combo,0)
  f.combat.dispose()
})

test('chain snare, energy checks, stun, cooldown and exact ability costs', () => {
  const f=setup({level:2})
  const a=f.spawn('sentry',v(0,3,-17),'a')
  const b=f.spawn('sentry',v(6,3,-17),'b')
  f.controls.snare=true
  f.controls.energy=POWERS.snare.cost-1
  f.step(30)
  assert.equal(a.hp,a.maxHp)
  assert.equal(b.hp,b.maxHp)
  f.controls.energy=100
  f.step(36)
  assert.ok(a.web>0&&b.web>0)
  assert.equal(f.controls.energy,100-POWERS.snare.cost)
  assert.equal(f.events.filter(e=>e.type==='snare').length,1)
  f.step(140)
  assert.equal(f.controls.energy,85)
  assert.ok(f.state.snareCooldown>0)
  f.combat.dispose()
})

test('a surge hits all visible foes in range, leaving distant threats intact', () => {
  const f=setup({level:4})
  const a=f.spawn('sentry',v(-6,5,-12),'a')
  const b=f.spawn('sentry',v(7,3,-9),'b')
  const c=f.spawn('sentry',v(0,2,-49),'c')
  f.controls.surge=true
  f.step(44)
  assert.ok(a.hp<a.maxHp && b.hp<b.maxHp)
  assert.equal(c.hp,c.maxHp)
  assert.equal(f.controls.energy,100-POWERS.surge.cost)
  assert.ok(f.state.surgeCooldown>7)
  f.combat.dispose()
})

test('Overdrive extends aerial strike acquisition, preserving grounded range', () => {
  const f=setup({level:2,start:v(0,38)})
  f.spawn('sentry',v(0,2,-69))
  f.step()
  assert.equal(f.state.canStrike,false)
  f.controls.level=3
  f.step()
  assert.equal(f.state.canStrike,true)
  f.controls.strike=true
  f.step()
  assert.equal(f.state.hero.action,'snare')
  f.combat.dispose()
  const g=setup({level:3})
  g.spawn('sentry',v(0,2,-69))
  g.step()
  assert.equal(g.state.canStrike,false)
  g.combat.dispose()
})

test('perfect evade grants an aerial counter and does not spend a second dodge', () => {
  const f=setup()
  const boss=f.spawn('switchback',v(0,4,-13))
  f.controls.energy=0
  for(let i=0;i<550;i++) {
    const shouldDodge=(f.state.warning?.seconds??2)<.17 && f.movement.evadeCooldown<=0
    f.step(1,shouldDodge)
    if(f.state.counterTime>0)break
  }
  assert.equal(f.events.filter(e=>e.type==='perfect').length,1)
  assert.ok(f.controls.energy>=16)
  f.controls.strike=true
  f.step(130)
  assert.ok(boss.hp<boss.maxHp)
  assert.equal(f.events.filter(e=>e.type==='counter').length,1)
  assert.equal(f.vitals.hp,100)
  f.combat.dispose()
})

test('swept collision covers a fast overhead crossing and excludes a clean miss', () => {
  assert.equal(sweptDistance(v(-50,1),v(50,1),v(0,81),v(0,-79)),0)
  assert.equal(sweptDistance(v(-50,1),v(50,1),v(0,4),v(0,4)),3)
})

test('death cancels combat, timed casts and projectile damage', () => {
  const f=setup()
  f.spawn('sentry',v(0,3,-12))
  f.step(360)
  assert.ok(f.vitals.hp<100)
  f.controls.alive=false
  f.step()
  assert.equal(f.state.active,false)
  assert.equal(f.state.hero.action,'down')
  const hp=f.vitals.hp
  f.step(500)
  assert.equal(f.vitals.hp,hp)
  f.combat.dispose()
})

test('support drones leave with their summoner and award no phantom XP', () => {
  const f=setup()
  const boss=f.spawn('murmuration',v(0,5,-11))
  f.step(385)
  const minions=f.state.enemies.filter(e=>e.parentId===boss.id)
  assert.ok(minions.length>=2)
  f.combat.remove(boss.id)
  assert.equal(f.state.enemies.length,0)
  assert.equal(f.vitals.xp,0)
  f.combat.dispose()
})

for (const [kind,level,xp] of [
  ['switchback',1,125],['murmuration',2,150],['tempest',3,175],['doom',5,250],
] as const) {
  test(kind+' boss is defeatable using controls at real map coordinates', () => {
    const f=setup({level,start:v(-53581,62,43988)})
    const boss=f.spawn(kind,v(0,7,-27))
    Object.assign(f.controls,{strike:true,snare:true,surge:true,energy:65})
    const phases = new Set<number>()
    let finale=0
    for(let i=0;i<120*95 && f.vitals.hp>0 && boss.hp>0;i++) {
      const evade=(f.state.warning?.seconds??4)<.167&&f.movement.evadeCooldown<=0
      f.step(1,evade)
      if(f.state.finisher)finale++
      phases.add(boss.phase)
      assert.ok(Number.isFinite(boss.hp+boss.distance))
    }
    assert.equal(boss.hp,0)
    assert.ok(f.vitals.hp>0)
    assert.equal(f.state.enemies.length,0)
    assert.ok(phases.has(1)&&phases.has(2))
    assert.equal(f.events.filter(e=>e.type==='defeat'&&e.enemy===boss).length,1)
    assert.ok(f.vitals.xp>=xp)
    if(kind==='doom') {
      assert.ok(phases.has(3))
      assert.equal(f.events.filter(e=>e.type==='finisher').length,1)
      assert.ok(f.events.filter(e=>e.type==='break').length>=3)
      assert.ok(Math.abs(finale*DT-1.9)<.02)
      assert.equal(f.state.finisher,null)
    }
    f.combat.dispose()
  })
}

test('reflecting a lethal volley clears every spell and awards the finisher once', () => {
  const f=setup({level:3})
  const boss=f.spawn('doom',v(0,3,-13))
  f.step()
  boss.hp=8
  boss.shield=0
  boss.shieldCooldown=10
  for(let i=0;i<5;i++) {
    f.combat.shots.push({owner:boss,threat:'hex',position:v(0,1,-2),velocity:v(0,0,31),age:0,life:2,radius:.33,damage:16})
  }
  f.step(1,true)
  assert.ok(f.state.finisher)
  assert.equal(f.combat.shots.length,0)
  f.step(310)
  assert.equal(f.events.filter(e=>e.type==='finisher').length,1)
  assert.equal(f.events.filter(e=>e.type==='defeat').length,1)
  assert.equal(f.events.reduce((n,e)=>n+(e.type==='hit'?e.amount:0),0),8)
  assert.equal(f.vitals.xp,250)
  assert.equal(f.vitals.hp,100)
  f.combat.dispose()
})

test('a cross-region fast travel during an aerial strike cancels the previous grapple', () => {
  const f=setup()
  const e=f.spawn('sentry',v(0,4,-45))
  f.controls.strike=true
  f.step(6)
  assert.equal(f.state.hero.action,'snare')
  const landing=v(-55000,60,41000)
  f.movement.teleport(landing,north)
  f.step(31)
  assert.equal(f.state.target,null)
  assert.equal(f.state.hero.action,null)
  assert.equal(f.state.active,false)
  assert.equal(e.hp,e.maxHp)
  assert.ok(f.movement.pos.distanceTo(landing)<2)
  f.combat.dispose()
})

test('streaming a footprint lifts the enclosed drone while nearby and elevated spans stay clear', () => {
  const buildings: MotionBuilding[]=[]
  const f=setup({buildings})
  const e=f.spawn('sentry',v(0,3,-9))
  const neighbor=f.spawn('sentry',v(7.4,3,-9),'neighbor')
  const below=f.spawn('sentry',v(-9,3,-9),'below')
  buildings.push(wall,{...wall,id:2,points:[-12,-11,-7,-11,-7,-7,-12,-7],base:12})
  f.step()
  assert.ok(e.position.y>=23)
  assert.ok(neighbor.position.y<4)
  assert.ok(below.position.y<4)
  f.combat.dispose()
})

test('rendering, clearing and disposing release enemy rigs, shield and effects', () => {
  const f=setup()
  f.spawn('doom',v(0,4,-14))
  f.spawn('sentry',v(-4,2,-7))
  f.step()
  f.combat.render(1/60)
  assert.ok(f.scene.getObjectByName('doom'))
  assert.ok(f.scene.getObjectByName('sentry'))
  f.combat.clear()
  assert.equal(f.scene.children.length,2)
  f.combat.dispose()
  f.combat.dispose()
  assert.equal(f.scene.children.length,0)
})

test('a fast aerial approach powers a kick but departing velocity gives no free bonus', () => {
  for(const [speed,kind] of [[-36,'kick'],[36,'punchR']] as const) {
    const f=setup({start:v(0,45)})
    f.spawn('sentry',v(0,0,-15))
    f.movement.setVelocity(v(0,0,speed))
    f.controls.strike=true
    f.step()
    assert.equal(f.combat.action?.kind,kind)
    assert.equal((f.combat.action?.carry??0)>.5,speed<0)
    f.combat.dispose()
  }
})

test('heavy strikes consume their wall impact at most once against real geometry', () => {
  const f=setup({buildings:[wall]})
  const e=f.spawn('switchback',v(0,3,-6.3))
  f.step()
  f.combat.strike(e,27,v(0,0,-21),0,true)
  f.step(48)
  const hits=f.events.filter(e=>e.type==='hit')
  assert.equal(hits.length,2)
  assert.equal(e.collisionWindow,0)
  assert.ok(e.position.z > -8+e.radius)
  f.step(12)
  assert.equal(f.events.filter(e=>e.type==='hit').length,2)
  f.combat.dispose()
})

test('the second phase telegraphs a fixed second rift that snaring cancels', () => {
  for(const cancel of [false,true]){
    const f=setup({level:5})
    const e=f.spawn('doom',v(0,3,-10))
    e.phase=2
    for(let i=0;i<420&&e.echo<=0;i++) f.step()
    assert.ok(e.echo>.9)
    const hp=f.vitals.hp
    const location=e.echoPoint.clone()
    // Hold inside the marked radius despite the initial rift's knockback.
    f.movement.setVelocity(v())
    if(cancel)f.controls.snare=true
    f.step(146)
    assert.equal(e.echo,0)
    assert.deepEqual(e.echoPoint,location)
    assert.equal(f.vitals.hp===hp,cancel)
    f.combat.dispose()
  }
})

test('final phase calls a single pair of escorts assigned opposite flanks', () => {
  const f=setup({level:5})
  const e=f.spawn('doom',v(0,4,-10))
  e.phase=3
  f.step(365)
  const escort=f.combat.enemies.filter(m=>m.parentId===e.id)
  assert.deepEqual(escort.map(m=>m.flank).sort(),[-1,1])
  f.combat.dispose()
})
