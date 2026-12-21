import { BufferGeometry, Mesh, Vector3 } from 'three'
import type { Object3D } from 'three'
import { bounds } from './spans'
import { armorParts } from './wrap'

type Pin = { a:number, y:number, point:Vector3 }
type Strand = {
  start:Vector3, end:Vector3, width:number, tip:number, opacity:number, delay:number
}

/** The cloth binding, the beveled vambrace and the breastplate have quite
 * different cross sections. Project each patch onto actual triangles once
 * in the part's local space. Only its rigid transform changes during play. */
class Armature {
  private readonly bins = new Map<number,number[]>()
  private readonly positions
  constructor(geometry:BufferGeometry) {
    const index=geometry.index?.array
    const pos=geometry.getAttribute('position')
    this.positions=pos.array
    for(let i=0;i<(index?.length??pos.count);i+=3){
      const a=index?.[i]??i, b=index?.[i+1]??i+1, c=index?.[i+2]??i+2
      const u=pos.getY(a),v=pos.getY(b),w=pos.getY(c)
      const top=Math.floor(Math.max(u,v,w)*120)
      for(let j=Math.floor(Math.min(u,v,w)*120);j<=top;j++){
        let bin=this.bins.get(j)
        if(!bin)this.bins.set(j,bin=[])
        bin.push(a*3,b*3,c*3)
      }
    }
  }
  point(a:number,y:number,offset:number):Pin{
    const x=Math.cos(a),z=Math.sin(a)
    const bin=this.bins.get(Math.floor(y*120))
    const pos=this.positions
    let outer=0
    // Project perpendicular to the radial ray. Signed subtriangle areas
    // supply the barycentric weights on either side of a mirrored piece.
    if(bin)for(let i=0;i<bin.length;i+=3){
      const u=bin[i],v=bin[i+1],w=bin[i+2]
      const ay=pos[u+1]-y,by=pos[v+1]-y,cy=pos[w+1]-y
      if((ay<0&&by<0&&cy<0)||(ay>0&&by>0&&cy>0))continue
      const ax=x*pos[u+2]-z*pos[u],bx=x*pos[v+2]-z*pos[v],cx=x*pos[w+2]-z*pos[w]
      const a=bx*cy-by*cx,b=cx*ay-cy*ax,c=ax*by-ay*bx
      if((a<0||b<0||c<0)&&(a>0||b>0||c>0))continue
      const sum=a+b+c
      if(Math.abs(sum)<1e-12)continue
      const px=a*pos[u]+b*pos[v]+c*pos[w],pz=a*pos[u+2]+b*pos[v+2]+c*pos[w+2]
      outer=Math.max(outer,(x*px+z*pz)/sum)
    }
    return {a,y,point:new Vector3(x*(outer+offset),y,z*(outer+offset))}
  }
}

const surfaces=new WeakMap<BufferGeometry,Armature>()
export const chest=0, leftSleeve=1, rightSleeve=2, leftWrist=3, rightWrist=4

export type Patch = { node:Mesh, slot:number, pivot:Vector3, rear:Vector3, taps:Vector3[], fibres:Strand[] }
const tau=Math.PI*2

/** Split the deposited silk into irregular fans and secondary webs. A turn
 * around each arm returns to the same patch, so there are no free cut ends. */
