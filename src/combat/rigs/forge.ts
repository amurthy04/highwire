import {
  BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, Euler, ExtrudeGeometry,
  Float32BufferAttribute, Matrix3, Matrix4, Quaternion, Shape, SphereGeometry,
  TorusGeometry, TubeGeometry, Vector3,
} from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

export type Point = [number, number, number]
export type XY = [number, number]
export type Ring = [y: number, width: number, depth: number, x?: number, z?: number]
export interface Finish {
  color: Color
  rough: number
  metal: number
  glow: number
  grain: number
}

export const TAU = 2 * Math.PI
export const HALF = Math.PI / 2
export const ZERO: Point = [0, 0, 0]
const ONE: Point = [1, 1, 1]
const UP = new Vector3(0, 1, 0)
const vec = (p: Point) => new Vector3(...p)
const rotation = (p: Point) => new Quaternion().setFromEuler(new Euler(...p))

export const finish = (color: number, rough = .44, metal = .58, glow = 0, grain = 0): Finish =>
  ({ color: new Color(color), rough, metal, glow, grain })
export const lamp = (c: number, intensity = 2.5) => finish(c, .18, .14, intensity)
export const paint = (c: number, r = .47) => finish(c, r, .28)
export const metal = (c: number, r = .31) => finish(c, r, .81)
export const leather = (c: number, r = .53) => finish(c, r, .07, 0, 1)
export const cloth = (c: number, r = .74) => finish(c, r, .02, 0, 2)
export const shade = (p: Finish, scale: number): Finish => ({ ...p, color: p.color.clone().multiplyScalar(scale) })

export const IRON = metal(0x3b444d, .42)
export const STEEL = metal(0x9faab3)
export const CHROME = metal(0xd6dfe5, .215)
export const TUNGSTEN = metal(0x65717b, .38)
export const BRASS = metal(0xc7954b, .32)
export const BLACK = finish(0x10171c, .62, .11)
export const GAP = finish(0x060b0f, .82, 0)

interface Detail {
  position: Vector3
  normal: Vector3
  color: Finish
}

/** Author surfaces in part space and combine the entire articulated part into one draw. */
export class Forge {
  private readonly position: number[] = []
  private readonly normal: number[] = []
  private readonly color: number[] = []
  private readonly surface: number[] = []
  private readonly index: number[] = []
  private matrix = new Matrix4()
  private normalMatrix = new Matrix3()

  private vertex(p: Vector3, n: Vector3, mat: Finish) {
    const q = p.applyMatrix4(this.matrix)
    const k = n.applyNormalMatrix(this.normalMatrix)
    this.position.push(q.x, q.y, q.z)
    this.normal.push(k.x, k.y, k.z)
    this.color.push(mat.color.r, mat.color.g, mat.color.b)
    this.surface.push(mat.rough, mat.metal, mat.glow, mat.grain)
  }

  private append(geometry: BufferGeometry, mat: Finish, position: Point, quaternion: Quaternion, scale: Point = ONE) {
    const v = geometry.getAttribute('position')
    const n = geometry.getAttribute('normal')
    const ix = geometry.index
    const start = this.position.length / 3
    const matrix = new Matrix4().compose(vec(position), quaternion, vec(scale))
    const normal = new Matrix3().getNormalMatrix(matrix)
    const p = new Vector3(), k = new Vector3()
    for (let i = 0; i < v.count; i++) {
      p.fromBufferAttribute(v, i).applyMatrix4(matrix)
      k.fromBufferAttribute(n, i).applyNormalMatrix(normal)
      this.vertex(p, k, mat)
    }
    for (let i = 0; i < (ix ? ix.count : v.count); i++) this.index.push(start + (ix ? ix.getX(i) : i))
    geometry.dispose()
  }

  /** A temporary local coordinate system. */
  at(position: Point, orientation: Point, make: () => void, scale: Point = ONE) {
    const parent = this.matrix, prev = this.normalMatrix
    this.matrix = parent.clone().multiply(new Matrix4().compose(vec(position), rotation(orientation), vec(scale)))
    this.normalMatrix = new Matrix3().getNormalMatrix(this.matrix)
    const start = this.index.length
    make()
    // Vertices are transformed in advance, so Three cannot infer the winding
    // change of a reflected subassembly from the mesh's model matrix.
    if (scale[0]*scale[1]*scale[2] < 0) {
      for(let i=start; i<this.index.length; i+=3) {
        const temp=this.index[i+1]
        this.index[i+1]=this.index[i+2]
        this.index[i+2]=temp
      }
    }
    this.matrix = parent
    this.normalMatrix = prev
  }

