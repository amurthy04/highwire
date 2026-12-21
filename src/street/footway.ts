import * as T from 'three'
import { terrain } from '../terrain'
import type { Quality } from '../environment'
import { crossingCenters, RAMP_DEPTH, RAMP_DROP } from './crossings'
import { distanceSq, random, rng } from './math'
import { along, cellDist2, scratchPoint, type RoadCell } from './network'
import type { Tree } from './planting'
import { walkMaterial } from './walkMaterial'

export const WARNING=0,VAULT=1,AIR=2,VALVE=3,TREE=4,SCATTER=5
export interface Inset {
  x:number;z:number; yaw:number; kind:number; style:number
  a:number;b:number; distance:number
}
const offset=.404

/** Flush inserts do not create obstacles in the pedestrian graph. The same
 * intersection distances and road widths drive the curb cuts and plates. */
export function pavement(cell:RoadCell,trees:Tree[]){
  const result:Inset[]=[]
  const pt=scratchPoint()
  const occupied=new Map<number,Inset[]>()
  const key=(x:number,z:number)=>x*1048576+z
  function add(kind:number,x:number,z:number,yaw:number,a:number,b:number,style:number){
    const i=Math.floor(x/3),j=Math.floor(z/3)
    const radius=Math.max(a,b)
    const {barriers}=cell
    if(Math.abs(x-cell.x)>256-radius||Math.abs(z-cell.z)>256-radius)return
    if(barriers.blocked(x,z,false))return
    if(kind!==WARNING&&kind!==TREE&&kind!==SCATTER&&barriers.objectNear(x,z,radius+.048))return
    for(let u=i-1;u<=i+1;u++)for(let v=j-1;v<=j+1;v++){
      const list=occupied.get(key(u,v))
      if(!list)continue
      for(const other of list)if(distanceSq(x,z,other.x,other.z)<(radius+Math.max(other.a,other.b)+.13)**2)return
    }
    const item={kind,x,z,yaw,a,b,style,distance:0}
    const bucket=occupied.get(key(i,j))
    if(bucket)bucket.push(item)
    else occupied.set(key(i,j),[item])
    result.push(item)
  }
  const walks=cell.routes.filter(r=>r.walk>=1.7&&!r.road.bridge&&!r.highway&&r.drive)
  // Recessed gratings surround only real generated trunks. Skip the grass
  // verge, residential gardens and the flared area near crossings.
  for(const r of walks) {
    for(let k=1;k<r.nodes.length;k++){
      const a=r.nodes[k-1],b=r.nodes[k]
      const yaw=Math.atan2(-a.dx,-a.dz)
      for(const at of crossingCenters(a,b,r.curb,r.walk,r.nodes,k-1))for(const s of [-1,1]){
        if(at<-.000001||at>=b.s-a.s-.000001)continue
        along(r,a.s+at,s*(r.curb+offset),pt)
        add(WARNING,pt.x,pt.z,yaw+(s<0?Math.PI:0),.279,.608,random(r.seed+411))
      }
      if(r.urban<.52||r.walk<2.22)continue
      for(const tree of trees) {
        if(tree.size<.41)continue
        const dx=tree.x-a.x,dz=tree.z-a.z
        const t=dx*a.dx+dz*a.dz
        if(t<.77||t>b.s-a.s-.77||Math.min(a.from+t,b.to+b.s-a.s-t)<4.37)continue
        const side=Math.abs(dz*a.dx-dx*a.dz)-r.curb
        if(side<.601||side>r.walk-.65)continue
        add(TREE,tree.x,tree.z,yaw,.564,.704,tree.hue)
      }
    }
  }
  for(const r of walks) {
    const busy=r.urban>.79||r.footfall>.59
    const developed=r.urban>.47
    const rngStep=rng(r.seed^0x7cf916)
    for(const side of [-1,1]){
      // Long, built-up commercial frontages have occasional basement vents
      // set in the outer paving course. Require an actual wall behind each
      // one and leave the street-facing slab available for furniture.
      if(busy&&r.walk>=2.9&&r.curb>5.9&&r.length>25){
        const span=Math.min(53,r.length)
        for(let mid=span*.39;mid<r.length-6;mid+=53){
          const at=.8+1.6*Math.round((mid-.8)/1.6)
          along(r,at,side*(r.curb+r.walk-.67),pt)
          const {x,z,node,dx,dz}=pt
          const p=r.nodes[node],q=r.nodes[node+1]
          if(at-p.s<1.1||q.s-at<1.1||Math.min(p.from+at-p.s,q.to+q.s-at)<5.55)continue
          if(!cell.barriers.blocked(x-dz*side*1.92,z+dx*side*1.92,false))continue
          if(cell.barriers.blocked(x-dz*side*.53,z+dx*side*.53,false))continue
          add(AIR,x,z,Math.atan2(-dx*side,-dz*side),.413,.85,random(r.seed+side+Math.floor(at)))
        }
      }
      const interval=busy?16.1:developed?29.4:57
      const start=3.7+rngStep()*interval*.86
      for(let at=start;at<r.length-1.45;at+=interval*(.81+.55*rngStep())){
        const style=rngStep(),kind=!developed||style<.33?VALVE:VAULT
        const a=kind===VALVE?.239:.49
        const b=kind===VALVE?.232:.689
        if(kind!==VALVE&&r.walk<2.31)continue
        const edge=kind===VALVE?.49:.88+rngStep()*(r.walk-1.71)
        along(r,at,side*(r.curb+edge),pt)
        const {x,z,node,dx,dz}=pt
        const p=r.nodes[node],q=r.nodes[node+1]
        if(Math.min(p.from+at-p.s,q.to+q.s-at)<4.45)continue
        if(at-p.s<b||q.s-at<b)continue
        if(cell.barriers.blocked(x-dz*side*a,z+dx*side*a,false))continue
        if(cell.barriers.blocked(x+dx*b,z+dz*b,false)||cell.barriers.blocked(x-dx*b,z-dz*b,false))continue
        add(kind,x,z,Math.atan2(-dx*side,-dz*side),a,b,rngStep())
      }
      // Small accumulations of dry leaves at the gutter. Choose each verge
      // independently so the two sides of an avenue do not repeat.
      for(let at=2.2+rngStep()*11;at<r.length-1.8;at+=7.7+rngStep()*15.6){
        along(r,at,side*(r.curb+.233),pt)
        const p=r.nodes[pt.node],q=r.nodes[pt.node+1]
        if(Math.min(p.from+at-p.s,q.to+q.s-at)<4.2)continue
        add(SCATTER,pt.x,pt.z,Math.atan2(-pt.dx*side,-pt.dz*side),.213,.582,rngStep())
      }
    }
  }
  return result
}

