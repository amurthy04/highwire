import {
  BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Mesh, MeshBasicMaterial
} from 'three'
import { SUN, lightCycle, skyCycle } from '../environment'
import { PI, SIDES, smooth, v } from './pose'
import type { Pose } from './pose'
import {apertureGLSL,type SkyAperture} from './aperture'
import {radianceGLSL,radianceUniforms} from './radiance'

const SPAN=28, CHORD=15, ROW=CHORD+1

/** A pair of retractable silk membranes attached at the actual forearm,
 * shoulder and thigh joints. The mesh tracks their movement during folding.
 */
export class Wings {
  private readonly material=new MeshBasicMaterial({
    color:new Color(0xbbe8ff),transparent:true,side:DoubleSide,depthWrite:false,
    opacity:0,forceSinglePass:true
  })
  private readonly geometry=new BufferGeometry()
  private readonly positions=new BufferAttribute(new Float32Array((SPAN+1)*ROW*2*3),3)
    .setUsage(DynamicDrawUsage)
  readonly mesh=new Mesh(this.geometry,this.material)
  private deployed=0
  private readonly fill={value:0}
  constructor(aperture?:SkyAperture){
    const uv:number[]=[],index:number[]=[]
    for(const side of SIDES){
      const base=uv.length/2
      for(let a=0;a<=SPAN;a++)for(let b=0;b<=CHORD;b++){
        uv.push(a/SPAN,b/CHORD)
        if(a===SPAN||b===CHORD)continue
        const k=base+a*ROW+b
        if(side>0)index.push(k,k+ROW,k+1, k+1,k+ROW,k+ROW+1)
        else index.push(k,k+1,k+ROW, k+1,k+ROW+1,k+ROW)
      }
    }
    this.geometry.setAttribute('position',this.positions)
    this.geometry.setAttribute('uv',new BufferAttribute(new Float32Array(uv),2))
    this.geometry.setIndex(index)
    this.material.onBeforeCompile=shader=>{
      Object.assign(shader.uniforms,radianceUniforms,{silkLoad:this.fill,silkSun:{value:SUN},
        hRoofArc:{value:aperture?.lobes??new Float32Array(44)},
        silkNight:lightCycle.night,silkRain:lightCycle.storm,silkGold:skyCycle.dusk})
      shader.vertexShader='varying vec2 silk; varying vec3 silkEye;\n'+shader.vertexShader.replace(
        '#include <project_vertex>','#include <project_vertex>\n silk=uv;silkEye=-mvPosition.xyz;')
      shader.fragmentShader=apertureGLSL+radianceGLSL+`
        varying vec2 silk;
        varying vec3 silkEye;
        uniform vec3 silkSun;
        uniform float silkLoad,silkNight,silkRain,silkGold;
        float strand(float p,float thickness){
          float aa=max(.002,fwidth(p)*.63);
          float d=abs(fract(p+.5)-.5);
          return (1.0-smoothstep(thickness-aa,thickness+aa,d))*min(1.,thickness*2.6/aa);
        }
      `+shader.fragmentShader.replace('#include <color_fragment>',`
        #include <color_fragment>
        // A translucent weave supported by an elastic selvage. Integrate
        // the trailing cord over the pixel footprint even at chase distance.
        float rib = silk.x*7.;
        float f = fract(rib);
        float ring = silk.y*5. + .88*f*(1.-f);
        float radial = strand(rib,.031);
        float lines=max(radial,strand(ring,.017));
        float aa=clamp(fwidth(silk.y),.0001,.33);
        float edge=1.-silk.y;
        float binding=(1.-smoothstep(.030-aa,.030+aa,edge))*min(1.,.086/aa);
        float thread=max(binding,lines);
        vec3 N=cross(dFdx(silkEye),dFdy(silkEye));
        N*=inversesqrt(max(1.e-16,dot(N,N)));
        vec3 V=normalize(silkEye),L=mat3(viewMatrix)*silkSun;
        float grazing=1.-abs(dot(V,N));
        vec3 worldN=normalize(N*mat3(viewMatrix));
        // Both faces transmit sky light. A low sun behind a tower
        // cannot turn the entire membrane white in a shaded alley.
        float openSun=skyMask(silkSun,.086);
        float shade=.5*(blockedCosine(worldN)+blockedCosine(-worldN));
        float pale=abs(dot(L,N))*openSun*(1.-silkRain)*(1.-silkNight);
        float sheen=pow(max(0.,dot(reflect(-L,N),V)),16.);
        vec3 warm=mix(vec3(1.,.94,.857),vec3(1.,.71,.49),silkGold);
        vec3 glow=warm*pale*(.42+1.4*sheen);
        vec3 sky=mix(vec3(.61,.802,1.),vec3(.126,.245,.403),silkNight);
        float rim=grazing*grazing;
        vec3 bounce=vec3(0.);
        if(hCityWeight>.0001)
          bounce=hCityWeight*.5*(cityReturn(worldN,0.)+cityReturn(-worldN,0.));
        sky*=.69-.52*shade-.16*silkRain;
        diffuseColor.rgb=sky*(.53+.46*thread+.31*rim)+glow*(.54+.59*thread)+bounce;
        float film=.051+.069*silkLoad+.21*rim+.047*pale;
        float opacity=mix(film,.75,thread);
        diffuseColor.a*=opacity*smoothstep(.018,.102,silk.y);
      `)
    }
    this.material.customProgramCacheKey=()=> 'silk-membrane-v3'
    this.mesh.userData.firstFlight=true
    this.mesh.frustumCulled=false
    this.mesh.visible=false
    this.mesh.name='Silk membranes'
  }
  update(pose:Pose,active:boolean,dt:number,time:number,speed:number,bank:number,flare=0,brake=false){
    this.fill.value+=(flare-this.fill.value)*(1-Math.exp(-dt*24))
    // A brief emergency flare catches the air on the free side. The
    // grip-side panel still gathers according to its own arm span.
    const change=active?dt/(brake?.153:.372-.103*flare):-dt/.194
    this.deployed=Math.min(1,Math.max(0,this.deployed+change))
    this.material.opacity=smooth(.135,.766,this.deployed)
    this.mesh.visible=this.material.opacity>0
    if(!this.mesh.visible)return
    const unfurl=smooth(.035,1,this.deployed)
    const pressure=smooth(5,58,speed)
    let cursor=0
    for(const side of SIDES){
      const arm=pose.arms.get(side)!, leg=pose.legs.get(side)!
      const tip=v().setFromMatrixPosition(arm.end.node.matrixWorld)
      const elbow=v().setFromMatrixPosition(arm.lower.node.matrixWorld)
      const root=v().setFromMatrixPosition(arm.upper.node.matrixWorld)
      // Each side gathers independently if a hand is still above the
      // shoulder or has folded back toward the body to catch a new line.
      const span=side*(tip.x-root.x)/(arm.a+arm.b)
      const progress=unfurl*smooth(.035,.827,span)
      root.x-=.082*side
      root.y-=.047
      const hip=v().setFromMatrixPosition(leg.upper.node.matrixWorld)
        .lerp(v().setFromMatrixPosition(leg.lower.node.matrixWorld),.321+.124*flare)
      const leading=v(),trailing=v(),point=v()
      const lift=(.045+.044*pressure-.028*side*bank+.068*flare)*progress
      for(let a=0;a<=SPAN;a++){
        const u=a/SPAN,arc=Math.sin(PI*u)
        if(u<.45)leading.lerpVectors(tip,elbow,u/.45)
        else leading.lerpVectors(elbow,root,(u-.45)/.55)
        trailing.lerpVectors(tip,hip,u)
        trailing.y+=(.027-.072*flare)*arc+.013*Math.sin(u*PI*7)**2
        const ripple=(.003+.006*pressure)*Math.sin(time*26-u*18+side)*arc
        for(let b=0;b<=CHORD;b++){
          const h=b/CHORD*progress
          point.lerpVectors(leading,trailing,h)
          const camber=lift*Math.sin(PI*h)*(.88+.16*Math.sin(u*PI*7)**2)
          point.z+=(camber+ripple*h*h*(1-.72*flare))*arc
          this.positions.setXYZ(cursor++,point.x,point.y,point.z)
        }
      }
    }
    this.positions.needsUpdate=true
  }
  dispose(){
    this.geometry.dispose()
    this.material.dispose()
  }
}
