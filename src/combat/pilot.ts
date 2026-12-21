import { POWERS } from './types'
import type { CombatInput, CombatState } from './types'
import type { Arena } from './arena'
import type { Action, Fighter } from './actors'
import { clamp, v3 } from './actors'
import type { HeroAction } from '../hero/types'
import { CHAIN, STRIKES, type Strike } from './strikes'

type Button = keyof typeof POWERS
const BUTTONS: Button[] = ['strike', 'snare', 'surge']
const WEB = 0xdaeeff

/** Input buffering, airborne target approach, and contact windows. */
export class HeroPilot {
  action: Action | null = null
  private readonly buffered = { strike: 0, snare: 0, surge: 0 }
  private readonly held = { strike: false, snare: false, surge: false }
  private chain = 0
  private chainLife = 0
  private guard = 0
  private perfectLock = 0
  private injury = 0

  reset(state: CombatState, held?: CombatInput) {
    this.action = null
    for (const key of BUTTONS) {
      this.buffered[key] = 0
      this.held[key] = held?.[key] ?? false
    }
    this.chain = this.chainLife = this.guard = this.perfectLock = this.injury = 0
    state.snareCooldown = state.surgeCooldown = state.combo = state.comboTime = state.counterTime = 0
    state.hero.action = null
    state.hero.aim = undefined
    state.hero.contact = undefined
    state.hero.actionPhase = 0
  }

  /** Called when a threatening attack crosses the hero's dodge window. */
  perfect(arena: Arena, e: Fighter, input: CombatInput) {
    if (this.perfectLock > 0 || e.hp <= 0) return
    this.perfectLock = .65
    this.guard = Math.max(this.guard, .54)
    arena.state.counterTime = 1.65
    arena.notify({ type: 'perfect' })
    arena.notify({ type: 'energy', delta: 16 })
    arena.effect('perfect', arena.player, 0x7eeaff, 1.1)
    if (input.level >= 3 && e.distance < POWERS.snare.range && e.visible) {
      arena.effect('snare', arena.player, 0x80eaff, .85, e.position)
      arena.strike(e, 14, v3(0, 3, 0), .22, true)
    }
  }

  hurt(arena: Arena, e: Fighter, input: CombatInput, amount: number) {
    const { motion, state } = arena
    if (motion.invulnerable && motion.evadeAge < .28) {
      this.perfect(arena, e, input)
      return
    }
    if (this.guard > 0 || motion.invulnerable || !input.alive || e.hp <= 0) return
    this.guard = .79
    this.injury = .26
    state.combo = state.comboTime = this.chainLife = 0
    this.action = null
    const knock = v3().subVectors(arena.player, e.position)
    knock.y = 0
    knock.normalize().multiplyScalar(e.kind === 'sentry' ? 4 : 9)
    knock.y = 3
    motion.impulse(knock, false)
    arena.notify({ type: 'damage', amount, enemy: e })
    arena.effect('hurt', arena.player, 0xff664e, 1)
  }

