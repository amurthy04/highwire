import * as THREE from 'three'
import type { Quality } from '../environment'
import { ARBOR_COUNT, arborGeometry } from './arbor'
import { arborMaterial, arborDepth, CanopyView, distantArbors } from './arborLight'
import { cellDist2, type RoadCell } from './network'
import type { Tree } from './planting'
import type { Paving } from './paving'
import { clamp, distanceSq } from './math'
import type { ContactShadows } from './shadows'

interface TreeBlock { bounds:THREE.Box3; trees:Tree[] }
const byDistance=(a:Tree,b:Tree)=>a.distance-b.distance

// In linear light, multiplied by the scanned green leaf. Stagger the
// loss of chlorophyll through olive and straw before the copper reds.
const foliageTints=[
  new THREE.Color(.55,.64,.93),new THREE.Color(.71,.76,.83),
  new THREE.Color(.91,.81,.66),new THREE.Color(1.29,.75,.54),
  new THREE.Color(1.46,.44,.39),new THREE.Color(1.24,.24,.32),
]
function tint(out:THREE.Color,t:Tree) {
  const h=t.hue
  if(t.profile===4)out.setRGB(.43+.16*h,.67+.08*h,.94)
  else if(h<.41)out.lerpColors(foliageTints[0],foliageTints[1],h/.41)
  else if(h<.72)out.lerpColors(foliageTints[1],foliageTints[2],(h-.41)/.31)
  else if(h<.84)out.lerpColors(foliageTints[2],foliageTints[3],(h-.72)/.12)
  else if(h<.95)out.lerpColors(foliageTints[3],foliageTints[4],(h-.84)/.11)
  else out.lerpColors(foliageTints[4],foliageTints[5],(h-.95)/.05)
  return out.multiplyScalar(t.value)
}

