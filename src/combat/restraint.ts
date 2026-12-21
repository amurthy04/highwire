import { Matrix4, Vector3 } from 'three'
import type { Rig } from './rigs'
import { clamp, v3 } from './actors'
import type { Fighter } from './actors'
import type { ParticleLayer } from './particles'
import { Contacts, Span } from './spans'
import { armorPatches, chest, leftSleeve, rightSleeve, leftWrist, rightWrist } from './adhesion'

const tau=Math.PI*2
const silk=0xe8f4fc, silver=0xcbdce4
const yAxis=v3(0,1,0),xAxis=v3(1,0,0)
const axis=v3(),lateral=v3(),up=v3()
const previous=v3(),current=v3()

/** Physical pulse along a web shot. The wrist and the hit point are exact,
 * even during partial payout. The side strands wind in opposite directions. */
export function shot(layer:ParticleLayer,start:Vector3,end:Vector3,radius:number,alpha:number,tension:number,time:number){
  const d=start.distanceTo(end)
  if(d<.0001||alpha<=0)return
  axis.subVectors(end,start).normalize()
  lateral.crossVectors(axis,Math.abs(axis.y)>.93?xAxis:yAxis).normalize()
  up.crossVectors(axis,lateral)
  const slack=1-tension
  const pitch=clamp(d*6.4,12,60)
  const steps=Math.ceil(pitch)
  const sag=Math.min(d*.079,1.18)*slack
  for(let strand=0;strand<4;strand++){
    const scale=strand===0?.27:strand===1?.13:.068
    const base=radius*scale
    previous.copy(start)
    let width=base*1.22
    for(let i=1;i<=steps;i++){
      const t=i/steps
      const a=3.71*strand+(strand===2?-1:1)*(t*pitch*.69+.28*Math.sin(t*13.5-time*3))
      const wave=15*t-time*15.2
      const arch=Math.sin(Math.PI*t)
      const offset=arch*slack*(.035+sag*.64)
      const twist=strand===0?0:Math.min(1,arch*3)*radius*(.26+strand*.069+.24*slack*Math.cos(a*.5))
      current.lerpVectors(start,end,t).addScaledVector(lateral,Math.cos(a)*twist+offset*Math.sin(wave))
        .addScaledVector(up,Math.sin(a)*twist+offset*Math.cos(wave))
      current.y-=sag*arch
      const tip=base*(1.24-.36*arch+.061*Math.sin(a))
      layer.line(previous,current,strand===1?silver:silk,width,alpha*(strand?.81:1),1,5,tip)
      width=tip
      previous.copy(current)
    }
  }
}

type Route = [from:number,to:number,bow:number,thickness:number,splits:number,back?:boolean]
// Asymmetric wraps: broad splashes over the upper arm split underneath the
// rib cage, narrower guy lines pull the forearms toward the breastplate.
const routes:Route[]=[
  [leftSleeve,chest,.037,1.12,4],
  [chest,rightSleeve,-.026,.87,3],
  [leftWrist,chest,.019,.91,3],
  [chest,rightWrist,.033,1.14,4],
  [rightSleeve,leftWrist,-.06,.68,3],
  [leftSleeve,rightWrist,-.032,.64,2],
  [rightWrist,leftWrist,-.069,.67,3],
  [leftSleeve,leftWrist,.017,.72,3],
  [rightWrist,rightSleeve,-.012,.53,2],
  [rightSleeve,leftWrist,.042,.98,3,true],
  [leftSleeve,rightWrist,-.062,.92,3,true],
  [leftWrist,rightWrist,-.047,.61,2,true],
]
const indices=[chest,leftSleeve,rightSleeve,leftWrist,rightWrist]
const angles=[1.83,2.86,.46,2.57,.21]
const heights=[.154,.68,.47,-.69,-.57]

/** Bindings move with their host joints. The animated aggregate support
 * keeps longer, load-bearing lines from passing through the body as it turns. */
export class Restraint {
  private readonly lines=routes.map(([a,b,,,n,back])=>Array.from({length:n},()=>
    new Span(a===chest||b===chest||a%2===b%2?20:36,!!back)))
  private readonly paths=this.lines.flat()
  private readonly contacts=new Contacts(this.paths)
  private readonly inverse=new Matrix4()
  private readonly hub=indices.map(()=>v3())
  private readonly rear=indices.map(()=>v3())
  private readonly taps=indices.map(()=>Array.from({length:6},()=>v3()))