interface Area { trees:Tree[]; items?:Inset[] }

/** A single instanced draw, bounded by the camera. Construct details lazily
 * when the player first approaches the pavement. Fit each insert to the DEM. */
export class Footway {
  private readonly mesh:T.InstancedMesh
  private readonly cells=new Map<RoadCell,Area>()
  private readonly pick:Inset[]=[]
  private readonly color=new T.Color()
  private readonly sphere=new T.Sphere()
  private readonly mat=new T.Matrix4()
  private readonly xAxis=new T.Vector3()
  private readonly yAxis=new T.Vector3()
  private readonly zAxis=new T.Vector3()
  private readonly limit:number
  constructor(scene:T.Scene,quality:Quality){
    this.limit=quality==='high'?63:43
    this.mesh=new T.InstancedMesh(new T.PlaneGeometry(2,2).rotateX(-Math.PI*.5),walkMaterial(),quality==='high'?96:49)
    const m=this.mesh
    m.name='Sidewalk covers and tactile paving'
    m.setColorAt(0,this.color)
    m.instanceColor!.setUsage(T.DynamicDrawUsage)
    m.instanceMatrix.setUsage(T.DynamicDrawUsage)
    m.frustumCulled=false
    m.castShadow=false
    m.receiveShadow=true
    m.renderOrder=-16
    m.visible=false
    m.count=0
    scene.add(m)
  }
  add(cell:RoadCell,trees:Tree[]){this.cells.set(cell,{trees})}
  remove(cell:RoadCell){this.cells.delete(cell)}
  private fit(item:Inset){
    const {x,z,yaw,a,b,kind,style}=item
    const c=Math.cos(yaw),s=Math.sin(yaw)
    const h=terrain(x,z)
    const slopeX=(terrain(x+c*a,z-s*a)-terrain(x-c*a,z+s*a))*.5
    const slopeZ=(terrain(x+s*b,z+c*b)-terrain(x-s*b,z-c*b))*.5
    const ramp=kind===WARNING?RAMP_DROP:0
    const lift=.124-ramp*(1.-offset/RAMP_DEPTH)
    // Skip folded patches across strong terrain creases. Half a centimetre
    // is enough to avoid surface fighting without elevating the cover.
    if(kind!==WARNING){
      for(const side of [-1,1])for(const end of [-1,1]){
        const y=terrain(x+c*a*side+s*b*end,z-s*a*side+c*b*end)
        if(Math.abs(y-h-side*slopeX-end*slopeZ)>.0048)return
      }
    }
    this.xAxis.set(c*a,slopeX+a*ramp/RAMP_DEPTH,-s*a)
    this.zAxis.set(s*b,slopeZ,c*b)
    this.yAxis.crossVectors(this.zAxis,this.xAxis).normalize()
    this.mat.makeBasis(this.xAxis,this.yAxis,this.zAxis).setPosition(x,h+lift,z)
    this.mesh.setMatrixAt(this.mesh.count,this.mat)
    this.mesh.setColorAt(this.mesh.count++,this.color.setRGB(kind,style,0))
  }
  populate(camera:T.PerspectiveCamera,frustum:T.Frustum) {
    const p=camera.position
    const m=this.mesh
    m.count=0
    this.pick.length=0
    for(const [cell,data] of this.cells){
      const edge=cellDist2(cell,p.x,p.z)
      if(edge>this.limit**2||Math.abs(p.y-terrain(p.x,p.z))>this.limit+22)continue
      data.items??=pavement(cell,data.trees)
      for(const item of data.items){
        const d=distanceSq(item.x,item.z,p.x,p.z)
        const small=item.kind===SCATTER||item.kind===VALVE
        if(d>(small?20:this.limit)**2)continue
        this.sphere.center.set(item.x,terrain(item.x,item.z)+.12,item.z)
        item.distance=d+(this.sphere.center.y-p.y)**2
        if(item.distance>(small?20:this.limit)**2)continue
        this.sphere.radius=2.23
        if(frustum.intersectsSphere(this.sphere))this.pick.push(item)
      }
    }
    this.pick.sort((a,b)=>a.distance-b.distance)
    for(const item of this.pick){
      if(m.count>=m.instanceMatrix.count)break
      this.fit(item)
    }
    m.visible=!!m.count
    if(!m.visible)return
    for(const attr of [m.instanceMatrix,m.instanceColor!]){
      attr.clearUpdateRanges()
      attr.addUpdateRange(0,m.count*attr.itemSize)
      attr.needsUpdate=true
    }
  }
  dispose(){
    this.cells.clear();this.pick.length=0
    this.mesh.removeFromParent()
    this.mesh.geometry.dispose()
    ;(this.mesh.material as T.Material).dispose()
    this.mesh.dispose()
  }
}