  box(at: Point, size: Point, mat: Finish, bevel = .012, rot: Point = ZERO) {
    const radius = Math.max(.0001, Math.min(...size, bevel * 2) * .495)
    const geom = new RoundedBoxGeometry(...size, 1, radius)
    this.append(geom, mat, at, rotation(rot))
  }

  oval(at: Point, size: Point, mat: Finish, n = 14, rot: Point = ZERO) {
    const geom = new SphereGeometry(1, n, Math.max(5, Math.round(n * .59)))
    this.append(geom, mat, at, rotation(rot), size)
  }

  rod(a: Point, b: Point, radius: number, mat: Finish, segments = 10, topRadius = radius) {
    const delta = vec(b).sub(vec(a))
    const length = delta.length()
    if (length < 1e-7) return
    const quat = new Quaternion().setFromUnitVectors(UP, delta.normalize())
    const center = vec(a).lerp(vec(b), .5).toArray()
    this.append(new CylinderGeometry(topRadius, radius, length, segments), mat, center, quat)
  }

  ring(at: Point, r: number, thickness: number, mat: Finish, count = 24,
       orientation: Point = ZERO, arc = TAU, sides = 6) {
    this.append(new TorusGeometry(r, thickness, sides, count, arc), mat, at, rotation(orientation))
  }

  cable(path: Point[], r: number, mat: Finish, sides = 5, steps = path.length * 2, closed = false) {
    const line = new CatmullRomCurve3(path.map(vec), closed)
    this.append(new TubeGeometry(line, steps, r, sides, closed), mat, ZERO, rotation(ZERO))
  }

  /** A cut plate in the XY plane, with its front face at z. */
  plate(points: XY[], z: number, depth: number, mat: Finish, bevel = .008) {
    const shape = new Shape()
    points.forEach(([x, y], i) => i ? shape.lineTo(x, y) : shape.moveTo(x, y))
    shape.closePath()
    const geom = new ExtrudeGeometry(shape, {
      depth, bevelEnabled: bevel > 0, bevelSegments: 1, bevelSize: bevel, bevelThickness: bevel,
      curveSegments: 1, steps: 1,
    })
    this.append(geom, mat, [0, 0, z - depth - bevel], rotation(ZERO))
  }

  /** Freeform parametric mesh. Optional per-vertex tint gives cavities local AO. */
  grid(cols: number, rows: number, fn: (u: number, v: number, x: number, y: number) => Point,
       mat: Finish | ((u: number, v: number, x: number, y: number) => Finish), closed = false) {
    const start = this.position.length / 3
    const width = closed ? cols : cols + 1
    const points: Detail[] = []
    for (let j = 0; j <= rows; j++) for (let i = 0; i < width; i++) {
      const u = i / cols, v = j / rows
      points.push({
        position: vec(fn(u, v, i, j)), normal: new Vector3(),
        color: typeof mat === 'function' ? mat(u, v, i, j) : mat,
      })
    }
    const triangle = (a: number, b: number, c: number) => {
      const v = points[a].position
      const n = new Vector3().subVectors(points[b].position, v)
        .cross(new Vector3().subVectors(points[c].position, v))
      points[a].normal.add(n)
      points[b].normal.add(n)
      points[c].normal.add(n)
      this.index.push(start + a, start + b, start + c)
    }
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const a = j * width + i, b = j * width + ((i + 1) % width)
      triangle(a, b, a + width)
      triangle(b, b + width, a + width)
    }
    for (const p of points) {
      if (p.normal.lengthSq() < 1e-20) p.normal.set(0, 1, 0)
      this.vertex(p.position, p.normal, p.color)
    }
  }

  /** Tapered, shifted elliptical rings along Y. Radius exponent below 1 squares the profile. */
  loft(profile: Ring[], mat: Finish, cols = 20, exponent = 1, start = 0, arc = TAU) {
    const shape = (d: number) => Math.sign(d) * Math.pow(Math.abs(d), exponent)
    this.grid(cols, profile.length - 1, (u, _, _i, j) => {
      const [y, rx, rz, x = 0, z = 0] = profile[j]
      const a = start + u * arc
      return [x + shape(Math.sin(a)) * rx, y, z + shape(Math.cos(a)) * rz]
    }, mat, arc === TAU)
  }

  build() {
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(this.position, 3))
    g.setAttribute('normal', new Float32BufferAttribute(this.normal, 3))
    g.setAttribute('color', new Float32BufferAttribute(this.color, 3))
    g.setAttribute('finish', new Float32BufferAttribute(this.surface, 4))
    g.setIndex(this.index)
    g.computeBoundingSphere()
    return g
  }
}