  update(arena: Arena, dt: number, input: CombatInput) {
    const { state, motion } = arena
    const pose = state.hero
    this.guard -= dt
    this.perfectLock -= dt
    this.injury -= dt
    this.chainLife -= dt
    state.counterTime = Math.max(0, state.counterTime - dt)
    state.comboTime = Math.max(0, state.comboTime - dt)
    state.snareCooldown = Math.max(0, state.snareCooldown - dt)
    state.surgeCooldown = Math.max(0, state.surgeCooldown - dt)
    if (state.comboTime <= 0) state.combo = 0
    if (this.chainLife <= 0) this.chain = 0
    for (const key of BUTTONS) {
      this.buffered[key] = input[key] && !this.held[key] ? .32 : Math.max(0, this.buffered[key] - dt)
      this.held[key] = input[key]
    }
    pose.action = null
    pose.actionPhase = 0
    pose.aim = undefined
    pose.contact = undefined
    if (motion.mode === 'evade') {
      this.action = null
      // The travel rig supplies the actual roll animation.
      return
    }
    if (this.injury > 0) {
      pose.action = 'hurt'
      pose.actionPhase = 1 - this.injury / .26
      return
    }

    if (!this.action) this.begin(arena, input)
    const a = this.action
    if (!a) return
    a.age += dt
    const phase = (a.age - a.travel) / a.duration
    const target = a.target
    const melee = a.kind !== 'snare' && a.kind !== 'surge'
    if (target && target.distance > POWERS.snare.range + 6) {
      this.action = null
      return
    }
    if (target && target.hp > 0) {
      a.aim.subVectors(target.position, arena.player)
      if (melee) a.aim.y -= .237
      a.aim.normalize()
      if (melee) {
        // Chase the contact with swept velocity so walls and roofs can
        // still stop the approach.
        const outward = v3(-a.aim.x, 0, -a.aim.z)
        if (outward.lengthSq() < .001) outward.copy(motion.forward).negate()
        outward.normalize()
        const spec = STRIKES[a.kind as Strike]
        const point = a.contact ??= v3()
        // The upper casing sits behind the sentry's protruding lens.
        const inset = target.kind === 'sentry' && a.finisher ? .045 : 0
        point.copy(target.position).addScaledVector(outward, target.surface - inset)
        point.y += spec.surfaceY + (target.kind === 'doom' ? .087 : 0)
        const rebound = clamp((phase - .48) / .31)
        const space = a.kind === 'kick' ? .115 : a.finisher ? .43 : .19
        const desired = point.clone().addScaledVector(outward, spec.reach + space * rebound)
        desired.y += 1.05 - spec.height
        if (a.finisher) desired.y += clamp(.4 - phase) * 1.42
        else desired.y += rebound * (a.kind === 'uppercut' ? .21 : a.kind === 'punchL' ? .096 : -.128)
        const time = phase < .4 ? Math.max(dt, (.4 - phase) * a.duration) : .083
        const velocity = desired.sub(arena.player).multiplyScalar(clamp(a.age / .031, .4, 1) / time)
          .add(target.velocity).addScaledVector(target.push, 1 - .56 * rebound)
        if (target.compression > 0) velocity.multiplyScalar(clamp(1 - target.compression / dt))
        velocity.clampLength(0, a.counter ? 86 : 72)
        motion.combatControl(Math.max(.018, dt * 1.45), velocity, a.aim)
      } else {
        motion.face(a.aim, .09)
      }
    }
    if (a.kind === 'surge') {
      const damp = motion.vel.clone().multiplyScalar(Math.exp(-9 * dt))
      motion.combatControl(Math.max(.018, dt * 1.45), damp, a.aim)
    }
    pose.action = phase < 0 ? 'snare' : a.kind
    pose.actionPhase = phase < 0 ? .29 + .37 * a.age / Math.max(.105, a.travel) : clamp(phase)
    pose.aim = a.aim
    pose.contact = a.contact
    if (!a.hit && phase >= .4) {
      a.hit = true
      this.contact(arena, input, a)
    }
    if (phase >= 1) this.action = null
  }

  private begin(arena: Arena, input: CombatInput) {
    const { state, motion } = arena
    let target = arena.target
    const pressed = (key: Button) => this.buffered[key] > 0 || this.held[key]
    const counter = state.counterTime > 0
    let kind: HeroAction
    let duration: number
    let travel = 0
    let finisher = false
    let carry = 0

    if (pressed('surge') && state.surgeCooldown <= 0 && input.energy >= POWERS.surge.cost &&
        arena.enemies.some(e => e.visible && e.distance <= POWERS.surge.range)) {
      kind = 'surge'
      duration = .72
      this.buffered.surge = 0
      arena.notify({ type: 'energy', delta: -POWERS.surge.cost })
      state.surgeCooldown = POWERS.surge.cooldown
      this.guard = Math.max(this.guard, input.level >= 4 ? 2 : .47)
    } else if (pressed('snare') && state.snareCooldown <= 0 && input.energy >= POWERS.snare.cost && target) {
      kind = 'snare'
      duration = .42
      this.buffered.snare = 0
      arena.notify({ type: 'energy', delta: -POWERS.snare.cost })
      state.snareCooldown = POWERS.snare.cooldown
    } else if (pressed('strike') && (state.canStrike || this.buffered.strike > 0)) {
      if (!state.canStrike) target = null
      const plunge = motion.mode === 'dive' && motion.vel.y < -12
      // Sample closing velocity once, before the web-assisted approach can
      // contribute any speed. A running combo cannot finance its next launch.
      if(target&&!motion.grounded&&this.chainLife<=0&&target.distance>3.5) {
        const toward=v3().subVectors(target.position,arena.player).normalize()
        const closing=motion.vel.dot(toward)
        carry=clamp((closing-14)/24)
      }
      kind = plunge ? 'slam' : counter || carry>.22 ? 'kick' : CHAIN[this.chain]
      finisher = kind === 'slam'
      this.buffered.strike = 0
      duration = STRIKES[kind].time
      if (target) {
        // Reserve acceleration and the first physics slice, which runs
        // before this controller sets velocity. A departing opponent can
        // use the remaining speed between cruise and the hard limit.
        travel = Math.max(0, (target.distance - target.surface - .72) / (counter ? 74 : 60) + .026 - duration * .4)
        this.chainLife = travel + duration + .85
        this.chain = finisher ? 0 : (this.chain + 1) % CHAIN.length
        if (counter) {
          state.counterTime = 0
          this.guard = Math.max(this.guard, travel + duration)
          arena.notify({ type: 'counter' })
        }
      }
      arena.notify({ type: 'swing' })
    } else return

    this.action = { kind, target, age: 0, duration, travel, counter, finisher, carry, hit: false, aim: input.aim.clone() }
  }

