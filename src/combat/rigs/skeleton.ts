import { BufferAttribute, BufferGeometry, Group, Mesh, Object3D, Vector3 } from 'three'
import { Forge, ZERO } from './forge'
import type { Point } from './forge'
import { bodyMaterial, materialMap } from './surface'
import type { Fighter } from '../actors'
import type { EnemyKind } from '../types'
import { clamp } from '../actors'

/** Static geometry is shared between instances and encounters. Dynamic fabric is per rig. */
export class RigLibrary {
  readonly parts = new Map<string, BufferGeometry>()
  readonly map = materialMap()
  private readonly loading = new Map<EnemyKind, Promise<void>>()
  private readonly available = new Set<EnemyKind>()
  private disposed = false

  ready(kind: EnemyKind) {
    return this.available.has(kind) || typeof document === 'undefined'
  }

  preload(kind: EnemyKind): Promise<void> {
    if (this.ready(kind)) return Promise.resolve()
    if (!this.loading.has(kind)) {
      const task = this.fetchRig(kind)
        .catch(() => { /* The same authored part builders serve as an offline fallback. */ })
        .finally(() => this.available.add(kind))
      this.loading.set(kind, task)
    }
    return this.loading.get(kind)!
  }

  private async fetchRig(kind: EnemyKind) {
    if (typeof DecompressionStream === 'undefined') return
    const response = await fetch('/combat/' + kind + '.rig')
    if (!response.ok || !response.body || this.disposed) return
    const stream = response.body.pipeThrough(new DecompressionStream('gzip'))
    const bytes = await new Response(stream).arrayBuffer()
    if (this.disposed) return
    const length = new DataView(bytes).getUint32(0, true)
    const json = new TextDecoder().decode(new Uint8Array(bytes, 4, length))
    const records = JSON.parse(json) as [string, number, number][]
    let offset = 4 + Math.ceil(length / 4) * 4
    for (const [key, count, indices] of records) {
      const part = new BufferGeometry()
      for (const name of ['position', 'normal', 'color', 'finish']) {
        const size = name === 'finish' ? 4 : 3
        const data = new Float32Array(bytes, offset, count * size)
        part.setAttribute(name, new BufferAttribute(data, size))
        offset += data.byteLength
      }
      const data = new Uint32Array(bytes, offset, indices)
      part.setIndex(new BufferAttribute(data, 1))
      offset += data.byteLength
      part.computeBoundingSphere()
      this.parts.set(key, part)
    }
  }

  geometry(name: string, build: (b: Forge) => void, deform?: (g: BufferGeometry) => void) {
    let cached = this.parts.get(name)
    if (!cached) {
      const batch = new Forge()
      build(batch)
      cached = batch.build()
      deform?.(cached)
      this.parts.set(name, cached)
    }
    return cached
  }

  dispose() {
    this.disposed = true
    this.parts.forEach(g => g.dispose())
    this.parts.clear()
    this.map.dispose()
  }
}

export type Emitter = {
  /** Local mounting point, e.g. palm, optical sensor, or turbine. */
  node: Object3D
  at: Vector3
  role: 'eye' | 'jet' | 'palm' | 'electric' | 'core' | 'rod'
  radius: number
  color: number
}

export class Rig {
  readonly root = new Group()
  readonly finish
  readonly emitters: Emitter[] = []
  readonly dynamic: BufferGeometry[] = []
  readonly breakable: Mesh[] = []
  animate: (e: Fighter, dt: number) => void = () => {}

  constructor(readonly library: RigLibrary, public fighter: Fighter) {
    this.root.name = fighter.id
    this.finish = bodyMaterial(library.map, fighter.spec.color, fighter.kind==='doom')
  }

  /** Sentries have no deforming parts or animation state outside the fighter. */
  reuseSentry(fighter: Fighter) {
    if (this.fighter.kind !== 'sentry' || fighter.kind !== 'sentry') throw Error('Expected a sentry rig')
    this.fighter = fighter
    this.root.name = fighter.id
  }

  node(parent: Object3D, position: Point = ZERO, mirror = false) {
    const node = new Group()
    parent.add(node)
    node.position.set(...position)
    if (mirror) node.scale.x = -1
    return node
  }

  part(parent: Object3D, name: string, position: Point, build: (b: Forge) => void,
       deform?: (g: BufferGeometry) => void) {
    const key = this.fighter.kind + '/' + name
    const geom = this.library.geometry(key, build, deform)
    const mesh = new Mesh(geom, this.finish.material)
    mesh.position.set(...position)
    mesh.name = key
    mesh.castShadow = mesh.receiveShadow = true
    parent.add(mesh)
    return mesh
  }

  emitter(node: Object3D, position: Point, role: Emitter['role'], radius: number, color = this.fighter.spec.color) {
    const socket = this.node(node, position)
    this.emitters.push({ node: socket, at: new Vector3(), role, radius, color })
    return socket
  }

  update(dt: number) {
    const e = this.fighter
    const t = e.elapsed
    const attack = e.behavior === 'attack' ? clamp(1 - e.age * 2) : 0
    this.finish.state.set(t, e.recoil, Math.max(e.charge * .8, attack, e.shield * .24))
    this.finish.impact.addVectors(e.position,e.impactOffset)
    this.root.position.copy(e.position)
    this.root.rotation.set(0, e.yaw, 0)
    this.animate(e, dt)
    this.root.updateMatrixWorld(true)
    let n = 0
    const lights = this.finish.lights
    lights[0].w = lights[1].w = 0
    for (const socket of this.emitters) {
      const p = socket.at.setFromMatrixPosition(socket.node.matrixWorld)
      const bright = socket.role === 'palm' || socket.role === 'core' || socket.role === 'rod'
      if (bright && n < 2) {
        const r = socket.radius
        const scale = e.kind === 'doom' ? .22 + .61 * e.charge : .53
        const power = scale * (.13 + e.charge * .38 + e.shield * .046 + .02 * Math.cos(t * 14))
        lights[n++].set(p.x, p.y, p.z, power * Math.min(1, r * 6.9))
      }
    }
  }

  dispose() {
    this.root.removeFromParent()
    this.dynamic.forEach(g => g.dispose())
    this.finish.material.dispose()
  }
}
