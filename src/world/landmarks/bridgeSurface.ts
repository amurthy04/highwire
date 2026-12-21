import { BufferAttribute, BufferGeometry, Color, DoubleSide, Mesh, MeshBasicMaterial, MeshStandardMaterial, ShaderMaterial, UniformsLib, UniformsUtils, Vector4 } from 'three'
import { lightCycle } from '../../environment'
import type { PackedBridgeMesh } from './bridgeStructure'

/** Project detail in bridge metres so a course of stone or a paint chip
 * retains its physical size from a footing to the top of a tower. */
type Finish = 'steel'|'masonry'|'asphalt'
export function bridgeMesh(batch: PackedBridgeMesh, metalness=.27, roughness=.64, unlit=false) {
  const g=new BufferGeometry()
  g.setIndex(new BufferAttribute(batch.ix,1))
  g.setAttribute('position',new BufferAttribute(batch.p,3))
  g.setAttribute('normal',new BufferAttribute(batch.n,3,true))
  g.setAttribute('color',new BufferAttribute(batch.c,3,true))
  const material=unlit?new MeshBasicMaterial({vertexColors:true,side:DoubleSide}):
    new MeshStandardMaterial({vertexColors:true,metalness,roughness,side:DoubleSide})
  const mesh=new Mesh(g,material)
  mesh.castShadow=mesh.receiveShadow=!unlit
  return mesh
}