  private contact(arena: Arena, input: CombatInput, a: Action) {
    const e = a.target
    const power = 1 + Math.min(10, Math.max(0, input.level - 1)) * .058
    if (a.kind === 'surge') {
      arena.effect('surge', arena.player, 0x55d5ff, 1)
      arena.notify({ type: 'surge' })
      for (const other of arena.enemies) {
        if (other.hp <= 0 || other.distance > POWERS.surge.range || !arena.clearLine(arena.player, other.position)) continue
        const push = v3().subVectors(other.position, arena.player).normalize().multiplyScalar(16)
        push.y += 5
        arena.strike(other, 40 * power, push, 1.2, true, true)
      }
      return
    }
    if (!e || e.hp <= 0 || !arena.clearLine(arena.player, e.position)) return
    if (a.kind === 'snare') {
      arena.notify({ type: 'snare' })
      const bind = (f: Fighter, multiplier: number) => {
        f.web = f.kind === 'sentry' ? 2.8 : 1.95
        const pull = v3().subVectors(arena.player, f.position).normalize().multiplyScalar(Math.min(21, f.distance * 1.3))
        arena.strike(f, 14 * power * multiplier, pull, f.web, false, true)
      }
      bind(e, 1)
      if (input.level >= 2) {
        const next = arena.enemies.filter(f => f !== e && f.hp > 0 && f.position.distanceTo(e.position) <= 14 &&
          arena.clearLine(e.position, f.position)).sort((x, y) => x.position.distanceTo(e.position) - y.position.distanceTo(e.position))[0]
        if (next) {
          arena.effect('snare', e.position, WEB, 1, next.position)
          bind(next, .85)
        }
      }
      return
    }
    const spec = STRIKES[a.kind as Strike]
    const point = a.contact
    if (!point) return
    const reach = Math.hypot(point.x - arena.player.x, point.z - arena.player.z)
    if (Math.hypot(reach - spec.reach, point.y - arena.player.y + 1.05 - spec.height) > .205) return
    const damage = (spec.damage + 13*a.carry) * power * (a.counter ? 2.55 : 1)
    const push = a.aim.clone().multiplyScalar((a.finisher ? 13 : a.counter ? 11 : 2.5)+16*a.carry)
    if(a.carry>.22) arena.effect('wind',e.position,0xb3e6ff,.64+.4*a.carry,a.aim)
    if (a.kind === 'uppercut') push.y = 12
    if (a.finisher) push.y = -18
    const stagger = a.counter ? .95 : a.finisher && e.kind === 'sentry' ? .8 : 0
    const blocked = e.shield > 0
    const heavy = a.finisher || a.counter || a.carry > .22 || a.kind === 'uppercut'
    arena.strike(e, damage, push, stagger, heavy, a.counter, point)
    if (e.hp > 0 && !arena.state.finisher) {
      // The breastplate drives the shoulders back nearly 10 cm. Delay
      // that larger flinch until the glove has compressed against it.
      const brace = e.kind === 'doom' && !blocked ? .024 : 0
      e.compression = (heavy ? .031 : .021) + brace
      e.recoilPeak = e.recoil
      arena.motion.combatControl(.018, v3(), a.aim)
    }
    if (!blocked) arena.notify({ type: 'energy', delta: a.finisher ? 7 : 3 })
    if (a.finisher && input.level >= 5) {
      arena.state.snareCooldown = Math.max(0, arena.state.snareCooldown - .45)
      arena.state.surgeCooldown = Math.max(0, arena.state.surgeCooldown - .8)
    }
  }
}
