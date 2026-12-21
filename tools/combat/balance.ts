/** Headless balance scenarios. Run with npx tsx tools/combat/balance.ts. */
import { Arena } from '../../src/combat/arena'
import { Motion } from '../../src/motion'
import type { CombatInput, EnemyKind } from '../../src/combat/types'
import { Vector3 } from 'three'

const ground = { floor: () => 0, query: () => [], water: () => false }
const hz = 120
const aim = new Vector3(0, 0, -1)
const move = new Vector3()
const dt = 1 / hz
for (const kind of ['sentry', 'switchback', 'murmuration', 'tempest', 'doom'] as EnemyKind[]) {
  for (const style of ['idle', 'punch', 'powers', 'dodge']) {
    let attacks = 0, hits = 0, hp = 100, dodges = 0, xp = 0, combo = 0
    const input: CombatInput = { strike: style !== 'idle', snare: style === 'powers' || style === 'dodge',
      surge: style === 'powers' || style === 'dodge',
      aim, level: kind === 'doom' ? 5 : kind === 'sentry' ? 1 : 2, energy: 65, alive: true }
    const motion = new Motion(ground)
    const arena = new Arena(motion, ground, e => {
      if (e.type === 'hit') { hits++; combo = Math.max(combo, e.combo) }
      if (e.type === 'damage') hp -= e.amount
      if (e.type === 'energy') input.energy = Math.min(100, Math.max(0, input.energy + e.delta))
      if (e.type === 'fire') attacks++
      if (e.type === 'perfect') dodges++
      if (e.type === 'defeat') xp += e.xp
    })
    arena.spawn({ id: kind, kind, position: new Vector3(0, 8, -27), level: input.level })
    let n = 0
    for (; n < hz * 90 && hp > 0 && arena.enemies.length > 0; n++) {
      const evade = style === 'dodge' && (arena.state.warning?.seconds ?? 5) < .17 && motion.evadeCooldown <= 0
      motion.update(dt, { move, forward: aim, evade })
      arena.step(dt, input)
      if (!Number.isFinite(motion.pos.x + motion.pos.y + motion.pos.z)) throw Error('invalid motion')
    }
    console.log(kind.padEnd(12), style.padEnd(8), {
      seconds: +(n / hz).toFixed(2), hp, hits, combo, attacks, dodges, xp, remaining: arena.enemies[0]?.hp ?? 0,
    })
  }
}
