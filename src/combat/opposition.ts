import type { Vector3 } from 'three'
import { raycast, roofAt } from '../motion/geometry'
import { baseOf } from '../motion/roof'
import type { Arena } from './arena'
import { ATTACKS, clamp, v3 } from './actors'
import type { Fighter, Projectile } from './actors'
import type { CombatInput, Threat } from './types'
import { POWERS } from './types'

const TAU = Math.PI * 2

function damage(e: Fighter, threat: Threat) {
  const base = e.kind === 'sentry' ? e.parentId ? 6 : 8 : ATTACKS[threat].damage
  return Math.round(base * (1 + Math.min(9, e.level - 1) * .035 + (e.phase - 1) * .075))
}

function notifyApproach(arena: Arena, e: Fighter, input: CombatInput, threat: Threat, seconds: number) {
  if (seconds < -.1 || seconds > 2 || !e.visible || e.hp <= 0) return
  if (seconds < .18 && arena.motion.invulnerable && arena.motion.evadeAge < .24) arena.pilot.perfect(arena, e, input)
  else arena.warn(e, threat, seconds)
}

function startCast(arena: Arena, e: Fighter) {
  const sequence = e.spec.pattern
  let threat = sequence[e.pattern++ % sequence.length]
  if (e.kind==='doom' && e.phase>=2) {
    // Each phase opens with a readable signature. Thereafter punish stationary
    // targets with a rift, or intercept aerial escapes with a committed rush.
    const fast=arena.motion.vel.lengthSq()>196
    if (e.phase===3 && (e.pattern-1)%4===0) threat='summon'
    else if(e.pattern===1) threat='rift'
    else if(e.distance<4.1 && e.lastThreat!=='wave') threat='wave'
    else if(fast && e.distance>7 && e.distance<27 && e.lastThreat!=='ram') threat='ram'
    else if(e.distance>18 && e.lastThreat!=='lightning') threat='lightning'
    else if(!fast && e.pattern%3===0 && e.lastThreat!=='rift') threat='rift'
    if(threat===e.lastThreat) threat=threat==='hex'?'rift':'hex'
  }
  if (threat === 'summon' && arena.enemies.some(f => f.parentId === e.id && f.hp > 0)) threat = 'volley'
  if (threat === 'ram' && e.distance > 30) threat = 'bolt'
  if (threat === 'wave' && e.distance > 23) threat = e.kind === 'doom' ? 'hex' : 'volley'
  e.enter('charge')
  e.shots = 0
  e.threat = threat
  e.lastThreat = threat
  e.charge = 0
  e.aim.copy(arena.player)
  e.windup = ATTACKS[threat].windup * (1 - .095 * (e.phase - 1))
  arena.nextCast = e.kind === 'sentry' ? .52 : .64
  arena.notify({ type: 'charge', enemy: e })
}

function windup(arena: Arena, e: Fighter, input: CombatInput) {
  const t = e.threat!
  e.charge = clamp(e.age / e.windup)
  const remaining = e.windup - e.age
  const lock = t === 'lightning' || t === 'rift' ? .65 : t === 'ram' ? .34 : .14
  if (remaining > lock) {
    e.aim.copy(arena.player)
    if(t==='ram' && e.kind==='doom' && e.phase>=2) {
      e.aim.addScaledVector(arena.motion.vel.clone().clampLength(0,14),.24)
    }
    // A slight prediction catches a steady runner, but a late change of direction wins.
    if (t === 'bolt' || t === 'volley' || t === 'hex') {
      e.aim.addScaledVector(arena.motion.vel.clone().clampLength(0, 11), Math.min(e.distance / 45, .23))
    }
  }
  if (t !== 'summon') {
    let eta = remaining
    if (t === 'bolt' || t === 'volley' || t === 'hex') eta += Math.max(0, e.distance - e.radius - 1) / speed(e)
    if (t === 'wave') eta += e.distance / 35
    if (t === 'ram') eta += Math.min(.39, .4 * Math.max(0, e.distance - e.radius) / (e.distance + 3))
    notifyApproach(arena, e, input, t, eta)
  }
  if (remaining > 0 || e.behavior !== 'charge' || e.hp <= 0) return
  e.castFrom.copy(e.position)
  e.dir.subVectors(e.aim, e.position).normalize()
  if (t === 'ram') e.aim.addScaledVector(e.dir, 4)
  e.enter('attack')
  arena.notify({ type: 'fire', enemy: e })
  if (t === 'wave') arena.effect('wave', e.position, e.spec.color, 1)
}

