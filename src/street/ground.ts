import type {Coast} from '../coast'
import * as THREE from 'three'
import { DISTANT_SIZE, type GeoTile } from '../geo/types'
import type { Quality } from '../environment'
import { coastAt, terrain, TERRAIN_STEP } from '../terrain'
import { metroImageTiles, stateImageTiles } from './imageTiles'
import { localTiles, coverTiles } from './coverTiles'
import { StreetTextures } from './materials'
import { distanceSq } from './math'
import { urbanFactor } from './network'
import { Paving } from './paving'
import { FrontageLayer } from './frontageLayer'

const SPAN = DISTANT_SIZE
const SMALL = 16384
interface Patch {
  mesh: THREE.Mesh<THREE.BufferGeometry,THREE.MeshLambertMaterial>
  x: number
  z: number
  key: string
  refs: number
  region: THREE.Vector4
  photo: { value: THREE.Texture }
  mapped: { value: boolean }
  low: string
  high?: string
}
interface Bitmap {
  image?: THREE.Texture
  refs: number
  touched: number
}
const highResolution = new Map<string,Patch>()
/** Borrow the currently active 2 m NAIP patch for roof shading. The caller
 * does not own a texture lease. Recheck on each draw as the camera travels. */
export function streetPhoto(x:number,z:number):Pick<Patch,'photo'|'region'>|undefined {
  return highResolution.get(Math.floor(x/SPAN)+'_'+Math.floor(z/SPAN))
}

/** A shared topographic grid. Both data LODs lease the same geometry so they
 * cannot fight for depth when a detail patch arrives over its distant parent. */
export class Ground {
  readonly paving=new Paving()
  private readonly approaches:FrontageLayer
  private patches = new Map<string,Patch>()
  private cache = new Map<string,Bitmap>()
  private fallback = new THREE.DataTexture(new Uint8Array([103,110,81,255]),1,1)
  private activeLoads = 0
  private refresh = 0
  private clock = 0
  private loader = new THREE.TextureLoader()
  private closed = false
  constructor(private scene: THREE.Scene, private maps: StreetTextures, private quality: Quality) {
    this.approaches=new FrontageLayer(scene,maps.asphalt,quality,this.paving)
    this.fallback.needsUpdate = true
  }

  private lease(key: string) {
    if (!key) return
    const item = this.cache.get(key)
    if (item) item.refs++
    else this.cache.set(key,{refs:1,touched:this.clock})
  }
  private release(key?: string) {
    if (!key) return
    const item = this.cache.get(key)
    if (item) { item.refs--; item.touched = this.clock }
  }

  add(tile: GeoTile) {
    this.approaches.change(tile,true)
    const tx = Math.floor(tile.tx * tile.size / SPAN)
    const tz = Math.floor(tile.tz * tile.size / SPAN)
    const key = tx+'_'+tz
    const current = this.patches.get(key)
    if (current) {
      current.refs++
      if (tile.lod === 'distant') current.region.w = urbanFactor(tile)
      return
    }
    const x = tx*SPAN, z = tz*SPAN
    const sx = Math.floor(x / SMALL), sz = Math.floor(z / SMALL)
    const id = sx+'_'+sz
    const low = stateImageTiles.has(id) ? 'state/' + id : coverTiles.has(id)?'cover/'+id:''
    this.lease(low)
    const photo = {value:this.fallback as THREE.Texture}
    const mapped = {value:true}
    const region = new THREE.Vector4(sx*SMALL,sz*SMALL,1/SMALL,urbanFactor(tile))
    const material = this.maps.ground(photo,region,mapped)
    const mesh = new THREE.Mesh(terrainGeometry(x,z),material)
    mesh.name = 'Topographic surface ' + key
    mesh.renderOrder = -20
    mesh.receiveShadow = true
    this.patches.set(key,{mesh,x,z,key,refs:1,region,photo,mapped,low})
    this.scene.add(mesh)
    if(tile.lod==='detail')this.schedule(low)
    this.refresh = 0
  }
  remove(tile: GeoTile) {
    this.approaches.change(tile,false)
    const tx = Math.floor(tile.tx * tile.size / SPAN)
    const tz = Math.floor(tile.tz * tile.size / SPAN)
    const key = tx + '_' + tz
    const patch = this.patches.get(key)
    if (!patch || --patch.refs > 0) return
    this.patches.delete(key)
    this.drop(patch)
  }
  private drop(patch: Patch) {
    if(highResolution.get(patch.key)===patch)highResolution.delete(patch.key)
    patch.mesh.removeFromParent()
    patch.mesh.geometry.dispose()
    patch.mesh.material.dispose()
    this.release(patch.low)
    this.release(patch.high)
  }
  private schedule(key: string) {
    if (!key || this.activeLoads >= 3) return
    const item = this.cache.get(key)
    if (!item || item.image) return
    this.activeLoads++
    item.image = this.loader.load('/street/air/'+key+'.webp', tex => {
      this.activeLoads--
      if (this.closed || !this.cache.has(key)) tex.dispose()
      this.refresh = 0
    }, undefined, () => { this.activeLoads--; this.refresh=0 })
    item.image.flipY = false
    item.image.anisotropy = 2
  }
  update(dt: number,p: THREE.Vector3) {
    this.approaches.update(p)
    this.clock += dt
    if ((this.refresh -= dt) > 0) return
    this.refresh = .35
    const near = Array.from(this.patches.values())
    near.sort((a,b) => distanceSq(p.x,p.z, a.x+SPAN/2,a.z+SPAN/2)-distanceSq(p.x,p.z,b.x+SPAN/2,b.z+SPAN/2))
    const limit = this.quality === 'low' ? 4 : this.quality === 'medium' ? 8 : 12
    for(let j=0; j<near.length; j++) {
      const patch=near[j]
      const {x,z,key,low,region,photo} = patch
      if (j < limit && (metroImageTiles.has(key)||localTiles.has(key))) {
        if (!patch.high) {
          patch.high = (metroImageTiles.has(key)?'metro/':'local/')+key
          this.lease(patch.high)
        }
      } else if (patch.high) {
        this.release(patch.high)
        patch.high = undefined
      }
      this.schedule(low)
      if (patch.high) this.schedule(patch.high)
      const high = patch.high && this.cache.get(patch.high)?.image
      const src = this.cache.get(low)?.image
      if (high && high.image) {
        photo.value = high
        patch.mapped.value=patch.high!.startsWith('local/')
        region.set(x,z,1/SPAN,region.w)
        if(patch.high?.startsWith('metro/'))highResolution.set(key,patch)
      } else {
        highResolution.delete(key)
        photo.value = src?.image ? src : this.fallback
        patch.mapped.value=!src?.image||low.startsWith('cover/')
        region.set(Math.floor(x/SMALL)*SMALL, Math.floor(z/SMALL)*SMALL, 1/SMALL,region.w)
      }
    }
    for (const [key,item] of this.cache) {
      if (!item.refs && (this.clock - item.touched > 3 || this.cache.size > limit + 9)) {
        item.image?.dispose()
        this.cache.delete(key)
      }
    }
  }
  dispose() {
    this.closed = true
    this.approaches.dispose()
    for (const patch of this.patches.values()) this.drop(patch)
    this.patches.clear()
    for (const item of this.cache.values()) item.image?.dispose()
    this.cache.clear()
    this.fallback.dispose()
  }
}

