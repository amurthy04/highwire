import * as T from 'three'
import {type FlowSource,velocityFragment,velocityVertex} from '../engine/flow'
import {steeringInputs,steeringMotion} from './motorDynamics'
import {prepareView,previousInstance,PriorInstances,velocityView} from './previous'

export class VehicleHistory implements FlowSource {
  readonly object:T.InstancedMesh
  private transform:T.DataTexture
  private data:Float32Array
  private prior:PriorInstances
  private material:T.ShaderMaterial
  constructor(private source:T.InstancedMesh,private keys:Float64Array) {
    this.prior=new PriorInstances(5,keys.length)
    this.data=new Float32Array(keys.length*20)
    this.transform=new T.DataTexture(this.data,5,keys.length,T.RGBAFormat,T.FloatType)
    const fit=!!source.geometry.getAttribute('rack')
    // The transforms of both axes matter. Adding only wheel roll would
    // drag a steered fender with the background when braking into a turn.
    const inputs=steeringInputs.replace('mat2 steerWheel()','mat2 steerWheel(vec2 anglePair)').replace(/rack\./g,'anglePair.')
    const steer=steeringMotion.replace(/rack\./g,'anglePair.').replace('steerWheel()','steerWheel(anglePair)')
    this.material=new T.ShaderMaterial({
      name:'Vehicle motion vectors',
      uniforms:{oldPlacement:{value:this.transform}},
      vertexShader:`
        ${velocityVertex}
        ${previousInstance}
        attribute vec2 axle;
        attribute vec4 drive;
        ${fit?'attribute vec4 trim;'+inputs:''}
        vec3 carAt(float rotation,vec2 anglePair){
          vec3 transformed=position;
          if(axle.x>0.){
            float c=cos(rotation),s=sin(rotation);
            transformed.yz=axle+mat2(c,-s,s,c)*(transformed.yz-axle);
          }
          ${fit?steer:''}
          return transformed;
        }
        void main(){
          int k=gl_InstanceID;
          vec4 old=texelFetch(oldPlacement,ivec2(4,k),0);
          if(old.w<.5){nowClip=pastClip=gl_Position=vec4(3.,3.,3.,1.);return;}
          nowClip=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(carAt(drive.x,${fit?'rack':'vec2(0.)'}),1.);
          pastClip=oldProjection(k)*vec4(carAt(old.x,old.yz),1.);
          gl_Position=nowClip;
        }
      `,fragmentShader:velocityFragment
    })
    this.object=velocityView(source,this.material)
    this.object.name=source.name+' motion'
  }
  sample(){
    if(!prepareView(this.source,this.object))return false
    let count=0
    for(let i=0;i<this.source.count;i++){
      const k=this.prior.index(this.keys[i])
      if(k<0){this.data[20*i+19]=0;continue}
      this.data.set(this.prior.rowData.subarray(k*20,k*20+20),i*20)
      count++
    }
    if(!count)return false
    this.transform.needsUpdate=true
    return true
  }
  save(camera:T.PerspectiveCamera){
    const s=this.source,p=this.prior
    p.reset(camera)
    const {drive,rack}=s.geometry.attributes
    if(!s.visible)return
    for(let i=0;i<s.count;i++){
      const slot=p.add(camera,s,i,this.keys[i])
      if(slot<0)continue
      const data=p.rowData
      data[slot+16]=drive.getX(i)
      data[slot+17]=rack?rack.getX(i):0
      data[slot+18]=rack?rack.getY(i):0
      data[slot+19]=1
    }
  }
  dispose(){this.transform.dispose();this.material.dispose();this.object.dispose()}
}
