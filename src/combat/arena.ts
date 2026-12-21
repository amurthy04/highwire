import type { Vector3 } from 'three'
import { raycast, surfaceHeight } from '../motion/geometry'
import type { MotionController, MotionWorld } from '../motion/types'
import { Fighter, PROFILES, clamp, v3 } from './actors'
import type { Action, Effect, Projectile } from './actors'
import type { CombatEvent, CombatInput, CombatSink, CombatState, Enemy, Spawn, Threat } from './types'
import { POWERS } from './types'
import { tickFighter, tickProjectiles } from './opposition'
import { HeroPilot } from './pilot'
import { STRIKES } from './strikes'

/**
 * Fixed-step combat simulation. Rendering consumes these states without advancing
 * gameplay. World coordinates are doubles, preserving contact accuracy in either state.
 */
export class Arena {
  readonly enemies: Fighter[] = []
  readonly shots: Projectile[] = []
  readonly player = v3()
  readonly previous = v3()
  readonly pilot = new HeroPilot()
  readonly state: CombatState = {
    enemies: this.enemies, finisher: null, target: null, canStrike: false,
    hero: { action: null, actionPhase: 0 }, active: false,
    combo: 0, comboTime: 0, snareCooldown: 0, surgeCooldown: 0, counterTime: 0, warning: null,
  }
  private preferred: string | null = null
  private strikeRange: number = POWERS.strike.range
  private readonly events: CombatEvent[] = []
  private firstStep = true
  private readonly finishAxis = v3()
  private readonly finishStart = v3()
  private actionGuard = false
  nextCast = 0
  time = 0
  /** Optional effect sink, separate from game events and absent in headless tests. */
  onEffect?: (effect: Effect) => void

  constructor(
    readonly motion: MotionController,
    readonly world: MotionWorld,
    private readonly onEvent: CombatSink = () => {},
  ) {
    this.player.copy(motion.pos).y += 1.05
    this.previous.copy(this.player)
  }

  get target() { return this.state.target as Fighter | null }
  get action(): Action | null { return this.pilot.action }

  spawn(config: Spawn): Fighter {
    const existing = this.enemies.find(e => e.id === config.id)
    if (existing) return existing
    const p = config.position.clone()
    const spec = PROFILES[config.kind]
    p.y = Math.max(p.y, surfaceHeight(this.world, p.x, p.z, Infinity, spec.radius) + spec.lift)
    const e = new Fighter(config, p)
    e.distance = p.distanceTo(this.player)
    e.yaw = Math.atan2(this.player.x - p.x, this.player.z - p.z)
    this.enemies.push(e)
    return e
  }

  remove(id: string) {
    for (const e of this.enemies) {
      if (e.id === id || e.parentId === id) e.hp = 0
    }
    this.prune()
  }

  clear(_keepWreckage = false) {
    this.enemies.length = this.shots.length = this.events.length = 0
    this.pilot.reset(this.state)
    this.state.target = this.state.warning = this.preferred = null
    this.state.active = this.state.canStrike = false
    this.state.finisher = null
    this.nextCast = 0
    this.firstStep = true
  }

  /** A preference, not a forced shot through walls. Passing null restores auto aim. */
  lock(id: string | null) {
    this.preferred = id
    const e = id && this.enemies.find(v => v.id === id)
    if (e && this.targetable(e)) this.setTarget(e)
  }

  cycle(direction = 1): Enemy | null {
    const pool = this.enemies.filter(e => this.targetable(e))
    if (!pool.length) return null
    const i = pool.findIndex(e => e === this.target)
    const target = pool[i < 0 ? 0 : (i + (direction < 0 ? -1 : 1) + pool.length) % pool.length]
    this.lock(target.id)
    return target
  }

  notify(event: CombatEvent) {
    this.events.push(event)
  }

  effect(kind: Effect['kind'], point: Vector3, color: number, strength = 1, to?: Vector3) {
    this.onEffect?.({ kind, point: point.clone(), color, strength, to: to?.clone() })
  }

  clearLine(from: Vector3, to: Vector3, radius = 0) {
    return !raycast(this.world, from, to, radius)
  }