function make(node:Mesh,slot:number):Patch {
  let state=19039+slot*852
  function roll(){state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296}
  const wrist=slot>=leftWrist, body=slot===chest
  const angle=[1.82,1.14,1.36,1.31,1.04][slot]
  const y=[.077,-.194,-.233,-.158,-.117][slot]
  const spread=body?.52:wrist?.68:.79
  const height=body?.056:wrist?.087:.078
  let surface=surfaces.get(node.geometry)
  if(!surface)surfaces.set(node.geometry,surface=new Armature(node.geometry))
  const centre=surface.point(angle,y,.006)
  const fibres:Strand[]=[]
  let rear=centre.point
  const link=(p:Pin,q:Pin,width:number,tip:number,opacity:number,delay:number)=>{
    fibres.push({start:p.point,end:q.point,width,tip,opacity,delay})
  }
  // Multiple injection points share the same clump. Bias the splash across
  // the rolling direction of the armor, with thinner tails on the wrist.
  const count=body?13:wrist?10:11
  const weight=body?.95:wrist?.72:.85
  const pins:Pin[][]=[]
  const base=roll()*tau
  for(let i=0;i<count;i++){
    const phi=base+(i+roll()*.95)*tau/count
    const length=.57+.52*roll()
    const da=spread*length*(Math.cos(phi)+.21*Math.sin(phi)+(body?-.07:.28))
    const dy=height*length*(Math.sin(phi)+(body?-.14:wrist?.1:-.18))
    const width=(.0023+roll()*.002)*weight
    const bend=(roll()-.5)*.25
    const knot=i%3===0?centre:pins[i-1][1]
    const row=[knot]
    let previous=width
    for(let j=1;j<=6;j++){
      const t=j/6
      const bow=Math.sin(t*Math.PI)*(bend+(roll()-.5)*.052)
      const r=width*((1-t)**1.39+.073)*(.79+roll()*.43)
      const p=surface.point(knot.a+t*(angle-knot.a+da)+spread*bow,
        knot.y+t*(y-knot.y+dy)-height*bow*.53,.0014+r)
      link(row[j-1],p,previous,r,.75+roll()*.22,.042*t)
      previous=r
      row.push(p)
    }
    pins.push(row)
    const fork=row[1+Math.floor(roll()*3)]
    const side=roll()<.5?-1:1
    const ua=angle+da*(.74+.46*roll())+side*spread*(.1+roll()*.21)
    const uy=y+dy*(.67+.36*roll())-side*height*roll()*.24
    let prev=fork,r=width*.46
    for(let j=1;j<=4;j++){
      const t=j/4
      const p=surface.point(fork.a+(ua-fork.a)*t+.04*Math.sin(t*Math.PI),fork.y+(uy-fork.y)*t,.0017)
      const tip=width*(.04+.41*(1-t))
      link(prev,p,r,tip,.66+roll()*.28,.027+.028*t)
      prev=p;r=tip
    }
  }
  for(let i=0;i<count*2;i++){
    const p=pins[i%count][1+Math.floor(roll()*4)]
    const q=pins[(i+1)%count][1+Math.floor(roll()*4)]
    const t=.26+.46*roll()
    const middle=surface.point(p.a+(q.a-p.a)*t,p.y+(q.y-p.y)*t+.004*Math.cos(i*2.24),.0031)
    const r=(.00077+roll()*.00135)*weight
    link(p,middle,r,r*.45,.77,.043)
    link(middle,q,r*.45,r*.81,.76,.047)
  }
  // Narrow, bowed threads lace the inner splash into a web of their own.
  for(let i=0;i<count;i++){
    const a=pins[i][2],b=pins[(i+2)%count][3]
    const sag=(i%2===0?1:-1)*.0061
    const p=surface.point(a.a+(b.a-a.a)*.34,a.y+(b.y-a.y)*.34+sag,.0036)
    const q=surface.point(a.a+(b.a-a.a)*.67,a.y+(b.y-a.y)*.67+sag,.0036)
    link(a,p,.0016,.00078,.76,.033)
    link(p,q,.00078,.0006,.84,.041)
    link(q,b,.0006,.00113,.77,.052)
  }
  if(!body){
    for(let i=0;i<2;i++){
      let p=centre,r=.0032*weight
      for(let j=1;j<=38;j++){
        const t=j/38,phase=t*tau
        const arch=Math.sin(t*Math.PI)
        const width=(.00192+.0005*Math.cos(phase*5.3+i))*weight*(1-.49*i)
        const rise=arch*((wrist?-.034:.029)+.027*Math.sin(phase+base)+.019*i*Math.cos(phase*1.37))
        const q=j===38?centre:surface.point(angle+phase,y+rise,.0032+width)
        if(i===0&&j===19)rear=q.point
        link(p,q,r,width,.73,.023+.055*t)
        p=q;r=width
      }
    }
  }
  return {node,slot,pivot:centre.point,rear,taps:pins.map(row=>row[2].point),fibres}
}

const layouts=new WeakMap<BufferGeometry, Map<number,Omit<Patch,'node'>>>()

type Preparation = { queue:Mesh[], ready:Patch[] }
const poses=new WeakMap<Object3D,Preparation>()

/** Spread the one-time mesh work over the approach to the encounter. In a
 * close spawn the first hit will finish any remaining parts immediately. */
export function armorPatches(root:Object3D,partial=false){
  let pose=poses.get(root)
  if(!pose){
    const queue=armorParts(root).slice().sort((a,b)=>(b.geometry.index?.count??0)-(a.geometry.index?.count??0))
    poses.set(root,pose={queue,ready:[]})
  }
  const {queue,ready}=pose
  while(queue.length){
    const node=queue.pop()!
    bounds(node.geometry)
    const mirror=node.matrixWorld.determinant()<0
    const slot=node.name==='doom/Brigandine'?chest:
      node.name==='doom/Pauldron'?(mirror?leftSleeve:rightSleeve):
      node.name==='doom/Gauntlet'?(mirror?leftWrist:rightWrist):-1
    if(slot>=0){
      let layout=layouts.get(node.geometry)
      if(!layout)layouts.set(node.geometry,layout=new Map())
      let part=layout.get(slot)
      if(!part){
        const {pivot,rear,taps,fibres}=make(node,slot)
        layout.set(slot,part={slot,pivot,rear,taps,fibres})
      }
      ready.push({node,...part})
    }
    if(partial)break
  }
  return ready
}
