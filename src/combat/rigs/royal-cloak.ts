import { DynamicDrawUsage, Float32BufferAttribute, Mesh, Quaternion, Vector3 } from 'three'
import type { Object3D } from 'three'
import { Forge, cloth, shade } from './forge'
import type { Fighter } from '../actors'
import type { Rig } from './skeleton'
import { clamp } from '../actors'
import { drapeNormals } from './cloth-normals'

const COLS = 42, ROWS = 30
const W = COLS + 1
const STEP = 1 / 90

/** Position-based woven cloak with pinned shoulders, stretch and shear constraints. */
export function mountCloak(rig: Rig, parent: Object3D, hips:Object3D,
    limbs:{s:number,arm:Mesh,elbow:Mesh,leg:Mesh,knee:Mesh}[]) {
  const clothBase = { ...cloth(0x143d30), grain: 3 }
  const trim = { ...cloth(0x294938), grain: 3 }
  const forge = new Forge()
  forge.grid(COLS, ROWS, (u, v) => {
    const x = u * 2 - 1
    const gathers = Math.cos(x * 17 + Math.sin(v * 2.9) * .55 + .72*Math.sin(6*x+3*v))
    return [
      x * (.327 + .47*v**.8) + .055*Math.sin(v*4.5)*v,
      .4 - 1.736*v - .037*x*x + .121*x*x*v + .019*Math.cos(x*12)*v,
      -.197 + .079*x*x - .354*v - .191*v**3 + (.022+v*.066)*gathers + .023*v*Math.sin(29*x-v*4.6),
    ]
  }, (u, v, i, j) => {
    const edge = i === 1 || i === COLS - 1 || j === ROWS - 1
    const ao = .75 + .22 * Math.cos((u * 2 - 1) * 17) + .12 * Math.sin(v * Math.PI)
    return shade(edge ? trim : clothBase, ao)
  })
  const g = forge.build()
  const mesh = new Mesh(g, rig.finish.material)
  mesh.name = 'Emerald mantle'
  mesh.castShadow = mesh.receiveShadow = true
  mesh.frustumCulled = false
  parent.add(mesh)
  rig.dynamic.push(g)
  const pos = g.getAttribute('position') as Float32BufferAttribute
  pos.setUsage(DynamicDrawUsage)
  const normals=drapeNormals(g)
  const data = pos.array as Float32Array
  const rest = data.slice()
  const old = rest.slice()
  const uv = new Float32Array(pos.count * 2)
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = (i % W) / COLS * 1.64
    uv[i * 2 + 1] = Math.floor(i / W) / ROWS * 1.9
  }
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  const links: number[] = []
  const link = (a: number, b: number, stiffness: number) => {
    const i = a * 3, j = b * 3
    const length = Math.hypot(rest[i] - rest[j], rest[i + 1] - rest[j + 1], rest[i + 2] - rest[j + 2])
    links.push(i, j, length, stiffness)
  }
  for (let y = 0; y <= ROWS; y++) for (let x = 0; x <= COLS; x++) {
    const i = x + W * y
    if (x < COLS) link(i, i + 1, y===ROWS?.92:.72)
    // The doubled selvedge resists sharp, isolated kinks while still
    // bending around the broader travelling folds.
    if (x < COLS-1) link(i, i+2, y>=ROWS-1?.59:.19)
    if (y < ROWS) link(i, i + W, .82)
    if (y < ROWS && x < COLS) {
      link(i, i + W + 1, .29)
      link(i + 1, i + W, .29)
    }
    if (y < ROWS - 1) link(i, i + W * 2, .46)
  }
  const edges = new Float32Array(links)
  let remainder = 0, lastYaw = rig.fighter.yaw, time = rig.fighter.elapsed
  const relative = new Vector3(), previous=new Vector3(), impulse=new Vector3()
  const local=new Quaternion(), up=new Vector3()
  let initialized=false

  // Upper arms and bracers follow the current articulated pose within the
  // torso frame. Contact is resolved after projection to keep pleats behind
  // the plates, including the recoil after a two-handed attack.
  const capsules=limbs.map(()=>({shoulder:new Vector3(),elbow:new Vector3(),wrist:new Vector3(),
    hip:new Vector3(),knee:new Vector3(),heel:new Vector3()}))
  function legPoint(p:Vector3,s:number) {
    p.x*=s
    p.applyQuaternion(hips.quaternion).add(hips.position).sub(parent.position).applyQuaternion(local)
  }
  function armor() {
    local.copy(parent.quaternion).invert()
    up.copy(Y).applyQuaternion(local)
    for(let i=0;i<limbs.length;i++) {
      const {arm,elbow,s,leg,knee}=limbs[i]
      const c=capsules[i]
      c.shoulder.copy(arm.position)
      c.elbow.copy(elbow.position).applyQuaternion(arm.quaternion).add(arm.position)
      c.wrist.set(0,-.348,0).applyQuaternion(elbow.quaternion).applyQuaternion(arm.quaternion).add(c.elbow)
      c.shoulder.x*=s
      c.elbow.x*=s
      c.wrist.x*=s
      c.hip.copy(leg.position)
      c.knee.copy(knee.position).applyQuaternion(leg.quaternion).add(leg.position)
      c.heel.set(0,-.565,-.046).applyQuaternion(knee.quaternion).applyQuaternion(leg.quaternion).add(c.knee)
      legPoint(c.hip,s)
      legPoint(c.knee,s)
      legPoint(c.heel,s)
    }
  }
  function contact(a:Vector3,b:Vector3,r:number) {
    const dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z
    const inv=1/Math.max(1e-6,dx*dx+dy*dy+dz*dz)
    const left=Math.min(a.x,b.x)-r,right=Math.max(a.x,b.x)+r,low=Math.min(a.y,b.y)-r
    const high=Math.max(a.y,b.y)+r,back=Math.min(a.z,b.z)-r
    for(let i=W*3;i<data.length;i+=3){
      const x=data[i],y=data[i+1],z=data[i+2]
      if(x<left||x>right||y<low||y>high||z<back)continue
      const t=Math.min(1,Math.max(0,((x-a.x)*dx+(y-a.y)*dy+(z-a.z)*dz)*inv))
      const u=x-a.x-t*dx,v=y-a.y-t*dy,w=z-a.z-t*dz
      const gap=r*r-u*u-v*v
      if(gap>0 && (w>=0 || gap>w*w)) {
        const bound=a.z+t*dz-Math.sqrt(gap)
        data[i+2]=bound
        old[i+2]=Math.min(bound,old[i+2])
      }
    }
  }
  function solve() {
    // Paired constraints preserve length along both fabric axes and allow folding.
    for (let k = 0; k < edges.length; k += 4) {
      const a = edges[k], b = edges[k + 1]
      if (b < W * 3) continue
      const x = data[b] - data[a], y = data[b + 1] - data[a + 1], z = data[b + 2] - data[a + 2]
      const length = Math.sqrt(x * x + y * y + z * z)
      const fixed = a < W * 3
      const w = (1 - edges[k + 2] / Math.max(length, .0001)) * edges[k + 3] * (fixed ? 1 : .5)
      if (!fixed) {
        data[a] += w * x
        data[a + 1] += w * y
        data[a + 2] += w * z
      }
      data[b] -= w * x
      data[b + 1] -= w * y
      data[b + 2] -= w * z
    }
  }

  return (e: Fighter, dt: number) => {
    const turn = e.yaw - lastYaw
    const rate = Math.max(-4, Math.min(4, Math.atan2(Math.sin(turn), Math.cos(turn)) / Math.max(.01, dt)))
    lastYaw = e.yaw
    remainder += Math.min(dt, .055)
    if (remainder < STEP) return
    armor()
    // Acceleration changes the motion of the hem even at zero relative
    // airspeed. Work in the torso frame to avoid large map coordinates.
    relative.copy(e.velocity).add(e.push)
    impulse.subVectors(relative,previous).multiplyScalar(initialized?1/remainder:0)
    previous.copy(relative)
    initialized=true
    impulse.clampLength(0,33).applyAxisAngle(Y,-e.yaw).applyQuaternion(local)
    relative.clampLength(0,20).applyAxisAngle(Y,-e.yaw).applyQuaternion(local)
    const floor=Math.min(-e.spec.lift,e.minY-e.spec.lift-e.position.y)-parent.position.y+.014
    const lift=5.61+Math.sin(time*2.17)*1.47+3.6*e.charge+.36*Math.max(0,relative.z)
    const lateral=rate*3.6-relative.x*.71-impulse.x*.32
    const drag=-2.44-Math.max(-1.9,relative.z*.74)-impulse.z*.34
    while (remainder >= STEP) {
      remainder -= STEP
      time += STEP
      for (let p = W; p < pos.count; p++) {
        const i = p * 3
        const v = Math.floor(p / W) / ROWS
        const x = data[i], y = data[i + 1], z = data[i + 2]
        const flutter = Math.sin(6.3*x+3.36*time-4.2*v)
        const wake = Math.sin(3*x-4.08*time+7.3*v)*(.58+e.charge*.69)
        const windX=(lateral+flutter*2.2+wake*4.5)*v-9.81*up.x
        const windY=-9.81*up.y+(lift-relative.y*.36-impulse.y*.32+wake*2.55)*v
        const windZ=(drag+flutter*3.44+wake*2.69)*v-9.81*up.z
        const tether=61-42*v
        data[i] = x + (x - old[i]) * .957 + ((rest[i] - x) * tether + windX) * STEP ** 2
        data[i + 1] = y + (y - old[i + 1]) * .957 + ((rest[i + 1] - y) * tether + windY) * STEP ** 2
        data[i + 2] = Math.min(-.198 - .12 * v + Math.min(.155, x ** 2 * 1.17),
          z + (z - old[i + 2]) * .957 + ((rest[i + 2] - z) * tether + windZ) * STEP ** 2)
        old[i] = x
        old[i + 1] = y
        old[i + 2] = z
      }
      solve()
      solve()
      for(const c of capsules){
        contact(c.shoulder,c.elbow,.151)
        contact(c.elbow,c.wrist,.125)
        contact(c.hip,c.knee,.137)
        contact(c.knee,c.heel,.132)
      }
      if(floor> -1.76)for(let i=W*3;i<data.length;i+=3) {
        const distance=data[i]*up.x+data[i+1]*up.y+data[i+2]*up.z
        const offset=clamp(floor-distance,0,.26)
        if(offset>0){
          data[i]+=offset*up.x
          data[i+1]+=offset*up.y
          data[i+2]+=offset*up.z
          old[i]=data[i]
          old[i+1]=data[i+1]
          old[i+2]=data[i+2]
        }
      }
    }
    pos.needsUpdate = true
    normals()
  }
}
const Y = new Vector3(0, 1, 0)
