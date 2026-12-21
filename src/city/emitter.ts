import {Vector3,Vector4,MathUtils} from 'three'
import {skyCycle} from '../environment'
import type {DisplaySurface} from './geometry'
import {RATE,STEP,FADE_IN,FADE_OUT,PLACARD,slidePhase} from './marquee'

const capacity=12
const slot=()=>Array.from({length:capacity},()=>new Vector4())
export const plazaField={
  uBoardCount:{value:0},uBoardCenter:{value:slot()},uBoardFrame:{value:slot()},
  uBoardLumen:{value:slot()},uBoardBlend:{value:slot()},
}
/** Linear RGB area integrals of the posters and vertical lettering in signs.webp. */
const mean=[
  [.562,.112,.129],[.561,.259,.273],[.145,.146,.16],[.852,.29,.083],
  [.14,.067,.049],[.148,.431,.629],[.065,.054,.04],[.179,.096,.389],
  [.134,.644,.663],[.902,.407,.268],[.192,.174,.246],[.295,.218,.208],
  [.214,.222,.23],[.682,.221,.083],[.791,.733,.62],[.145,.408,.144]
].map(color=>new Vector3().fromArray(color))
const lettering=[
  [.222,.196,.135],[.25,.326,.446],[.27,.037,.091],[.286,.192,.04],
  [.471,.196,.131],[.248,.06,.047],[.234,.269,.209],[.188,.15,.321]
].map(color=>new Vector3().fromArray(color))
// Area integral of the lettering, frame and background in squareTitle.
const placardLight=new Vector3(.181,.159,.149)
const fract=(v:number)=>v-Math.floor(v)
type Board={center:Vector4,frame:Vector4,scene:number,score:number}
function display(b:DisplaySurface):Board|undefined{
 const p=b.points
 const dx=p[4]-p[6],dz=p[5]-p[7]
 const length=Math.hypot(dx,dz),width=length-.174,height=b.height-b.base-.154
 const scene=b.style-64
 if(!(width>0&&height>0)||!Number.isFinite(width+height+b.base+b.displaySeed)||
    !Number.isInteger(scene)||!(scene>=0&&scene<16||scene>=24&&scene<32||scene===PLACARD))return
 const u=dx/length,v=dz/length
 const center=new Vector4((p[4]+p[6])*.5-.0105*v,(b.height+b.base)*.5,(p[5]+p[7])*.5+.0105*u,width*height)
 return {center,frame:new Vector4(u,v,width,height),scene,score:0}
}

/** Use the actual sign meshes emitted by the city worker. This keeps
 * alterations to surveyed parcel boundaries and signage in lockstep. */
export class BoardLights {
  private readonly batches=new Map<number,Board[]>()
  private visible:Board[]=[]
  private center=new Vector3(Infinity,Infinity,Infinity)
  private dirty=false
  private tint=new Vector3()
  add(owner:number,forms:DisplaySurface[]){
    const boards=forms.map(display).filter((b):b is Board=>!!b)
    if(!boards.length){this.remove(owner);return}
    this.batches.set(owner,boards)
    this.dirty=true
  }
  remove(owner:number){if(this.batches.delete(owner))this.dirty=true}
  update(position:Vector3){
    if(this.batches.size===0&&!this.dirty)return
    if(this.dirty||this.center.distanceToSquared(position)>16){
      this.dirty=false; this.center.copy(position)
      const ordered:Board[]=[]
      for(const batch of this.batches.values())for(const b of batch){
        const dx=position.x-b.center.x,dy=position.y-b.center.y,dz=position.z-b.center.z
        const d2=dx*dx+dy*dy+dz*dz
        if(d2>224*224)continue
        const facing=dz*b.frame.x-dx*b.frame.y
        if(facing< -4.2)continue
        b.score=b.center.w*(.23+Math.max(0,facing)/Math.sqrt(d2+.1))/(d2+.21*b.center.w+4)
        ordered.push(b)
      }
      ordered.sort((a,b)=>b.score-a.score)
      this.visible=ordered.slice(0,capacity)
      plazaField.uBoardCount.value=this.visible.length
      this.visible.forEach((entry,i)=>{
        plazaField.uBoardCenter.value[i].copy(entry.center)
        plazaField.uBoardFrame.value[i].copy(entry.frame)
        const n=entry.scene
        if(n>=16){
          const c=n===PLACARD?placardLight:lettering[n-24]
          plazaField.uBoardLumen.value[i].set(c.x,c.y,c.z,n)
          plazaField.uBoardBlend.value[i].set(n,0,0,0)
        }
      })
    }
    // Identical slide and fade schedule to displayGLSL.
    const beat=skyCycle.clock.value*RATE
    for(let i=0;i<this.visible.length;i++){
      const n=this.visible[i].scene
      if(n>=16)continue
      const stride=n%2?STEP:-STEP
      const t=slidePhase(n,beat,stride)
      const group=n&8
      const ad=group+((n+Math.floor(t)*stride)&7),next=group+((ad+stride)&7)
      const f=MathUtils.smoothstep(fract(t),FADE_IN,FADE_OUT)
      const c=this.tint.copy(mean[ad]).lerp(mean[next],f)
      plazaField.uBoardLumen.value[i].set(c.x,c.y,c.z,ad)
      plazaField.uBoardBlend.value[i].set(next,f,0,0)
    }
  }
  dispose(){this.batches.clear();this.visible=[];plazaField.uBoardCount.value=0}
}
