export const TAU = 2 * Math.PI
export const clamp = (n: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, n))
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
export function smooth(a: number, b: number, n: number) {
  const t = clamp((n - a) / (b - a))
  return t * t * (3 - 2 * t)
}
export function approachAngle(from: number, to: number, step: number) {
  const d = to - from
  return from + Math.atan2(Math.sin(d), Math.cos(d)) * step
}
export function hash(seed: number) {
  seed = Math.imul(seed ^ seed >>> 16, 0x7feb352d)
  seed = Math.imul(seed ^ seed >>> 15, 0x846ca68b)
  return (seed ^ seed >>> 16) >>> 0
}
export const random = (seed: number) => hash(seed) / 4294967296
export const key2 = (x: number, z: number) => hash(Math.imul(x, 0x76a32d3b) ^ Math.imul(z, 0x395348a1))
export function rng(seed: number) {
  return () => random(seed = (seed + 0x9e3779b9) | 0)
}
export function distanceSq(px: number, pz: number, x: number, z: number) {
  return (px - x) ** 2 + (pz - z) ** 2
}
export function segmentSq(x: number, z: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax, dz = bz - az
  const f = clamp(((x - ax) * dx + (z - az) * dz) / Math.max(.000001, dx * dx + dz * dz))
  return distanceSq(x, z, ax + f * dx, az + f * dz)
}
export function inPolygon(x: number, z: number, points: number[], holes?: number[]) {
  let inside = false
  let start = 0, h = 0
  while (start < points.length) {
    const end = holes && h < holes.length ? holes[h++] * 2 : points.length
    for (let i = start, j = end - 2; i < end; j = i, i += 2) {
      const zi = points[i+1], zj = points[j+1]
      if ((zi > z) !== (zj > z) && x < (points[j] - points[i]) * (z - zi) / (zj - zi) + points[i]) {
        inside = !inside
      }
    }
    start = end
  }
  return inside
}