  warn(enemy: Fighter, threat: Threat, seconds: number) {
    const current = this.state.warning
    if (seconds < -.04 || (current && current.seconds <= seconds)) return
    this.state.warning = { enemy, threat, seconds: Math.max(0, seconds) }
  }

  private targetable(e: Fighter) {
    return e.hp > 0 && e.distance <= POWERS.snare.range && e.visible
  }

  private setTarget(e: Fighter | null) {
    this.state.target = e
    this.state.canStrike = !!e && this.targetable(e) && e.distance <= this.strikeRange
  }

  private acquire(aim: Vector3) {
    let best: Fighter | null = null
    let highest = -Infinity
    for (const e of this.enemies) {
      if (!this.targetable(e)) continue
      if (e.id === this.preferred) {
        best = e
        break
      }
      const facing = v3().subVectors(e.position, this.player).normalize().dot(aim)
      const priority = facing * 19 - e.distance * .65
        + (e === this.target ? 7 : 0)
        + (e === this.action?.target ? 35 : 0)
        + (e.distance < 5 ? 15 : 0)
        + (e.distance <= this.strikeRange ? 12 : 0)
      if (priority > highest) {
        best = e
        highest = priority
      }
    }
    this.setTarget(best)
  }

  private prune() {
    for (let i = this.shots.length - 1; i >= 0; i--) {
      if (this.shots[i].owner.hp <= 0) this.shots.splice(i, 1)
    }
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i]
      if (e.hp > 0) continue
      this.enemies.splice(i, 1)
      if (this.preferred === e.id) this.preferred = null
      if (this.target === e) this.setTarget(null)
      if (this.state.finisher?.enemy === e) this.state.finisher = null
      if (this.state.warning?.enemy === e) this.state.warning = null
      if (this.action?.target === e) this.action.target = null
    }
  }

  /** Apply a hit to an enemy. Stagger, progress and XP always have a single source. */
  strike(e: Fighter, amount: number, push: Vector3, stagger: number, heavy: boolean, pierce = false, contact?: Vector3) {
    if (e.hp <= 0 || this.state.finisher) return
    let point = contact
    if (!point) {
      const direction = v3().subVectors(this.player, e.position)
      direction.y = 0
      point = e.position.clone().addScaledVector(direction.normalize(), e.surface)
      point.y += e.kind === 'doom' ? .133 : .046
    }
    e.impactOffset.subVectors(point,e.position)
    const shielded = e.shield > 0
    if (shielded) {
      e.shield = pierce ? 0 : Math.max(0, e.shield - (heavy ? .23 : .12))
      if (e.shield > 0) {
        this.effect('block', point, e.spec.color, .85)
        this.notify({ type: 'energy', delta: 3 })
        e.recoil = .35
        return
      }
      this.effect('shatter', e.position, e.spec.color, 1.25)
      this.notify({ type: 'break', enemy: e })
      e.shieldCooldown = e.phase === 3 ? 7 : 10
      stagger = Math.max(stagger, 1.3)
    }

    const state = this.state
    state.combo++
    state.comboTime = 2.6
    const bonus = Math.min(.45, .03 * (state.combo - 1)) + (e.behavior === 'recover' ? .2 : 0)
    const damage = Math.min(e.hp, Math.ceil(amount * (1 + bonus)))
    e.hp -= damage
    e.recoil = heavy ? 1 : .64
    if (heavy && push.lengthSq() >= 100) e.collisionWindow=.44
    e.push.addScaledVector(push, e.kind === 'sentry' ? 1.5 : .72).clampLength(0, 24)
    const credited = e.hp <= 0 && e.kind === 'doom' ? damage - 1 : damage
    if (credited > 0) this.notify({ type: 'hit', amount: credited, enemy: e, combo: state.combo, heavy })
    this.effect('hit', point, e.spec.color, heavy ? 1.45 : .84, push)

    if (e.hp <= 0) {
      for (const minor of this.enemies) {
        if (minor.parentId === e.id && minor.hp > 0) {
          minor.hp = 0
          minor.destroyed = true
          this.effect('blast', minor.position, minor.spec.color, .52)
        }
      }
      if (e.kind === 'doom') this.beginFinale(e)
      else {
        e.destroyed = true
        this.effect('blast', e.position, e.spec.color, e.kind === 'sentry' ? .72 : 1.8)
        this.notify({ type: 'defeat', enemy: e, xp: e.parentId ? 12 : e.spec.xp })
      }
      return
    }
    const ratio = e.hp / e.maxHp
    const phase = e.kind === 'sentry' ? 1 : e.kind === 'doom'
      ? ratio <= .32 ? 3 : ratio <= .67 ? 2 : 1
      : ratio <= .5 ? 2 : 1
    if (e.phase !== phase) {
      e.phase = phase
      if(e.kind==='doom')e.pattern=0
      this.notify({ type: 'phase', enemy: e })
      this.effect('wind', e.position, e.spec.color, 1.6)
      if (e.kind === 'doom') this.raiseShield(e)
      e.cooldown = .35
    }
    if (e.kind !== 'sentry' && !shielded && stagger > 0) {
      // Elites rebuild their footing between staggers. Alternating powers can
      // interrupt a dangerous attack but cannot indefinitely cancel every cast.
      if (e.poise > 0) {
        e.web = Math.min(e.web, .45)
        stagger = 0
      } else {
        stagger *= e.kind === 'doom' ? .42 : .66
        e.web = Math.min(e.web, stagger)
        e.poise = 5.8
      }
    }
    if (stagger > 0) {
      e.stun = Math.max(e.stun, stagger)
      e.enter('stunned')
    }
  }

  private beginFinale(e: Fighter) {
    e.hp = 1
    e.enter('finisher')
    e.web = e.shield = e.stun = 0
    this.shots.length = 0
    this.state.finisher = { enemy: e, phase: 0 }
    this.state.warning = null
    this.pilot.action = null
    this.finishStart.copy(this.player)
    this.finishAxis.subVectors(this.player, e.position).y = 0
    if (this.finishAxis.lengthSq() < .001) this.finishAxis.copy(this.motion.forward).negate()
    this.finishAxis.normalize()
    e.yaw = Math.atan2(this.finishAxis.x, this.finishAxis.z)
    this.setTarget(e)
    this.notify({ type: 'finisher', enemy: e })
    this.effect('shield', e.position, e.spec.color, 1.4)
  }

  private finish(dt: number) {
    const f = this.state.finisher!
    const e = f.enemy as Fighter
    const before = e.age
    e.age += dt
    e.elapsed += dt
    e.recoil = Math.max(0, e.recoil - dt * 4.6)
    f.phase = clamp(e.age / 1.9)
    const t = e.age
    const axis = this.finishAxis
    const contact = 1.22
    const target = e.position.clone()
    // During the takedown the captive leans forward, bringing the
    // breastplate proud of the ordinary standing contact surface.
    const plate = e.position.clone().addScaledVector(axis, .315)
    plate.y += .230
    const ease = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x))
    if (t < .9) {
      target.addScaledVector(axis, 2.5).y += 1.1
      target.lerp(this.finishStart, 1 - ease(t / .9))
    } else {
      const kick = ease((t - .9) / (contact - .9))
      const release = ease((t - contact) / .61)
      const foot = plate.clone().addScaledVector(axis, STRIKES.kick.reach)
      foot.y += 1.05 - STRIKES.kick.height
      target.addScaledVector(axis, 2.5).y += 1.1
      target.lerp(foot, kick).addScaledVector(axis, 1.779 * release).y += .36 * Math.sin(release * Math.PI)
    }
    const aim = v3().subVectors(e.position, this.player).normalize()
    const velocity = target.sub(this.player).divideScalar(Math.max(.024, dt)).clampLength(0, 140)
    this.motion.combatControl(Math.max(.025, dt * 1.45), velocity, aim)
    this.state.hero = {
      action: t < .9 ? 'snare' : 'kick',
      actionPhase: t < .9 ? .27 + .55 * t / .9 : clamp((t - .9) / .8),
      aim,
      contact: t < .9 ? undefined : plate,
    }
    if (before < contact && t >= contact) {
      this.effect('shatter', e.position, e.spec.color, 1.14)
      this.effect('hit', plate, 0xffffff, 1.12, axis)
      this.notify({ type: 'hit', enemy: e, amount: 1, combo: ++this.state.combo, heavy: true })
    }
    if (before < 1.43 && t >= 1.43) this.effect('rift', e.position, e.spec.color, 1.25)
    if (f.phase >= 1) {
      e.hp = 0
      this.notify({ type: 'defeat', enemy: e, xp: e.spec.xp })
      this.prune()
      this.state.hero = { action: null, actionPhase: 0 }
      this.state.active = false
    }
  }

  raiseShield(e: Fighter) {
    e.shield = 1
    this.notify({ type: 'shield', enemy: e })
    this.effect('shield', e.position, e.spec.color)
  }

  step(dt: number, input: CombatInput) {
    if (!(dt > 0) || !Number.isFinite(dt) || this.actionGuard) return
    this.actionGuard = true
    try {
      this.previous.copy(this.player)
      this.player.copy(this.motion.pos).y += 1.05
      if (this.firstStep || this.previous.distanceToSquared(this.player) > 25 * 25) {
        if (!this.firstStep) {
          // A region jump breaks aim, casting and grapple ownership. An earned
          // takedown still pays out without steering back across the map.
          const final = this.state.finisher
          if (final) {
            const e = final.enemy as Fighter
            e.hp = 0
            this.notify({ type: 'defeat', enemy: e, xp: e.spec.xp })
            this.prune()
          }
          this.shots.length = 0
          this.preferred = null
          this.setTarget(null)
          this.pilot.reset(this.state, input)
        }
        this.previous.copy(this.player)
        for (const e of this.enemies) e.sightTimer = 0
        this.firstStep = false
      }
      // Bounded timestep for slow display frames. Normal caller uses fixed updates.
      const duration = clamp(dt, 0, .2)
      const steps = Math.ceil(duration * 60)
      const h = duration / steps
      for (let i = 0; i < steps; i++) {
        this.tick(h, input)
        if (i === 0) this.previous.copy(this.player)
      }
      // Report only after object iteration is complete. Mission callbacks may clear
      // an encounter, teleport, or create another encounter synchronously.
      const delivery = this.events.splice(0)
      for (const event of delivery) this.onEvent(event)
    } finally {
      this.actionGuard = false
    }
  }

  private tick(dt: number, input: CombatInput) {
    this.time += dt
    this.nextCast = Math.max(0, this.nextCast - dt)
    this.state.warning = null
    if (this.state.finisher) {
      this.finish(dt)
      return
    }
    if (!input.alive) {
      this.shots.length = 0
      this.pilot.reset(this.state)
      this.setTarget(null)
      this.state.active = false
      this.state.hero.action = 'down'
      this.state.hero.actionPhase = 1
      for (const e of this.enemies) {
        e.echo=e.collisionWindow=0
        if (e.engaged) e.enter('patrol')
        e.engaged = false
      }
      return
    }
    for (const e of this.enemies) {
      e.distance = e.position.distanceTo(this.player)
      e.sightTimer -= dt
      if (e.distance > 120) {
        e.visible = false
        e.sightTimer = 0
      } else if (e.sightTimer <= 0) {
        e.visible = this.clearLine(this.player, e.position)
        e.sightTimer = e.distance < 10 ? .052 : .09
      }
    }
    this.strikeRange = POWERS.strike.range + (input.level >= 3 && !this.motion.grounded ? 15 : 0)
    this.acquire(input.aim)
    this.pilot.update(this, dt, input)
    if (this.state.finisher) return
    for (const e of this.enemies) {
      if (e.hp > 0 && (e.distance < 340 || e.engaged)) tickFighter(this, e, dt, input)
      if (this.state.finisher) return
    }
    tickProjectiles(this, dt, input)
    this.prune()
    if (!this.target) this.acquire(input.aim)
    this.state.active = !!this.action || !!this.shots.length || this.enemies.some(e => e.engaged)
  }
}