export function structure(batch: PackedBridgeMesh, finish: Finish, width:number) {
  const m = bridgeMesh(batch,finish==='steel'?.37:.01,finish==='steel'?.57:.86)
  const mat=m.material as MeshStandardMaterial
  mat.name='Bridge • '+finish
  mat.onBeforeCompile=shader=>{
    shader.uniforms.bridgeRain=lightCycle.storm
    shader.uniforms.bridgeWidth={value:width}
    shader.uniforms.bridgePaint={value:new Color(0xc6b99d)}
    shader.vertexShader='varying vec3 vBridge; varying vec3 vBridgeNormal;\n'+shader.vertexShader
      .replace('#include <begin_vertex>',`
        #include <begin_vertex>
        vBridge=position;
        vBridgeNormal=normal;
      `)
    shader.fragmentShader=`
      varying vec3 vBridge;
      varying vec3 vBridgeNormal;
      uniform float bridgeRain;
      uniform float bridgeWidth;
      uniform vec3 bridgePaint;
      float bridgeHash(vec2 p){
        vec3 q = fract(p.xyx*vec3(.1031,.11369,.13787));
        q+=dot(q,q.yzx+19.19);
        return fract((q.x+q.y)*q.z);
      }
      float bridgeNoise(vec2 p) {
        vec2 f=fract(p),i=floor(p);
        f=f*f*(3.0-2.0*f);
        return mix(mix(bridgeHash(i),bridgeHash(i+vec2(1,0)),f.x),
          mix(bridgeHash(i+vec2(0,1)),bridgeHash(i+vec2(1)),f.x),f.y);
      }
      float bridgeGroove(float dist,float width,float du) {
        float w=max(.0002,du*.66);
        return (1.-smoothstep(width-w,width+w,dist))*min(1.,width/w*2.);
      }
    `+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      vec3 dim=abs(vBridgeNormal);
      vec2 p=dim.y>max(dim.x,dim.z)?vBridge.xz:
             (dim.x>dim.z?vBridge.zy:vBridge.xy);
      float du=max(fwidth(p.x),fwidth(p.y));
      float wet=bridgeRain*(.23+.77*dim.y);
      float variation=bridgeNoise(p*.35);
      float grain=(bridgeHash(floor(p*145.))-.50)*(1.-smoothstep(.004,.035,du));
      float drain=bridgeNoise(p*vec2(2.24,.27));
      diffuseColor.rgb*=(.83+.21*variation+.15*drain+.27*grain)*(1.-.19*wet);
      ${finish==='masonry'?`
        // Hand-set limestone blocks with staggered joints and rain streaks.
        float row=floor(p.y/.774);
        vec2 course=vec2(p.x+(mod(row,2.)-.5)*.84,p.y);
        vec2 cell=course/vec2(1.768,.774);
        vec2 seam=abs(fract(cell+.5)-.5)*vec2(1.768,.774);
        float groove=bridgeGroove(min(seam.x,seam.y),.014,du);
        float band=bridgeGroove(min(seam.x,seam.y),.038,du);
        float block=bridgeHash(floor(cell));
        float stain=bridgeNoise(p*vec2(7.,.42));
        diffuseColor.rgb*=.79+.25*block+.15*stain+.15*band-.61*groove;
      `:finish==='asphalt'?`
        // OSM carriageways and sidewalks sit 8 cm above the structural
        // surface. These marks remain visible through gaps and at far LOD.
        if(diffuseColor.r>diffuseColor.b*2.1){
          float board=floor(p.x/.218);
          float wood=bridgeNoise(p*vec2(56.,2.6));
          float groove=bridgeGroove(abs(fract(p.x/.218+.5)-.5)*.218,.0085,du);
          diffuseColor.rgb*=.74+.19*bridgeHash(vec2(board,3.))+.29*wood-.47*groove;
        }else{
        float repeatLane=max(1.,round(bridgeWidth/7.));
        float lane=bridgeWidth*.5/repeatLane;
        float center=abs(vBridge.z);
        float outside=abs(center-bridgeWidth*.5+.61);
        float dashed=bridgeGroove(abs(fract(center/lane+.5)-.5)*lane,.064,du);
        dashed*=1.-smoothstep(.28,.34,fract(vBridge.x/11.8));
        float paint=max(dashed,bridgeGroove(outside,.084,du));
        diffuseColor.rgb=mix(diffuseColor.rgb,bridgePaint*.64,paint*.78*max(0.,vBridgeNormal.y));
        float crack=bridgeGroove(abs(fract(p.x/27.+.5)-.5)*27.,.034,du);
        diffuseColor.rgb*=1.-.46*crack;
        }
      `:`
        // Broad paint variation and narrow runoff lines on painted steel.
        float streak=bridgeNoise(p*vec2(16.,.79));
        float edge=bridgeGroove(abs(fract(p.y/2.25+.5)-.5)*2.25,.014,du);
        diffuseColor.rgb*=.89+.22*streak-.19*edge;
      `}
    `).replace('#include <roughnessmap_fragment>',`
      #include <roughnessmap_fragment>
      roughnessFactor=clamp(roughnessFactor+.09*(variation-.5)-.49*wet,.16,.95);
    `)
  }
  mat.customProgramCacheKey=()=> 'crossings-3-'+finish
  return m
}

/** A 9 cm suspender is usually far narrower than a pixel. Widen its
 * rasterization footprint and scale its opacity by the projected coverage.
 * This keeps the fine wire runs continuous in motion and at a distance. */
export function bridgeWires(batch:PackedBridgeMesh){
  const g=new BufferGeometry()
  g.setIndex(new BufferAttribute(batch.ix,1))
  g.setAttribute('position',new BufferAttribute(batch.p,3))
  g.setAttribute('strand',new BufferAttribute(batch.n,4,true))
  g.setAttribute('color',new BufferAttribute(batch.c,3,true))
  const screen=new Vector4()
  const pixel={value:1/768}
  const mat=new ShaderMaterial({
    transparent:true,depthWrite:false,side:DoubleSide,forceSinglePass:true,
    fog:true,vertexColors:true,
    uniforms:{...UniformsUtils.clone(UniformsLib.fog),uPixel:pixel,uNight:lightCycle.night,uStorm:lightCycle.storm},
    vertexShader:`
      #include <common>
      #include <fog_pars_vertex>
      #include <logdepthbuf_pars_vertex>
      uniform float uPixel;
      attribute vec4 strand;
      varying vec3 vDye;
      varying vec2 vFill;
      void main(){
        vDye=color;
        vec4 mvPosition=modelViewMatrix*vec4(position,1.);
        vec3 axis=mat3(modelViewMatrix)*strand.xyz;
        vec3 side=cross(axis,mvPosition.xyz);
        side*=inversesqrt(max(dot(side,side),1e-8));
        float halfWidth=abs(strand.w)*.2;
        float minimum=1.34*uPixel*abs(mvPosition.z)/projectionMatrix[1][1];
        float projected=max(halfWidth,minimum);
        vFill=vec2(sign(strand.w),halfWidth/projected);
        mvPosition.xyz+=side*vFill.x*projected;
        gl_Position=projectionMatrix*mvPosition;
        #include <logdepthbuf_vertex>
        #include <fog_vertex>
      }
    `,
    fragmentShader:`
      #include <common>
      #include <fog_pars_fragment>
      #include <logdepthbuf_pars_fragment>
      uniform float uNight;
      uniform float uStorm;
      varying vec3 vDye;
      varying vec2 vFill;
      void main(){
        #include <logdepthbuf_fragment>
        float across=abs(vFill.x);
        float aa=clamp(fwidth(vFill.x)*.62,.01,.81);
        float alpha=(1.-smoothstep(1.-aa,1.,across))*min(1.,vFill.y*1.45);
        float glint=exp(-25.*(vFill.x-.48)*(vFill.x-.48));
        vec3 c=vDye*(.48+.29*sqrt(max(0.,1.-across*across)))+vec3(.097,.093,.079)*glint;
        c*=(1.-.76*uNight)*(1.-.34*uStorm);
        gl_FragColor=vec4(c,alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  })
  const mesh=new Mesh(g,mat)
  mesh.onBeforeRender=renderer=>{
    renderer.getCurrentViewport(screen)
    pixel.value=1/Math.max(1,screen.w)
  }
  mesh.name='Bridge suspension wires'
  return mesh
}
