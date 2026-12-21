import {
  BufferGeometry, Color, DynamicDrawUsage, Float32BufferAttribute, Mesh, Vector3,
  type Material, type Quaternion
} from 'three'
import {smooth,type Side} from './pose'

const segments=32,steps=12,total=(segments+1)*steps
const normal=new Vector3(),tangent=new Vector3(),across=new Vector3(),face=new Vector3()
const axis=new Vector3(),outgoing=new Vector3(),heel=new Vector3(),thumb=new Vector3()
const pos=new Vector3(),radiuses=new Float32Array(total)
const tau=2*Math.PI

/**
 * The few centimetres that pass over the thumb while the hand closes.
 * The free cable is simulated by Strands. This part is guided by the
 * glove, up to the same changing pinch used as that solver's boundary.
 */
export class SilkFeed {
  readonly mesh
  private path=Array.from({length:segments+1},()=>new Vector3())
  private position=new Float32BufferAttribute(total*3,3).setUsage(DynamicDrawUsage)
  private normals=new Float32BufferAttribute(total*3,3).setUsage(DynamicDrawUsage)
  constructor(mat:Material,private side:Side){
    const colors:number[]=[],finish:number[]=[],indices:number[]=[]
    const c=new Color()
    for(let i=0;i<=segments;i++)for(let j=0;j<steps;j++){
      const k=i*steps+j,a=j*tau/steps-i*5.22/segments
      const groove=(.5-.5*Math.cos(3*a))**3
      radiuses[k]=.00284-.00025*groove
      c.set(0xe3ddd4).multiplyScalar(1-.41*groove)
      colors.push(c.r,c.g,c.b)
      finish.push(.45,.11)
      if(i){
        const l=i*steps+(j+1)%steps
        indices.push(k-steps,l-steps,k,l-steps,l,k)
      }
    }
    const g=new BufferGeometry()
    g.setAttribute('position',this.position)
    g.setAttribute('normal',this.normals)
    g.setAttribute('color',new Float32BufferAttribute(colors,3))
    g.setAttribute('finish',new Float32BufferAttribute(finish,2))
    g.setIndex(indices)
    this.mesh=new Mesh(g,mat)
    this.mesh.name=side===1?'Silk feed R':'Silk feed L'
    this.mesh.frustumCulled=false
    this.mesh.visible=false
    this.mesh.receiveShadow=true
  }
  update(origin:Vector3,frame:Quaternion,hold:number,
         sample:(side:Side,amount:number,out:Vector3)=>Vector3){
    const p=this.path
    this.mesh.visible=hold>.007
    if(!this.mesh.visible)return
    // The moving pinch traces a different path from the silk behind it.
    // Fit the two cubic controls to the heel of the palm and thumb pad.
    // Offsets are in millimetres relative to thirds of the current chord.
    const start=sample(this.side,0,p[0]).sub(origin)
    const end=sample(this.side,hold,p[segments]).sub(origin)
    const scale=.001*smooth(.007,.044,start.distanceTo(end))
    const curl=smooth(.4,1,hold),pinch=smooth(.67,1,hold)
    const sweep=4*pinch*(1-pinch)
    heel.set(-this.side*(20-3*curl),5+10*pinch,0).multiplyScalar(scale).applyQuaternion(frame)
    thumb.set(-this.side*(11+12*curl-sweep),9+4*smooth(.2,.6,hold)+3*pinch+6*sweep,80*pinch+19*sweep)
      .multiplyScalar(scale).applyQuaternion(frame)
    axis.set(.08*this.side,.556,.831).normalize().applyQuaternion(frame)
    // As the palm rolls, the exposed end turns with the free cable.
    // Let the fingers guide the last bend once they close on it.
    const exposed=smooth(.73,.57,hold)
    outgoing.set(this.side*(.08+.13*hold),.66*(1-hold),1).normalize().applyQuaternion(frame)
    for(let i=1;i<segments;i++){
      const s=i/segments,k=3*s*(1-s)
      const point=p[i].lerpVectors(start,end,s)
        .addScaledVector(heel,k*(1-s)).addScaledVector(thumb,k*s)
      // Align the first few millimetres with the barrel, preserving both ends.
      const d=point.distanceTo(start)
      point.lerp(pos.copy(start).addScaledVector(axis,d),smooth(.024,0,d)*smooth(1,.42,s))
      if(exposed&&s>.39){
        const tail=point.distanceTo(end)
        point.lerp(pos.copy(end).addScaledVector(outgoing,-tail),smooth(.020,0,tail)*smooth(.39,1,s)*exposed)
      }
    }
    normal.set(1,0,0).applyQuaternion(frame)
    for(let i=0;i<=segments;i++){
      tangent.subVectors(p[Math.min(segments,i+1)],p[Math.max(0,i-1)]).normalize()
      if(Math.abs(normal.dot(tangent))>.999)normal.set(0,1,0)
      if(Math.abs(normal.dot(tangent))>.999)normal.set(0,0,1)
      across.crossVectors(tangent,normal).normalize()
      normal.crossVectors(across,tangent)
      for(let j=0;j<steps;j++){
        const k=i*steps+j,angle=tau*j/steps
        face.copy(normal).multiplyScalar(Math.cos(angle)).addScaledVector(across,Math.sin(angle))
        pos.copy(p[i]).addScaledVector(face,radiuses[k])
        this.position.setXYZ(k,pos.x,pos.y,pos.z)
        this.normals.setXYZ(k,face.x,face.y,face.z)
      }
    }
    this.position.needsUpdate=this.normals.needsUpdate=true
  }
  dispose(){
    this.mesh.removeFromParent()
    this.mesh.geometry.dispose()
  }
}