function speed(e: Fighter) {
  return e.kind === 'sentry' ? 32 : e.kind === 'doom' ? 31 : 44
}

function shoot(arena: Arena, e: Fighter, target: Vector3, spread = 0) {
  const threat = e.threat!
  const dir = v3().subVectors(target, e.position)
  const distance = dir.length()
  if (distance < .01) dir.set(Math.sin(e.yaw), 0, Math.cos(e.yaw))
  dir.normalize()
  const right = v3(-dir.z, 0, dir.x).normalize()
  dir.addScaledVector(right, spread).normalize()
  const start = e.position.clone().addScaledVector(dir, clamp(distance - 1.1, 0, e.radius))
  const shot: Projectile = {
    owner: e, threat, position: start, velocity: dir.multiplyScalar(speed(e)),
    age: 0, life: 2.45, radius: e.kind === 'sentry' ? .18 : .33, damage: damage(e, threat),
  }
  arena.shots.push(shot)
  arena.effect('bolt', start, e.spec.color, e.kind === 'sentry' ? .58 : 1)
}

function reinforce(arena: Arena, e: Fighter) {
  const n = e.phase > 1 && e.kind === 'murmuration' ? 3 : 2
  for (let i = 0; i < n; i++) {
    const angle = TAU * i / n + e.yaw + Math.PI / 2
    const offset = v3(Math.sin(angle) * 4.5, .25 + i * .75, Math.cos(angle) * 4.5)
    const position = offset.add(e.position)
    if (!arena.clearLine(e.position, position, .6)) position.copy(e.position).y += 2 + i * 1.8
    const id = e.id + ':support:' + e.pattern + ':' + i
    const f = arena.spawn({ id, position, kind: 'sentry', level: e.level })
    f.parentId = e.id
    f.flank = i===0 ? 1 : i===1 ? -1 : 0
    f.hp = Math.min(f.hp, 25)
    f.cooldown = 1+i*.24
    arena.effect('shield', f.position, e.spec.color, .78)
  }
}

function release(arena: Arena, e: Fighter, input: CombatInput, dt: number) {
  const threat = e.threat!
  const duration = ATTACKS[threat].duration
  const phase = e.age / duration
  if (threat === 'wave') {
    const radius = phase * 26
    const distance = e.castFrom.distanceTo(arena.player)
    if (!e.shots && e.visible && distance < 27) {
      notifyApproach(arena, e, input, threat, (distance - radius) / 35)
      if (Math.abs(distance - radius) < 1.25) {
        e.shots++
        arena.pilot.hurt(arena, e, input, damage(e, threat))
      }
    }
  } else if (threat === 'ram') {
    const t = clamp(phase)
    const goal = e.castFrom.clone().lerp(e.aim, t * t * (3 - 2 * t))
    const prior = e.position.clone()
    sweepMove(arena, e, goal)
    const reach = e.radius + .84
    if (!e.shots && e.visible) {
      const sep = sweptDistance(prior, e.position, arena.previous, arena.player)
      if (sep < reach) {
        e.shots++
        arena.pilot.hurt(arena, e, input, damage(e, threat))
      } else if (phase < .82) notifyApproach(arena, e, input, threat, (sep - reach) * dt / Math.max(.02, e.position.distanceTo(prior)))
    }
  } else if (threat === 'volley') {
    if (e.shots < 3 && e.age >= e.shots * .21) {
      shoot(arena, e, e.shots === 0 ? e.aim : arena.player)
      e.shots++
    }
  } else if (e.shots === 0) {
    e.shots++
    switch (threat) {
      case 'bolt':
        shoot(arena, e, e.aim)
        break
      case 'hex':
        for (let i = -e.phase; i <= e.phase; i++) shoot(arena, e, e.aim, i * .27)
        break
      case 'summon':
        reinforce(arena, e)
        break
      case 'lightning':
      case 'rift': {
        const lightning = threat === 'lightning'
        const color = e.spec.color
        if (lightning) {
          const sky = e.aim.clone()
          sky.y += 90
          arena.effect('lightning', sky, color, 1.2, e.aim)
        } else {
          arena.effect('rift', e.aim, color, 1.2)
          // The second field is a committed prediction. Its center freezes
          // when the first detonates, leaving time to dodge or break the cast.
          if (e.kind==='doom' && e.phase>=2) {
            e.echoPoint.copy(arena.player).addScaledVector(arena.motion.vel.clone().clampLength(0,14),.34)
            if(!arena.clearLine(arena.player,e.echoPoint,.18)) e.echoPoint.copy(arena.player)
            e.echo=e.phase===3?.93:1.16
          }
        }
        const radius = lightning ? 4.45 : 6
        const d = v3().subVectors(arena.player, e.aim)
        if (lightning) d.y *= .23
        if (d.length() <= radius && arena.clearLine(e.position, arena.player)) {
          arena.pilot.hurt(arena, e, input, damage(e, threat))
        }
        break
      }
    }
  }
  if (phase >= 1 && e.behavior === 'attack') {
    e.enter('recover')
    e.cooldown = e.kind === 'sentry' ? 1.7 + e.seed : 1.28 - e.phase * .16
  }
}

