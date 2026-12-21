import * as T from 'three'
import { lightCycle } from '../../../environment'
import type { Site } from '../batch'
import type { Harbor } from './plan'

/** A 1:1.9 ensign, cut into a wind-driven surface attached along the hoist. */
export function flag(site:Site,name:Harbor) {
  const liberty=name==='liberty'
  const w=liberty?7.92:6.24,h=w/1.9
  const geometry=new T.PlaneGeometry(w,h,27,14)
  const p=geometry.getAttribute('position') as T.BufferAttribute,uv=geometry.getAttribute('uv')
  p.setUsage(T.DynamicDrawUsage)
  ;(geometry.getAttribute('normal') as T.BufferAttribute).setUsage(T.DynamicDrawUsage)
  const material=new T.MeshStandardMaterial({side:T.DoubleSide,roughness:.85})
  material.onBeforeCompile=shader=>{
    shader.uniforms.harborNight=lightCycle.night
    shader.vertexShader='varying vec2 banner;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nbanner=uv;')
    shader.fragmentShader='varying vec2 banner; uniform float harborNight;\n'+shader.fragmentShader
    shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      vec3 ivory=vec3(.831,.779,.71);
      vec3 crimson=vec3(.494,.019,.036);
      vec3 blue=vec3(.028,.054,.123);
      float stripe=(1.-banner.y)*13.;
      float filterWidth=min(.49,fwidth(stripe));
      float aliasGuard=smoothstep(.28,1.,fwidth(stripe));
      float edge=.5+.5*cos(3.14159*(stripe-.5));
      float parity=mix(smoothstep(.5-filterWidth,.5+filterWidth,edge),.5,aliasGuard);
      vec3 fabric=mix(ivory,crimson,parity);
      vec2 field=vec2(banner.x/.4,stripe/7.);
      if(max(field.x,field.y)<1.) {
        vec2 grid=field*vec2(12.,10.);
        float row=clamp(floor(grid.y+.5),1.,9.);
        float odd=mod(row,2.);
        float column=clamp(2.*floor((grid.x-odd+1.)*.5)+odd,2.-odd,10.+odd);
        vec2 delta=grid-vec2(column,row);
        delta.x*=.76*10./(.53846*12.);
        float angle=atan(delta.x,-delta.y);
        float wave=cos(5.*angle);
        float extent=.374*(.71+.29*wave);
        float blur=max(.014,length(fwidth(grid))*.38);
        float star=1.-smoothstep(extent-blur,extent+blur,length(delta));
        fabric=mix(blue,ivory,mix(star,.079,smoothstep(.24,.9,blur)));
      }
      diffuseColor.rgb*=fabric;
    `).replace('#include <opaque_fragment>',
      'outgoingLight+=harborNight*diffuseColor.rgb*.56;\n#include <opaque_fragment>')
  }
  const m=new T.Mesh(geometry,material)
  m.position.set(liberty?-.63:.35,liberty?30.84:29.24,liberty?-176.83:36.43)
  m.rotation.y=liberty?-.34:.56
  m.name='Harbor flag'
  m.castShadow=false
  m.receiveShadow=true
  geometry.boundingSphere=new T.Sphere(new T.Vector3(w*.5,-h*.5,0),w)
  site.root.add(m)

  function update(time:number,distance:number) {
    m.visible=distance<1260
    if(!m.visible)return
    const t=time*(1+.43*lightCycle.storm.value)
    const gust=.57+.24*Math.sin(t*1.67)+.162*Math.sin(t*.68)
    for(let i=0;i<p.count;i++){
      const x=uv.getX(i),v=1-uv.getY(i)
      const wave=x*10.78-4.91*t+1.13*v+.36*Math.sin(6.81*x+v+2.31*t)
      const free=x*(.12+v*.41)+.22*x*x
      const y=-h*v-.54*Math.sin(1.42*x)*(.96-.59*gust)+.102*x*Math.cos(wave)
      const z=x*(.539+.841*gust)*Math.sin(wave)+.21*x*Math.cos(2.43*wave-.51*t)+.19*free
      p.setXYZ(i,.102+x*w*(.949-.037*gust)-.113*x*Math.sin(wave*2),y,z)
    }
    p.needsUpdate=true
    geometry.computeVertexNormals()
  }
  update(0,0)
  return update
}
