import {lightGloves} from './illumination'
import type { Scene } from 'three'
import type { MotionController, MotionWorld } from '../motion/types'
import { Arena } from './arena'
import { BUILDERS, Rig, RigLibrary } from './rigs'
import { Barrier } from './shield'
import { Effects } from './effects'
import { breakSentry } from './wreck'
import type { CombatSink, EnemyKind, Wrist } from './types'
import { Fighter } from './actors'

export * from './types'

/** Step after Motion.update. Render after Hero.update so silk begins at the live wrists. */
export class Combat extends Arena {
  private readonly library = new RigLibrary()
  private readonly rigs = new Map<Fighter, Rig>()
  // Preserve the shared shader program and VAOs after the final drone falls.
  // Only the fixed mechanical rigs can be rebound without resetting a cloth simulation.
  private readonly parked: Rig[] = []
  private readonly debris: ReturnType<typeof breakSentry>[] = []
  private readonly barriers = new Map<Fighter, Barrier>()
  private readonly effects: Effects
  private disposed = false

  constructor(private readonly scene: Scene, motion: MotionController, world: MotionWorld, onEvent?: CombatSink) {
    super(motion, world, onEvent)
    this.effects = new Effects(scene)
    this.onEffect = effect => this.effects.emit(effect)
  }

  /** Optional early loading before fast travel or a scripted encounter. */
  preload(kind: EnemyKind) {
    return this.library.preload(kind)
  }

  // Prepare an actual mesh for the renderer while the loading card is up.
  // This rig never enters the arena or participates in combat simulation.
  async prepareFirstFlight(draw:()=>Promise<void>) {
    const position=this.scene.position.clone()
    const rig=new Rig(this.library,new Fighter({kind:'sentry',position,id:'preload'},position))
    BUILDERS.sentry(rig)
    rig.root.traverse(node=>{node.frustumCulled=false})
    this.scene.add(rig.root)
    try{await draw()}finally{
      rig.root.traverse(node=>{node.frustumCulled=true})
      this.park(rig)
    }
  }

  render(dt: number, wrist?: Wrist) {
    if (this.disposed) return
    this.settle(dt)
    lightGloves()
    for (const e of this.rigs.keys()) {
      if (e.hp <= 0 || !this.enemies.includes(e) || e.distance > 340) this.release(e)
    }
    for (const e of this.enemies) {
      if (e.distance > 1250) continue
      if (!this.library.ready(e.kind)) {
        void this.preload(e.kind)
        continue
      }
      let rig = this.rigs.get(e)
      if (!rig) {
        if (e.distance > 240) continue
        if (e.kind === 'sentry') rig = this.parked.pop()
        if (rig) rig.reuseSentry(e)
        else {
          rig = new Rig(this.library, e)
          BUILDERS[e.kind](rig)
        }
        this.rigs.set(e, rig)
        if (e.kind === 'doom') this.barriers.set(e, new Barrier(rig.root))
        this.scene.add(rig.root)
      }
      rig.root.visible = e.distance < (e.kind === 'sentry' ? 156 : 240)
      if (!rig.root.visible) continue
      rig.update(dt)
      if(e.kind==='doom')lightGloves(rig)
      this.barriers.get(e)?.update(e)
    }
    this.effects.draw(dt, this, this.rigs.values(), wrist)
  }

  private release(e: Fighter, keepWreckage = true) {
    this.barriers.get(e)?.dispose()
    this.barriers.delete(e)
    const rig = this.rigs.get(e)
    this.rigs.delete(e)
    if (!rig) return
    if (keepWreckage && e.destroyed && e.kind === 'sentry' && rig.root.visible && this.debris.length < 4) {
      this.debris.push(breakSentry(rig,this.world))
    } else this.park(rig)
  }

  private settle(dt: number, now = false) {
    for (let i=this.debris.length-1; i>=0; i--) {
      const d=this.debris[i]
      if (!now && d.step(dt)) continue
      d.reset()
      this.park(d.rig)
      this.debris.splice(i,1)
    }
  }

  private park(rig: Rig) {
    if (rig.fighter.kind === 'sentry' && this.parked.length < 4) {
      rig.root.removeFromParent()
      this.parked.push(rig)
    } else rig.dispose()
  }

  clear(keepWreckage = false) {
    super.clear()
    lightGloves()
    if (!keepWreckage) this.settle(0,true)
    for (const e of this.rigs.keys()) this.release(e,keepWreckage)
    this.effects.clear(keepWreckage)
  }

  dispose() {
    if (this.disposed) return
    this.clear()
    for (const rig of this.parked) rig.dispose()
    this.parked.length = 0
    this.effects.dispose()
    this.library.dispose()
    this.onEffect = undefined
    this.disposed = true
  }
}
