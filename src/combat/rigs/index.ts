import { buildSovereign } from './sovereign'
import { buildSentry } from './sentry'
import { buildSwitchback } from './switchback'
import { buildMurmuration } from './murmuration'
import { buildTempest } from './tempest'
import type { EnemyKind } from '../types'
import type { Rig } from './skeleton'

export const BUILDERS: Record<EnemyKind, (rig: Rig) => void> = {
  doom: buildSovereign,
  sentry: buildSentry,
  switchback: buildSwitchback,
  murmuration: buildMurmuration,
  tempest: buildTempest,
}
export { Rig, RigLibrary } from './skeleton'