function sweepMove(arena: Arena, e: Fighter, goal: Vector3) {
  const hit = raycast(arena.world, e.position, goal, e.radius)
  if (hit) {
    e.position.copy(hit.point).addScaledVector(hit.normal, .02)
    e.velocity.addScaledVector(hit.normal, Math.max(0, -e.velocity.dot(hit.normal)))
    if (hit.normal.y < .1 && e.behavior === 'pursue') e.velocity.y = Math.max(4, e.velocity.y)
    const normalSpeed=-e.push.dot(hit.normal)
    if (normalSpeed>0) e.push.addScaledVector(hit.normal,normalSpeed)
    if (e.collisionWindow>0 && normalSpeed>6 && !e.shield && Math.abs(hit.normal.y)<.4) {
      e.collisionWindow=0
      const point=hit.point.clone().addScaledVector(hit.normal,-e.radius)
      arena.effect('blast',point,0xffb66a,.72)
      arena.strike(e,Math.min(16,Math.floor(.8*normalSpeed)),hit.normal.clone().multiplyScalar(2),.53,true)
    }
  } else e.position.copy(goal)
  e.position.y = Math.max(e.position.y, e.minY)
}

function move(arena: Arena, e: Fighter, dt: number, travel: number) {
  const p = e.position
  const desired = v3()
  const near = e.distance < e.spec.range * .8
  if (e.behavior === 'pursue') {
    const to = v3().subVectors(arena.player, p)
    const altitude = to.y + (e.distance < 4 ? .12 : e.kind === 'doom' ? 1.15 : 1.75)
    to.y = 0
    const gap = to.length()
    to.normalize()
    const sidestep = Math.sin(1.13 * e.elapsed + TAU * e.seed) * (e.kind === 'murmuration' ? 4 : 2)
    desired.copy(to).multiplyScalar((gap - e.spec.range) * (near ? .43 : 1.25))
    desired.x -= to.z * sidestep
    desired.z += to.x * sidestep
    desired.y = altitude * 1.3 + Math.sin(1.9 * e.elapsed) * .53
    if (!e.visible) desired.y += e.spec.speed * .65
    if(e.parentId && e.flank) {
      // Move to either side of the line of fire. Reject a flank that would
      // put a facade between the escort and its target.
      const parent=arena.enemies.find(other=>other.id===e.parentId)
      if(parent && parent.hp>0) {
        const forward=v3().subVectors(parent.position,arena.player)
        forward.y=0
        forward.normalize()
        const corner=arena.player.clone().addScaledVector(forward,4)
        corner.x-=forward.z*e.flank*7
        corner.z+=forward.x*e.flank*7
        corner.y+=e.flank>0?2.4:4
        if(arena.clearLine(arena.player,corner,.3)&&arena.clearLine(p,corner,e.radius)) {
          desired.lerp(corner.sub(p).multiplyScalar(1.27),.84)
        }
      }
    }
    const reach = v3().subVectors(p, e.home)
    if (reach.length() > 55) desired.addScaledVector(reach.normalize(), -e.spec.speed * .95)
    // A little separation keeps overlapping sentries independently targetable.
    for (const f of arena.enemies) {
      if (f === e || f.hp <= 0) continue
      const delta = v3().subVectors(p, f.position)
      const d = delta.length()
      const separation = e.radius + f.radius + 1.75
      if (d < separation) desired.addScaledVector(delta, 4 * (separation - d) / Math.max(.1, d))
    }
    desired.clampLength(0, e.spec.speed * (1 + (e.phase - 1) * .12))
  } else if (e.behavior === 'patrol') {
    desired.copy(e.home).sub(p)
    desired.y += .25 * Math.sin(e.elapsed * 2.4)
    desired.x += Math.sin(.49 * e.elapsed) * .85
    desired.z += Math.cos(.64 * e.elapsed) * .85
    desired.clampLength(0, e.spec.speed)
  } else if (e.behavior === 'charge' && e.threat === 'ram') {
    desired.set(-Math.sin(e.yaw), 0, -Math.cos(e.yaw)).multiplyScalar(3.2 * Math.sin(e.charge * Math.PI))
  } else if (e.behavior === 'recover') desired.y = -.46

  const ease = 1 - Math.exp(-(e.behavior === 'pursue' ? 4 : 7) * dt)
  e.velocity.lerp(desired, ease)
  if (!travel) return
  const goal = p.clone().addScaledVector(e.velocity, travel).addScaledVector(e.push, travel)
  e.push.multiplyScalar(Math.exp(-5.5 * travel))
  sweepMove(arena, e, goal)
}

