import * as THREE from 'three'
import { lightCycle, SUN, type Quality } from '../environment'
import { terrain } from '../terrain'
import { hardware } from './hardware'
import { FixtureTargets } from './targets'
import { LampField } from './glow'
import { streetLabels, streetLight } from './light'
import { clamp, distanceSq } from './math'
import { cellDist2, type RoadCell } from './network'
import { BIN, BENCH, HYDRANT, LAMP, PARKING, NEWS, CART, STOP, BICYCLE, PLANTER, COLLECTION, RACK, type Site } from './sites'
import type { ContactShadows } from './shadows'
import type { Tree } from './planting'
import { Footway } from './footway'

function metal(decals:THREE.Texture,clock:{value:number}) {
  const mat=new THREE.MeshLambertMaterial()
  mat.name='Cast iron, steel and traffic signals'
  mat.customProgramCacheKey=()=> 'street-fixtures-v2'
  mat.onBeforeCompile=shader=>{
    streetLight(shader)
    Object.assign(shader.uniforms,{lampNight:lightCycle.night,lampStorm:lightCycle.storm,
      sunDirection:{value:SUN},signSheet:{value:decals},streetTime:clock})
    shader.vertexShader=streetLabels+/* glsl */`
      attribute vec4 trim;
      varying vec4 vMetal;
      varying vec2 vDecal;
      varying vec3 vPhase;
      uniform float streetTime;
    `+shader.vertexShader.replace('#include <begin_vertex>',/* glsl */`
      #include <begin_vertex>
      vMetal=trim;
      float phase=mod(instanceColor.r+streetTime,26.);
      float style=instanceColor.g;
      float tag=trim.w;
      if (instanceColor.b<.5 && style<.5 && position.y>3.61 && position.y<4.11) transformed.xz*=.002;
      if (floor(tag)==21.) tag+=style>.86?13.:style<.46?1.:0.;
      if (floor(tag)==32.&&phase>9.5)tag+=1.;
      if(tag>6.5&&tag<7.5){
        vMetal.rgb=style<.23?vec3(.018,.031,.044):style<.48?vec3(.027,.193,.219):
            style<.68?vec3(.50,.068,.021):style<.82?vec3(.12,.16,.48):vec3(.31,.293,.235);
      }
      if(tag>7.5&&tag<8.5){
        vMetal.rgb*=mix(vec3(.71,1.18,.92),vec3(1.34,.90,.58),style);
      }
      if(tag>8.5&&tag<9.5)vMetal.rgb*=style>.74?vec3(.39,.428,.43):style>.49?vec3(.82,.62,.48):vec3(1.);
      vMetal.w=floor(tag);
      vDecal=labelUV(tag);
      vPhase=vec3(phase,style,instanceColor.b);
    `)
    shader.fragmentShader=/* glsl */`
      uniform float lampNight;
      uniform float lampStorm;
      uniform vec3 sunDirection;
      uniform sampler2D signSheet;
      varying vec4 vMetal;
      varying vec2 vDecal;
      varying vec3 vPhase;
    `+shader.fragmentShader.replace('#include <color_fragment>',/* glsl */`
      float tag=vMetal.w;
      float power=clamp(lampNight+.43*lampStorm,0.,1.);
      float phase=vPhase.x;
      diffuseColor.rgb*=vMetal.rgb*(.86+.25*vPhase.y);
      if(tag>19.5) {
        vec3 ink=texture2D(signSheet,vDecal).rgb;
        diffuseColor.rgb=ink;
        if (tag>31.5 && tag<33.5)totalEmissiveRadiance+=ink*(1.43+power);
      } else if(tag>6.5){
        if(tag>7.5&&tag<8.5)totalEmissiveRadiance+=diffuseColor.rgb*.079*(1.-.76*power);
      } else if(tag>5.5) {
        if(vPhase.y>.71)diffuseColor.rgb=vec3(.45,.033,.019);
      } else if(tag>2.5) {
        if(tag<3.5 && phase>=13.) totalEmissiveRadiance+=vec3(4.,.008,.001);
        if(tag>3.5 && tag<4.5 && phase>=10.52 && phase<13.)totalEmissiveRadiance+=vec3(4.,1.12,.017);
        if(tag>4.5 && phase<10.52) totalEmissiveRadiance+=vec3(.011,2.56,1.17);
      } else if(tag>1.5)totalEmissiveRadiance+=vec3(5.,3.92,2.21)*power;
      // Worn zinc and precast stone lose their uniform showroom finish up
      // close. Filter the grain before it becomes subpixel.
      if((tag<1.5||tag>8.5&&tag<9.5)&&length(vViewPosition)<13.){
        vec3 q=fract(vStreetWorld*vec3(7.82,10.471,11.937));
        q+=dot(q,q.yzx+17.73);
        float grain=fract((q.x+q.y)*q.z)-.5;
        diffuseColor.rgb*=1.+(tag>8.5?.32:.19)*grain*(1.-smoothstep(2.5,12.5,length(vViewPosition)));
      }
    `).replace('#include <envmap_fragment>',/* glsl */`
      if(tag>.5&&tag<1.5||tag>6.5&&tag<7.5) {
        vec3 n=inverseTransformDirection(normal,viewMatrix);
        vec3 eye=normalize(cameraPosition-vStreetWorld);
        float fres=pow(1.-clamp(dot(eye,n),0.,1.),3.);
        float shine=pow(max(dot(reflect(-eye,n),sunDirection),0.),41.);
        outgoingLight+=vec3(.83,.82,.79)*(fres*.13*streetShadow.x*(1.-.81*lampNight)+
          shine*.64*streetShadow.y*(1.-power));
      }
    `)
  }
  return mat
}

