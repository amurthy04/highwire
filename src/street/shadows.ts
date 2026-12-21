import * as THREE from 'three'
import { terrain } from '../terrain'

/** Small contact shadows retain grounding when the sun is hidden or the
 * renderer is in battery-saving mode. The quad follows local ground grade. */
export class ContactShadows {
  private mesh: THREE.InstancedMesh
  private matrix = new THREE.Matrix4()
  private color = new THREE.Color()
  private material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,
    uniforms:{},
    vertexShader: /* glsl */`
      varying vec2 ellipse;
      varying float shadowAmount;
      void main(){
        ellipse=uv*2.-1.;
        shadowAmount=instanceColor.r;
        gl_Position=projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position,1.);
      }`,
    fragmentShader: /* glsl */`
      varying vec2 ellipse;
      varying float shadowAmount;
      void main() {
        float falloff = max(0., 1.-dot(ellipse,ellipse));
        gl_FragColor=vec4(.003,.004,.009,shadowAmount*falloff*falloff);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
  constructor(scene:THREE.Scene,max=640) {
    this.mesh=new THREE.InstancedMesh(new THREE.PlaneGeometry(2,2).rotateX(-Math.PI*.5),this.material,max)
    this.mesh.setColorAt(0,this.color)
    this.mesh.count=0
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.mesh.frustumCulled=false
    this.mesh.visible=false
    this.mesh.name='Foot, tire and tree contact'
    this.mesh.renderOrder=1
    scene.add(this.mesh)
  }
  begin(){this.mesh.count=0}
  add(x:number,y:number,z:number,yaw:number,width:number,length:number,opacity:number) {
    if(this.mesh.count>=this.mesh.instanceMatrix.count) return
    const co=Math.cos(yaw),si=Math.sin(yaw)
    const h=terrain(x,z), sx=terrain(x+1,z)-h, sz=terrain(x,z+1)-h
    this.matrix.set(co*width,0,si*length,x,
      (co*sx-si*sz)*width,1,(si*sx+co*sz)*length,y+.033,
      -si*width,0,co*length,z,0,0,0,1)
    this.mesh.setMatrixAt(this.mesh.count,this.matrix)
    this.mesh.setColorAt(this.mesh.count,this.color.setRGB(opacity,0,0))
    this.mesh.count++
  }
  end(){
    this.mesh.visible=this.mesh.count>0
    if(this.mesh.visible) {
      this.mesh.instanceMatrix.needsUpdate=true
      this.mesh.instanceColor!.needsUpdate=true
    }
  }
  dispose(){
    this.mesh.removeFromParent()
    this.mesh.geometry.dispose()
    this.mesh.dispose()
    this.material.dispose()
  }
}