export function tickFighter(arena: Arena, e: Fighter, dt: number, input: CombatInput) {
  e.elapsed += dt
  e.age += dt
  e.cooldown -= dt
  e.shieldCooldown -= dt
  e.poise -= dt
  // Contact briefly loads the struck surface before the impulse carries
  // the body away. Keep the opponent's attacks and dodge windows running.
  const travel = Math.max(0, dt - e.compression)
  if (e.compression > 0) {
    e.compression = Math.max(0, e.compression - dt)
    e.recoil = e.recoilPeak * (1 - clamp(e.compression / .018)) ** 2
  } else e.recoil = Math.max(0, e.recoil - dt * 4.6)
  e.stun = Math.max(0, e.stun - dt)
  e.web = Math.max(0, e.web - dt)
  e.clearanceTimer -= dt
  e.collisionWindow=Math.max(0,e.collisionWindow-dt)
  if (e.clearanceTimer <= 0) {
    // Lift out of streamed-in rooftops without launching an enemy walking
    // beside a high wall or flying beneath a bridge to the top of that feature.
    const { x, y, z } = e.position
    let floor = arena.world.floor(x, z)
    for (const b of arena.world.query(x, z, e.radius + .001)) {
      if (b.height <= floor || baseOf(b) > y + e.radius) continue
      const roof = roofAt(b, x, z, e.radius)
      if (roof <= y + .05) floor = Math.max(floor, roof)
      else if (Number.isFinite(roof)) floor = Math.max(floor, roofAt(b, x, z))
    }
    e.minY = floor + e.spec.lift
    e.clearanceTimer = .165
  }

  if (!e.engaged && e.distance <= POWERS.snare.range && e.visible) {
    e.engaged = true
    if (e.stun <= 0) e.enter('pursue')
    e.cooldown = Math.max(e.cooldown, .46 + .68 * e.seed)
    if (!e.parentId) arena.notify({ type: 'engage', enemy: e })
  }
  if (e.engaged) {
    e.alertTime = e.visible ? 0 : e.alertTime + dt
    if (e.distance > 118 || e.alertTime > 6 || e.home.distanceTo(arena.player) > 152) {
      e.engaged = false
      e.enter('patrol')
      e.alertTime = 0
    }
  }

  if (e.echo>0) {
    if(!e.engaged || e.web>0 || e.stun>0)e.echo=0
    else {
      e.echo=Math.max(0,e.echo-dt)
      const inRange=arena.player.distanceToSquared(e.echoPoint)<=16
      if(inRange) notifyApproach(arena,e,input,'rift',e.echo)
      if(arena.state.finisher||e.hp<=0)return
      if(e.echo===0) {
        arena.effect('rift',e.echoPoint,e.spec.color,.76)
        if(inRange && arena.clearLine(e.echoPoint,arena.player) && arena.clearLine(e.position,arena.player)) {
          arena.pilot.hurt(arena,e,input,Math.ceil(damage(e,'rift')*.66))
        }
      }
    }
  }
  const to = v3().subVectors(arena.player, e.position)
  const angle = Math.atan2(to.x, to.z)
  if (e.behavior !== 'attack' || e.threat !== 'ram') {
    let turn = angle - e.yaw
    turn = Math.atan2(Math.sin(turn), Math.cos(turn))
    e.yaw += clamp(turn, -dt * 6.8, dt * 6.8)
    e.pitch += (clamp(Math.atan2(to.y, Math.hypot(to.x, to.z)), -.8, .8) - e.pitch) * (1 - Math.exp(-dt * 6))
    const bank = (.4 * e.velocity.z * Math.sin(e.yaw) - .4 * e.velocity.x * Math.cos(e.yaw)) / e.spec.speed
    e.bank += (bank - e.bank) * (1 - Math.exp(-dt * 5))
  }

  if (e.behavior === 'stunned' && e.stun <= 0) {
    e.enter(e.engaged ? 'pursue' : 'patrol')
    e.cooldown = Math.max(.18, e.cooldown)
  }
  if (e.engaged && e.stun <= 0) {
    if (e.kind === 'doom' && !e.shield && e.shieldCooldown <= 0) arena.raiseShield(e)
    if (e.behavior === 'pursue' && e.cooldown <= 0 && e.distance < 52 && e.visible && arena.nextCast <= 0) startCast(arena, e)
    if (e.behavior === 'charge') windup(arena, e, input)
    if (e.behavior === 'attack') release(arena, e, input, dt)
    if (e.behavior === 'recover' && e.age > (e.kind === 'switchback' ? .94 : .57)) e.enter('pursue')
  }
  if (!arena.state.finisher && (e.behavior !== 'attack' || e.threat !== 'ram')) move(arena, e, dt, travel)
}

