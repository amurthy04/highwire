/** Bake static part geometry for smooth encounter streaming. Run from the project root. */
import { bakeOcclusion } from './occlusion'
import { writeFile, mkdir } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { Vector3 } from 'three'
import { BUILDERS, Rig, RigLibrary } from '../../src/combat/rigs'
import { Fighter } from '../../src/combat/actors'
import type { EnemyKind } from '../../src/combat/types'

const targets = process.argv.slice(2)
for (const name of targets) {
  if (!Object.hasOwn(BUILDERS, name)) throw new Error('Unrecognized combat rig ' + name)
}
await mkdir('public/combat', { recursive: true })
for (const kind of Object.keys(BUILDERS) as EnemyKind[]) {
  if (targets.length && !targets.includes(kind)) continue
  const library = new RigLibrary()
  const position = new Vector3()
  const rig = new Rig(library, new Fighter({ id: 'prototype', kind, position }, position))
  BUILDERS[kind](rig)
  if(kind === 'doom') bakeOcclusion(rig)
  const metadata: [name: string, vertices: number, indices: number][] = []
  const blocks: Buffer[] = []
  for (const [name, geometry] of library.parts) {
    const count = geometry.getAttribute('position').count
    const index = geometry.getIndex()!
    metadata.push([name, count, index.count])
    for (const key of ['position', 'normal', 'color', 'finish']) {
      const a = geometry.getAttribute(key)
      if (a.count !== count || !(a.array instanceof Float32Array)) throw new Error('Invalid part ' + name)
      blocks.push(Buffer.from(a.array.buffer, a.array.byteOffset, a.array.byteLength))
    }
    blocks.push(Buffer.from(new Uint32Array(index.array).buffer))
  }
  const header = Buffer.from(JSON.stringify(metadata))
  const prefix = Buffer.alloc(4 + Math.ceil(header.byteLength / 4) * 4)
  prefix.writeUint32LE(header.byteLength)
  header.copy(prefix, 4)
  const bytes = gzipSync(Buffer.concat([prefix, ...blocks]), { level: 9 })
  await writeFile('public/combat/' + kind + '.rig', bytes)
  console.log(kind, library.parts.size, 'parts', Math.round(bytes.length / 1024), 'KiB')
  rig.dispose()
  library.dispose()
}