function bulbs(clock:{value:number}) {
  return new THREE.ShaderMaterial({
    transparent:true,blending:THREE.AdditiveBlending,depthWrite:false,
    polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,
    uniforms:{dark:lightCycle.night,rain:lightCycle.storm,time:clock},
    vertexShader:/* glsl */`
      varying vec2 vEllipse;
      varying float vPhase;
      void main() {
        vEllipse=uv*2.-1.;
        vPhase=instanceColor.r;
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
      }`,
    fragmentShader:/* glsl */`
      uniform float dark;
      uniform float rain;
      uniform float time;
      varying vec2 vEllipse;
      varying float vPhase;
      void main(){
        vec3 color=vec3(.79,.585,.314);
        float fade=max(0.,1.-dot(vEllipse,vEllipse));
        float power=(dark+.09*rain)*.077;
        if(vPhase>=0.) {
          float age=mod(time+vPhase,26.);
          color=age<10.52?vec3(.024,.56,.318):age<13.?vec3(.93,.28,.024):vec3(.85,.038,.008);
          power*=.93+1.74*rain;
        }
        gl_FragColor=vec4(color,fade*fade*power);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
}

const LABELS=['Traffic signals','Streetlights','Street signs','Waste baskets','Hydrants','Newspaper stands','Park benches','Transit stops','Street food carts',
  'Locked bicycles','Plaza planters','Parking pay stations','Collection boxes','Cycle stands']
export class Fixtures {
  private readonly targets=new FixtureTargets()
  private illumination=new LampField()
  private footway?:Footway
  private material:THREE.MeshLambertMaterial
  private poolMaterial:THREE.ShaderMaterial
  private groups=new Map<number,THREE.InstancedMesh>()
  private pools:THREE.InstancedMesh
  private matrix=new THREE.Matrix4()
  private color=new THREE.Color()
  private frustum=new THREE.Frustum()
  private sphere=new THREE.Sphere(new THREE.Vector3(),13)
  private sites=new Map<RoadCell,Site[]>()
  private choice:Site[]=[]
  private contacts:Site[]=[]
  private last=new THREE.Vector3(Infinity,Infinity,Infinity)
  private rotation=new THREE.Quaternion()
  private max:number
  private high:boolean
  private low:boolean
  private refresh=0
  constructor(private scene:THREE.Scene,quality:Quality,decals:THREE.Texture,clock:{value:number}) {
    this.material=metal(decals,clock)
    this.poolMaterial=bulbs(clock)
    this.pools=this.createMesh(new THREE.PlaneGeometry(2,2).rotateX(-Math.PI*.5),this.poolMaterial,'Lamp spill',148,false)
    this.pools.renderOrder=3
    this.low=quality==='low'
    this.high=quality==='high'
    this.max=this.low?45:this.high?256:158
    if(!this.low)this.footway=new Footway(scene,quality)
  }

  perches(x:number,z:number,radius:number){return this.targets.perches(x,z,radius)}

  add(cell:RoadCell,sites:Site[],trees:Tree[]=[]) {
    const old=this.sites.get(cell)
    if(old)this.targets.remove(old)
    this.sites.set(cell,sites)
    this.targets.add(cell.tile,sites)
    this.footway?.add(cell,trees)
    this.refresh=0
    this.illumination.dirty=true
  }
  remove(cell:RoadCell) {
    const objects=this.sites.get(cell)
    if(objects)this.targets.remove(objects)
    this.sites.delete(cell)
    this.footway?.remove(cell)
    this.refresh=0
    this.illumination.dirty=true
  }

  private createMesh(g:THREE.BufferGeometry,mat:THREE.Material,label:string,n:number,shadow:boolean) {
    const m=new THREE.InstancedMesh(g,mat,n)
    m.frustumCulled=false
    m.receiveShadow=m.castShadow=shadow
    m.setColorAt(0,this.color)
    m.visible=false
    m.count=0
    m.name=label
    this.scene.add(m)
    return m
  }
  private acquire(kind:number,near:boolean) {
    const key=kind*2+(near?0:1)
    let mesh=this.groups.get(key)
    if(mesh)return mesh
    mesh=this.createMesh(hardware(kind,near),this.material,LABELS[kind]+(near?'':' distant'),
      near?63:this.max,near&&!this.low)
    this.groups.set(key,mesh)
    return mesh
  }
  private spill(site:Site) {
    if(this.pools.count>=this.pools.instanceMatrix.count) return
    const si=Math.sin(site.yaw),co=Math.cos(site.yaw)
    const isLamp=site.kind===LAMP
    const offset=isLamp?4.1:3.74
    const x=site.x-offset*co,z=site.z+offset*si
    const width=isLamp?8:3.87,length=isLamp?10.5:6.3
    const y=terrain(x,z),sx=terrain(x+1,z)-y,sz=terrain(x,z+1)-y
    this.matrix.set(co*width,0,si*length,x,
      (co*sx-si*sz)*width,1,(si*sx+co*sz)*length,y+.084,
      -si*width,0,co*length,z,0,0,0,1)
    this.pools.setColorAt(this.pools.count,this.color.setRGB(isLamp?-1:site.phase,0,0))
    this.pools.setMatrixAt(this.pools.count++,this.matrix)
  }
  private upload(mesh:THREE.InstancedMesh) {
    mesh.visible=mesh.count>0
    if(!mesh.count)return
    for(const attr of [mesh.instanceColor!,mesh.instanceMatrix]) {
      attr.clearUpdateRanges()
      attr.addUpdateRange(0,mesh.count*attr.itemSize)
      attr.needsUpdate=true
    }
  }
  private populate(camera:THREE.PerspectiveCamera) {
    const p=camera.position
    this.last.copy(p); this.rotation.copy(camera.quaternion)
    const distant=(this.low?158:this.high?365:263)**2
    const near=(this.low?26:this.high?81:53)**2
    const small=(this.low?37:this.high?104:76)**2
    this.choice.length=this.contacts.length=0
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    this.footway?.populate(camera,this.frustum)
    for(const [cell,list] of this.sites) {
      if(cellDist2(cell,p.x,p.z)>distant)continue
      for(const s of list) {
        const tall=s.kind<=LAMP
        const y=s.y+(tall?4.3:1.)
        const dist=distanceSq(p.x,p.z,s.x,s.z)+(p.y-y)**2
        if(dist>(tall||s.kind===CART?distant:small))continue
        this.sphere.center.set(s.x,y,s.z)
        this.sphere.radius=tall?15+clamp(dist/1500,0,28):9
        if(!this.frustum.intersectsSphere(this.sphere))continue
        s.distance=dist
        this.choice.push(s)
      }
    }
    this.choice.sort((a,b)=>a.distance-b.distance)
    for(const mesh of this.groups.values()) mesh.count=0
    this.pools.count=0
    this.targets.begin()
    let remaining=this.max,close=this.low?5:this.high?23:13
    const closeDetail=(this.low?12:this.high?38:25)**2
    for(const s of this.choice) {
      if(remaining--<=0)break
      const tall=s.kind<=LAMP
      const detailed=s.kind>=BICYCLE||s.kind===PARKING||s.kind===STOP
      const lod=tall?s.distance<near&&close-- > 0:!detailed||s.distance<closeDetail
      const mesh=this.acquire(s.kind,lod)
      if(mesh.count>=mesh.instanceMatrix.count)continue
      this.matrix.makeRotationY(s.yaw).setPosition(s.x,s.y,s.z)
      if(s.kind===PLANTER)this.matrix.elements[5]=.93+.16*s.style
      mesh.setColorAt(mesh.count,this.color.setRGB(s.phase,s.style,s.kind))
      mesh.setMatrixAt(mesh.count++,this.matrix)
      if(tall)this.targets.show(s)
      if(s.distance<66**2)this.contacts.push(s)
      if(tall && s.distance<217**2)this.spill(s)
    }
    for(const mesh of this.groups.values())this.upload(mesh)
    this.upload(this.pools)
  }

  update(dt:number,camera:THREE.PerspectiveCamera,shadows:ContactShadows) {
    this.illumination.update(camera.position,this.sites.values())
    if((this.refresh-=dt)<=0||camera.position.distanceToSquared(this.last)>31||
      Math.abs(camera.quaternion.dot(this.rotation))<.998) {
      this.populate(camera)
      this.refresh=.35
    }
    this.pools.visible=this.pools.count>0 && lightCycle.night.value+lightCycle.storm.value*.09>.01
    for(const s of this.contacts) {
      const w=s.kind===CART?1.63:s.kind===BIN||s.kind===BENCH?.69:s.kind===NEWS?.58:s.kind===HYDRANT?.36:
        s.kind===PLANTER?.78:s.kind===COLLECTION?.59:.45
      const l=s.kind===CART?.97:s.kind===NEWS?1.06:s.kind===BENCH?1.41:s.kind===BICYCLE?1.53:s.kind===RACK?.77:w
      shadows.add(s.x,s.y,s.z,s.yaw,w,l,.56)
    }
  }
  dispose(){
    this.targets.begin()
    this.sites.clear()
    this.footway?.dispose()
    this.illumination.dispose()
    for(const mesh of [...this.groups.values(),this.pools]) {
      mesh.removeFromParent(); mesh.geometry.dispose(); mesh.dispose()
    }
    this.groups.clear()
    this.material.dispose(); this.poolMaterial.dispose()
  }
}
