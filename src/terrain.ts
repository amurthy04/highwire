import { loadCoast,type Coast } from './coast'
import type { GeoTile } from './geo/types'

/**
 * Samples the real elevation grid in exactly the planes drawn by the ground mesh.
 * 16 km files overlap by 1 km to cover overhanging geometry, including roof parts.
 */
export const TERRAIN_STEP = 64
const S = TERRAIN_STEP
const W = 256, PAD = 16, SIDE = W + 2*PAD + 1, SIZE = W*S
interface HeightPatch { x: number; z: number; data: Int16Array; coast?:Map<number,Coast> }
const patches = new Map<number,HeightPatch>()
const pending = new Map<number,Promise<void>>()
const key = (x:number,z:number) => x + z*65536
let manifest: Promise<Set<string>>|undefined

export function decodeHeight(data:ArrayBuffer) {
  if (data.byteLength !== SIDE*SIDE*2) throw new Error('Truncated elevation patch')
  const field=new Int16Array(data)
  for(let i=0;i<field.length;i+=SIDE) {
    for(let j=i+1;j<i+SIDE;j++) field[j]+=field[j-1]
  }
  return field
}
async function request(x:number,z:number) {
  const name=x+'_'+z
  manifest ??= fetch('/elevation/index.json').then(async r=>{
    if(!r.ok) throw new Error('Elevation catalog unavailable')
    return new Set<string>(await r.json())
  }).catch(error => { manifest=undefined; throw error })
  if (!(await manifest).has(name)) return
  const [r,coast]=await Promise.all([fetch('/elevation/'+name+'.ewt'),loadCoast(x,z)])
  if (!r.ok || !r.body) throw new Error('Elevation data unavailable for '+name)
  const data=decodeHeight(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
  patches.set(key(x,z), {x:x*W-PAD, z:z*W-PAD, data,coast})
  if (patches.size>40) patches.delete(patches.keys().next().value!)
}
export function loadTerrain(x:number,z:number) {
  const tx=Math.floor(x/SIZE), tz=Math.floor(z/SIZE), id=key(tx,tz)
  const found=patches.get(id)
  if(found) {
    patches.delete(id)
    patches.set(id,found)
    return Promise.resolve()
  }
  if (!pending.has(id)) {
    pending.set(id, request(tx,tz).finally(()=>pending.delete(id)))
  }
  return pending.get(id)!
}
export function coastAt(x:number,z:number){
  const tx=Math.floor(x/SIZE),tz=Math.floor(z/SIZE)
  const patch=patches.get(key(tx,tz))
  if(!patch?.coast)return
  const sub=SIZE/8
  return patch.coast.get(Math.floor(x/sub)-tx*8+8*(Math.floor(z/sub)-tz*8))
}
export function waterDatum(x:number,z:number){
  return coastAt(x,z)?.sea(x,z)?0:terrain(x,z)
}
export function terrain(x:number,z:number):number {
  const sx=x/S, sz=z/S, ix=Math.floor(sx), iz=Math.floor(sz)
  let patch=patches.get(key(Math.floor(ix/W),Math.floor(iz/W)))
  if (!patch) {
    for(const p of patches.values()) {
      if(ix>=p.x && iz>=p.z && ix<p.x+SIDE-1 && iz<p.z+SIDE-1) { patch=p;break }
    }
    if(!patch) return 0
  }
  const i=ix-patch.x+(iz-patch.z)*SIDE
  const fx=sx-ix, fz=sz-iz, h=patch.data
  return fx+fz<=1 ?
    (h[i]*(1-fx-fz)+h[i+1]*fx+h[i+SIDE]*fz)*.125 :
    (h[i+SIDE+1]*(fx+fz-1)+h[i+1]*(1-fz)+h[i+SIDE]*(1-fx))*.125
}

export function elevateTile(tile:GeoTile):GeoTile {
  // Preserve the underlying source in the loader's cache so crossing cells twice
  // never adds terrain elevation more than once.
  const ridges=new Map<number,number>()
  const buildings=tile.buildings.map(b=>{
    const p=b.points, end=b.holes?.length ? b.holes[0]*2 : p.length
    let x=0,z=0,minGround=Infinity,maxGround=-Infinity
    for(let i=0;i<end;i+=2) {
      x+=p[i]; z+=p[i+1]
      const h=terrain(p[i],p[i+1])
      minGround=Math.min(minGround,h)
      maxGround=Math.max(maxGround,h)
    }
    const ground=(b.roofY?ridges.get(b.id):undefined)??terrain(x*2/end,z*2/end)
    if(b.roofY)ridges.set(b.id,ground)
    const height=Math.max(ground+b.height,maxGround+Math.min(1.5,b.height))
    return {...b,ground,minGround,base:ground+b.base,height,roofY:b.roofY?.map(y=>y+ground)}
  })
  return {...tile,buildings}
}

type Triangle = (ax:number,az:number,ay:number,bx:number,bz:number,by:number,cx:number,cz:number,cy:number)=>void
const EPS=1e-7
// Reusable polygon storage for a binary space partition of the input triangle.
const stack: number[][]=[]
function scratch(i:number) {
  const p=stack[i]??(stack[i]=[])
  p.length=0
  return p
}
function clip(p:number[], emit:Triangle, depth:number):void {
  if(p.length<6) return
  let x0=Infinity, z0=Infinity, x1=-Infinity, z1=-Infinity, a0=Infinity,a1=-Infinity
  for(let i=0;i<p.length;i+=2) {
    const x=p[i],z=p[i+1]
    x0=Math.min(x0,x); x1=Math.max(x1,x)
    z0=Math.min(z0,z); z1=Math.max(z1,z)
    a0=Math.min(a0,x+z); a1=Math.max(a1,x+z)
  }
  const dx=Math.floor((x0+EPS)/S), dz=Math.floor((z0+EPS)/S)
  let nx=0,nz=0, threshold=0
  if(x1>(dx+1)*S+EPS) {
    nx=1
    threshold=Math.floor((dx+1+Math.floor((x1-EPS)/S))/2)*S
  } else if(z1>(dz+1)*S+EPS) {
    nz=1
    threshold=Math.floor((dz+1+Math.floor((z1-EPS)/S))/2)*S
  } else if(a0<(dx+dz+1)*S-EPS && a1>(dx+dz+1)*S+EPS) {
    nx=nz=1
    threshold=(dx+dz+1)*S
  } else {
    const ax=p[0],az=p[1],ay=terrain(ax,az)
    let bx=p[2],bz=p[3],by=terrain(bx,bz)
    for(let i=4;i<p.length;i+=2) {
      const cx=p[i],cz=p[i+1],cy=terrain(cx,cz)
      if(Math.abs((bx-ax)*(cz-az)-(bz-az)*(cx-ax))>EPS)
        emit(ax,az,ay,bx,bz,by,cx,cz,cy)
      bx=cx; bz=cz; by=cy
    }
    return
  }
  const left=scratch(depth*2+1), right=scratch(depth*2+2)
  let ax=p[p.length-2],az=p[p.length-1],da=ax*nx+az*nz-threshold
  for(let i=0;i<p.length;i+=2) {
    const bx=p[i],bz=p[i+1],db=bx*nx+bz*nz-threshold
    if((da>EPS && db< -EPS) || (da< -EPS && db>EPS)) {
      const t=da/(da-db), x=ax+(bx-ax)*t,z=az+(bz-az)*t
      left.push(x,z)
      right.push(x,z)
    }
    if(db<=EPS) left.push(bx,bz)
    if(db>= -EPS) right.push(bx,bz)
    ax=bx; az=bz; da=db
  }
  clip(left,emit,depth+1)
  clip(right,emit,depth+1)
}
/** Split projected decals exactly on every crease of the topographic surface. */
export function clipTerrainTriangle(ax:number,az:number,bx:number,bz:number,cx:number,cz:number,emit:Triangle) {
  const p=scratch(0)
  p.push(ax,az,bx,bz,cx,cz)
  clip(p,emit,0)
}