function terrainGeometry(x0: number,z0: number) {
  const count=SPAN/TERRAIN_STEP, n = count + 1
  const positions = new Float32Array(n * n * 3)
  const indices = new Uint16Array(count*count*6)
  let offset=0
  for(let j=0; j<n; j++) for(let i=0; i<n; i++) {
    const x=x0 + i*TERRAIN_STEP, z=z0+j*TERRAIN_STEP
    const a=j*n+i, b=a+1, c=a+n, d=c+1
    positions[a*3]=x
    positions[a*3+1]=terrain(x,z)-.018
    positions[a*3+2]=z
    if (i<count && j<count) {
      indices[offset++]=a; indices[offset++]=c; indices[offset++]=b
      indices[offset++]=b; indices[offset++]=c; indices[offset++]=d
    }
  }
  const coast=coastAt(x0,z0)
  if(coast)return cutCoast(x0,z0,positions,indices,coast)
  const geom = new THREE.BufferGeometry()
  geom.setAttribute('position',new THREE.BufferAttribute(positions,3))
  geom.setAttribute('uv',new THREE.BufferAttribute(new Uint8Array(n*n*2),2))
  geom.setIndex(new THREE.BufferAttribute(indices,1))
  geom.computeVertexNormals()
  return geom
}

/** Preserve the sloped land portions and replace only the sea bed.
 * The submerged backstop covers sub-metre simplification differences
 * between the detailed and the distant shoreline polygons. */
function cutCoast(x0:number,z0:number,grid:Float32Array,faces:Uint16Array,coast:Coast) {
  const positions=Array.from(grid)
  const indices:number[]=[]
  const base=positions.length/3
  for(let i=0;i<grid.length;i+=3)positions.push(grid[i],-.08,grid[i+2])
  for(let i=0;i<faces.length;i+=3){
    const off=coast.wet[i/3]?base:0
    indices.push(faces[i]+off,faces[i+1]+off,faces[i+2]+off)
  }
  const dry=coast.dry
  for(let i=0;i<dry.length;i+=2){
    const x=x0+dry[i]/16,z=z0+dry[i+1]/16
    indices.push(positions.length/3)
    positions.push(x,terrain(x,z)-.018,z)
  }
  const quay=new Array(positions.length/3*2).fill(0)
  const wall=coast.walls
  for(let i=0;i<wall.length;i+=4){
    const x=x0+wall[i]/16,z=z0+wall[i+1]/16
    const u=x0+wall[i+2]/16,v=z0+wall[i+3]/16
    const top=terrain(x,z)-.018,end=terrain(u,v)-.018
    if(top<.14&&end<.14)continue
    const horiz=Math.abs(x-u)>Math.abs(z-v)
    const a=horiz?x:z,b=horiz?u:v
    // Independent normals on either side face the river on both banks.
    for(let side=0;side<2;side++){
      const n=positions.length/3
      positions.push(x,top,z,u,end,v,x,-.08,z,u,-.08,v)
      quay.push(a,.001,b,.001,a,top+.081,b,end+.081)
      if(side)indices.push(n,n+1,n+2,n+1,n+3,n+2)
      else indices.push(n,n+2,n+1,n+1,n+2,n+3)
    }
  }
  const mesh=new THREE.BufferGeometry()
  mesh.setAttribute('position',new THREE.Float32BufferAttribute(positions,3))
  mesh.setAttribute('uv',new THREE.Float32BufferAttribute(quay,2))
  mesh.setIndex(indices)
  mesh.computeVertexNormals()
  return mesh
}