export class Foliage {
  readonly ready:Promise<void>
  private trees=new Map<RoadCell,TreeBlock[]>()
  private readonly view=new CanopyView()
  get brush(){return this.view.branches.brush}
  private material:THREE.MeshLambertMaterial
  private bark:THREE.Texture
  private depth:THREE.MeshDepthMaterial
  private band=new Map<Tree,1|2>()
  private rings=Array.from({length:48},()=>[] as Tree[])
  private distant:THREE.MeshLambertMaterial
  private groups:THREE.InstancedMesh[]=[]
  private remote:THREE.InstancedMesh
  private frame:THREE.InstancedBufferAttribute
  private choice:Tree[]=[]
  private contacts:Tree[]=[]
  private contactLevels:Float32Array
  private frustum=new THREE.Frustum()
  private sphere=new THREE.Sphere(new THREE.Vector3(),18)
  private m=new THREE.Matrix4()
  private color=new THREE.Color()
  private previous=new THREE.Vector3(Infinity,Infinity,Infinity)
  private rotation=new THREE.Quaternion()
  private refresh=0
  private maxNear:number
  private maxMid:number
  private maxFar:number
  private radius:number
  private shadeRange2:number
  constructor(scene:THREE.Scene,private quality:Quality,clock:{value:number},private paving?:Pick<Paving,'height'>) {
    const loader=new THREE.TextureLoader()
    const pending: Promise<void>[]=[]
    const map=(file:string)=>{
      let tex!:THREE.Texture
      pending.push(new Promise<void>(resolve=>{
        tex=loader.load('/street/'+file+'.webp',()=>resolve(),undefined,()=>resolve())
      }))
      tex.flipY=false
      if(file!=='cambium')tex.colorSpace=THREE.SRGBColorSpace
      if(file==='sprigs'&&quality!=='low')tex.anisotropy=2
      return tex
    }
    const sprigs=map('sprigs')
    this.distant=distantArbors(map('arbors'),clock,this.view)
    this.bark=map('cambium')
    this.material=arborMaterial(sprigs,this.bark,clock,this.view)
    this.depth=arborDepth(sprigs,clock,this.view)
    this.ready=Promise.all(pending).then(()=>undefined)
    const low=quality==='low', high=quality==='high'
    this.maxNear=low?4:high?34:16
    this.maxMid=low?20:high?180:84
    this.maxFar=low?1900:high?8700:4850
    this.radius=low?418:high?1110:795
    this.shadeRange2=(low?76:high?245:168)**2
    this.contactLevels=new Float32Array(this.maxNear+this.maxMid)
    const batch=(geo:THREE.BufferGeometry,material:THREE.MeshLambertMaterial,max:number,name:string,shadow:boolean)=>{
      const mesh=new THREE.InstancedMesh(geo,material,max)
      mesh.userData.firstFlight=material===this.material && !this.groups.length
      mesh.setColorAt(0,this.color)
      mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage)
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      mesh.frustumCulled=false
      mesh.visible=false
      mesh.receiveShadow=material!==this.distant
      mesh.castShadow=shadow
      if(shadow)mesh.customDepthMaterial=this.depth
      mesh.name=name
      scene.add(mesh)
      return mesh
    }
    for(let i=0;i<2*ARBOR_COUNT;i++) {
      const mid=i>=ARBOR_COUNT
      const forks=mid?undefined:this.view.branches.profiles[i]
      this.groups.push(batch(arborGeometry(i%ARBOR_COUNT,mid,forks),this.material,
        mid?this.maxMid:this.maxNear,'City trees '+i,!low&&!mid))
    }
    const farGeo=new THREE.PlaneGeometry(12,12)
    this.frame=new THREE.InstancedBufferAttribute(new Float32Array(this.maxFar),1)
    this.frame.setUsage(THREE.DynamicDrawUsage)
    farGeo.setAttribute('treeProfile',this.frame)
    this.remote=batch(farGeo,this.distant,this.maxFar,'Distant canopy',false)
  }
  add(cell:RoadCell,trees:Tree[]) {
    // Dense woodland tiles have thousands of stems. Reject whole blocks
    // before testing individual crowns, including the camera-motion margin.
    const n=trees.length>1000?8:trees.length>200?4:1
    const blocks:TreeBlock[]=[]
    for(const t of trees){
      const ix=clamp(Math.floor(((t.x-cell.x)/512+.5)*n),0,n-1)
      const iz=clamp(Math.floor(((t.z-cell.z)/512+.5)*n),0,n-1)
      const block=blocks[iz*n+ix]??={bounds:new THREE.Box3(),trees:[]}
      const y=t.y+t.size*5,reach=t.size*8+39
      block.bounds.expandByPoint(this.sphere.center.set(t.x-reach,y-reach,t.z-reach))
      block.bounds.expandByPoint(this.sphere.center.set(t.x+reach,y+reach,t.z+reach))
      block.trees.push(t)
    }
    this.trees.set(cell,blocks.filter(Boolean))
    this.refresh=0
  }
  remove(cell:RoadCell) {
    this.trees.delete(cell)
    this.refresh=0
  }

  private refreshVisible(camera:THREE.PerspectiveCamera) {
    const p=camera.position
    this.previous.copy(p)
    this.rotation.copy(camera.quaternion)
    this.choice.length=0
    this.contacts.length=0
    this.frustum.setFromProjectionMatrix(this.m.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    const max=this.radius**2
    const low=this.quality==='low',high=this.quality==='high'
    const near=(low?30:high?65:48)**2,mid=(low?72:high?189:131)**2
    const ringScale=this.rings.length/max
    for(const ring of this.rings)ring.length=0
    for(const [cell,blocks] of this.trees) {
      if(cellDist2(cell,p.x,p.z)>max)continue
      for(const block of blocks){
        if(!this.frustum.intersectsBox(block.bounds))continue
        for(const t of block.trees) {
          const y=t.y+t.size*5
          const d2=distanceSq(t.x,t.z,p.x,p.z)+(p.y-y)**2
          // Compact planting is below a few pixels out here. Preserve the
          // distant tree allowance for the full-size avenue and forest canopy.
          if(d2>max || (t.size<.3 && d2>170**2)) continue
          this.sphere.center.set(t.x,y,t.z)
          this.sphere.radius=t.size*8+Math.min(39,12+d2*.00022)
          if(!this.frustum.intersectsSphere(this.sphere)) continue
          // Rank by apparent size. Preserve the previous tier through a
          // crossover band to stop neighbouring crowns swapping LOD at rest.
          const scale=clamp(t.size,.32,1.35)
          const score=d2/(scale*scale)
          const previous=score*.83<mid?this.band.get(t):undefined
          t.distance=score*(previous===1?.83:previous===2?.92:1)
          if(t.distance<mid)this.choice.push(t)
          else this.rings[Math.min(this.rings.length-1,Math.floor(t.distance*ringScale))].push(t)
        }
      }
    }
    this.band.clear()
    this.choice.sort(byDistance)
    // Far trees share a draw. Their internal order is immaterial. Only
    // sort the ring that can straddle the visible instance budget.
    const limit=this.maxFar+this.maxNear+this.maxMid
    for(const ring of this.rings){
      if(this.choice.length>=limit)break
      if(this.choice.length+ring.length>this.maxFar)ring.sort(byDistance)
      for(const t of ring)this.choice.push(t)
    }
    for(const group of this.groups)group.count=0
    this.remote.count=0
    let close=0, partly=0
    for(const t of this.choice) {
      let mesh:THREE.InstancedMesh
      const size=t.size
      const best=t.distance<near && close<this.maxNear
      if(best || (t.distance<mid && partly<this.maxMid)){
        this.band.set(t,best?1:2)
        if(best) close++
        else partly++
        mesh=this.groups[t.profile+(best?0:ARBOR_COUNT)]
        this.m.makeRotationY(t.turn).multiplyScalar(size)
        this.m.elements[15]=1
        this.m.setPosition(t.x,t.y,t.z)
      } else {
        mesh=this.remote
        if(mesh.count>=this.maxFar) break
        this.m.makeScale(size,size,size)
        this.m.setPosition(t.x,t.y+size*5,t.z)
        // The low half of each profile interval encodes its yaw without
        // rounding up to the adjacent species during Float32 transfer.
        this.frame.setX(mesh.count,t.profile+t.turn/(4*Math.PI))
      }
      // Carry ambient contact up into an aerial view, even when the
      // nearest visible treetops now use the atlas. Keep the same cap.
      if(this.contacts.length<this.contactLevels.length&&
        distanceSq(t.x,t.z,p.x,p.z)+(t.y-p.y)**2<this.shadeRange2){
        // Resolve the grade only at refresh time. A blanket sidewalk
        // offset would draw a floating dark band across the lower trunk
        // on grass. Ornamental roots were sunk into the soil at planting.
        const base=t.y+(size<.3?3.45*size:-.02)
        this.contactLevels[this.contacts.length]=this.paving?.height(t.x,t.z,base)??base
        this.contacts.push(t)
      }
      mesh.setColorAt(mesh.count,tint(this.color,t))
      mesh.setMatrixAt(mesh.count++,this.m)
    }
    for (const m of [...this.groups,this.remote]) {
      m.visible=m.count>0
      if(!m.visible)continue
      for (const attr of [m.instanceColor!,m.instanceMatrix]) {
        attr.clearUpdateRanges()
        attr.addUpdateRange(0,m.count*attr.itemSize)
        attr.needsUpdate=true
      }
    }
    if(this.remote.count){
      this.frame.clearUpdateRanges()
      this.frame.addUpdateRange(0,this.remote.count)
      this.frame.needsUpdate=true
    }
  }
  update(dt:number,camera:THREE.PerspectiveCamera,shadows:ContactShadows,feet?:THREE.Vector3) {
    this.view.update(camera.position,feet)
    if ((this.refresh-=dt)<=0 || camera.position.distanceToSquared(this.previous)>55 ||
      Math.abs(camera.quaternion.dot(this.rotation))<.998) {
      this.refreshVisible(camera)
      this.refresh=.29
    }
    this.view.branches.update(dt,feet,this.contacts)
    const p=camera.position
    for(let i=0;i<this.contacts.length;i++) {
      const t=this.contacts[i],y=this.contactLevels[i]
      const reach=t.size*(t.profile===4?3.15:t.profile===2?3.07:4.12)
      const d2=distanceSq(t.x,t.z,p.x,p.z)+(t.y-p.y)**2
      const opacity=.46*clamp((1-d2/this.shadeRange2)*2.5)
      shadows.add(t.x,y,t.z,t.turn,reach,reach*.93,opacity)
      if(t.size>.3 && t.distance<34**2)
        shadows.add(t.x,y,t.z,t.turn,.75*t.size,.69*t.size,.58)
    }
  }
  dispose() {
    this.trees.clear()
    this.band.clear()
    this.rings.length=this.contacts.length=this.choice.length=0
    for(const m of [...this.groups,this.remote]) {
      m.removeFromParent()
      m.geometry.dispose()
      m.dispose()
    }
    this.depth.dispose()
    this.view.branches.dispose()
    this.bark.dispose()
    for(const m of [this.material,this.distant]) {
      m.map?.dispose()
      m.dispose()
    }
  }
}