  draw(layer:ParticleLayer,e:Fighter,rig:Rig){
    if(e.web<=0)return
    const root=rig.root
    const boss=e.kind==='doom'
    const coverage=clamp((17-e.distance)/7)
    const detail=coverage*coverage*(3-2*coverage)
    const opacity=clamp(e.web*3.8)
    const age=Math.max(0,(e.kind==='sentry'?2.8:1.95)-e.web)
    const settle=Math.exp(-age*16)
    const extent=e.radius*(e.kind==='sentry'?1.31:1.055)
    const depth=e.spec.depth*1.126+.065
    const height=e.kind==='sentry'?.183:e.radius*.61
    let fitted=false
    const scale=boss?1:Math.max(1,extent*1.03)
    // The compact sentry and the three larger machines use their individual
    // collision envelopes. They have no gauntlets or articulated shoulders.
    for(const i of indices){
      this.hub[i].set(extent*Math.cos(angles[i]),height*heights[i],depth*Math.sin(angles[i]))
    }
    if(boss){
      const layout=armorPatches(root)
      this.inverse.copy(root.matrixWorld).invert()
      fitted=layout.length===5
      for(const {node,pivot,rear,taps,slot,fibres} of layout){
        const world=node.matrixWorld
        this.hub[slot].copy(pivot).applyMatrix4(world).applyMatrix4(this.inverse)
        this.rear[slot].copy(rear).applyMatrix4(world).applyMatrix4(this.inverse)
        for(let i=0;i<6;i++){
          this.taps[slot][i].copy(taps[(i*2+slot)%taps.length]).applyMatrix4(world).applyMatrix4(this.inverse)
        }
        for(const s of fibres){
          const fade=s.width<.00136?detail:1
          if(!fade)continue
          const k=clamp((age+.023-s.delay)*22)
          if(k<.005)continue
          previous.copy(s.start).applyMatrix4(world)
          current.copy(s.end).applyMatrix4(world)
          if(k<1)current.lerp(previous,1-k)
          layer.line(previous,current,silk,s.width,s.opacity*k*opacity*fade,.95,5,s.tip)
        }
      }
    }

    for(const path of this.paths)path.opacity=0
    for(let index=0;index<routes.length;index++){
      const [from,to,bow,thickness,splits,back]=routes[index]
      const anchors=fitted&&back?this.rear:this.hub
      const start=angles[from],turn=angles[to]-start+(back?(anchors[from].x<0?tau:-tau):0)
      const threads=fitted?splits:index<4?2:1
      const phase=index*2.647
      for(let j=0;j<threads;j++){
        const active=clamp((age+.019-j*.021-(back?.023:0))*18)*(j<2?1:detail)
        if(active<.003)continue
        const split=fitted&&!back&&j>0
        const p=split?this.taps[from][(index+j*2)%6]:anchors[from]
        const q=split?this.taps[to][(2*index+j)%6]:anchors[to]
        const nx=q.y-p.y,ny=p.x-q.x,normal=1/Math.max(.02,Math.hypot(nx,ny))
        const plume=j===0?0:j===1?.013:j===2?-.024:.042
        const weight=j===0?.00303:j===1?.00157:j===2?.00097:.00072
        const base=scale*thickness*weight*(fitted?1.26-.26*detail:1.26)
        const path=this.lines[index][j]
        const {steps,points,width}=path
        path.opacity=opacity*active*(j===0?.981:j===1?.89:.8)
        path.color=j===1?silver:silk
        width[0]=base*1.55
        width[steps]=base*1.31
        points[0].copy(p)
        points[steps].copy(q)
        for(let i=1;i<steps;i++){
          const t=i/steps
          const arch=Math.sin(t*Math.PI)
          const twist=phase+j*1.92+t*16.38
          const oscillation=settle*.024*Math.sin(13.82*t-42*age+phase)
          const spread=plume*arch*(.74+.42*Math.sin(phase+t*6.8))
          const flutter=oscillation+.002*Math.cos(twist)+.0037*Math.sin(phase+t*6.63)
          const y=p.y+(q.y-p.y)*t+scale*arch*(bow*.61+flutter)
          const point=points[i]
          if(fitted){
            point.lerpVectors(p,q,t)
            point.x+=nx*normal*spread
            point.y=y+ny*normal*spread
          }else{
            const a=start+t*turn
            const m=1+arch*(.027*Math.sin(twist)+.09*settle)
            point.set(extent*Math.cos(a)*m,y+spread,depth*Math.sin(a)*m)
          }
          width[i]=base*(1.53-.79*arch+.14*Math.sin(twist*1.37))
        }
      }
    }
    if(fitted)this.contacts.fit(root,this.inverse)
    for(let index=0;index<this.paths.length;index++){
      const {points,width,steps,opacity,color,back}=this.paths[index]
      if(!opacity)continue
      const shade=.83+.14*Math.cos(3.46*index)
      previous.copy(points[0]).applyMatrix4(root.matrixWorld)
      for(let i=1;i<=steps;i++){
        current.copy(points[i])
        if(fitted&&i<steps){
          const t=i/steps
          const lift=.0014+.0013*Math.sin(index*1.85+t*20.2)+.032*settle
          current.z+=(back?-1:1)*Math.sin(t*Math.PI)*lift
        }
        current.applyMatrix4(root.matrixWorld)
        layer.line(previous,current,color,width[i-1],opacity,shade,5,width[i])
        previous.copy(current)
      }
    }
  }
}