/** Closest approach of two linearly moving centers over the same frame. */
export function sweptDistance(a0: Vector3, a1: Vector3, b0: Vector3, b1: Vector3) {
  const rel = v3().subVectors(a0, b0)
  const step = v3().subVectors(a1, b1).sub(rel)
  const t = clamp(-rel.dot(step) / Math.max(1e-9, step.lengthSq()))
  return rel.addScaledVector(step, t).length()
}

export function tickProjectiles(arena: Arena, dt: number, input: CombatInput) {
  for (let i = arena.shots.length - 1; i >= 0; i--) {
    const s = arena.shots[i]
    const e = s.owner
    const prior = s.position.clone()
    const offset = v3().subVectors(arena.player, s.position)
    if (s.threat === 'hex' && s.age < .85 && offset.dot(s.velocity) > 0) {
      const steer = offset.clone().normalize().multiplyScalar(speed(e))
      s.velocity.lerp(steer, 1 - Math.exp(-dt * 2))
    }
    const eta = offset.dot(s.velocity) / Math.max(.001, s.velocity.lengthSq())
    const separation = offset.addScaledVector(s.velocity, -eta).length()
    if (eta >= 0 && separation <= 1.7) notifyApproach(arena, e, input, s.threat, eta)
    // A reflected spell can defeat its caster and clear this entire volley.
    if (arena.state.finisher) return
    s.position.addScaledVector(s.velocity, dt)
    s.age += dt
    const obstacle = raycast(arena.world, prior, s.position, s.radius * .65)
    if (obstacle) s.position.copy(obstacle.point)
    const hit = sweptDistance(prior, s.position, arena.previous, arena.player) <= s.radius + .75
    if (hit && !obstacle && e.hp > 0) arena.pilot.hurt(arena, e, input, s.damage)
    if (arena.state.finisher) return
    if (obstacle || hit || s.age > s.life || e.hp <= 0) {
      if (obstacle || hit) arena.effect('bolt', s.position, e.spec.color, .8)
      arena.shots.splice(i, 1)
    }
  }
}
