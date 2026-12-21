import * as T from 'three'
import {lightCycle, SUN} from '../../../environment'
import type {Details} from '../batch'
import {tau, type P, type Model, type Work} from './fabric'

// Circle fits to the water outline and pedestrian rings in OSM tile (-2,3),
// expressed along the axes of the Arch. The water mesh supplied by World
// stays in place, including mirror reflections and the player's wake.
const U=-.04834,V=55.00988
const rim=11.721, inner=11.237, outer=12.089
const iron=0x303935, bronze=0x817055

const compass=(a:number,r:number)=>[U+r*Math.cos(a), V+r*Math.sin(a)] as const
function point(m:Model,a:number,r:number,height:number):P{
  const [x,z]=compass(a,r)
  return [x,m.ground(x,z)+height,z]
}

/** Circular masonry seats and coping conform to the same terrain triangles
 * as the live water. Collision follows the seating surface, including the
 * opening of the ring. The existing water wake stays active. */
function band(m:Model,g:Details,start:number,end:number,n:number,
              rows:number[][],seat?:[number,number,number]){
  const da=(end-start)/n
  const edge=(a:number,row:number[])=>point(m,a,row[0],row[1])
  for(let i=0;i<n;i++){
    const a=start+i*da,b=a+da
    for(let j=1;j<rows.length;j++){
      const low=rows[j-1],high=rows[j]
      g.face(edge(a,low),edge(b,low),edge(b,high),high[2],edge(a,high))
    }
  }
  const closed=end-start>tau-.001
  if(!closed){
    for(const a of [start,end]){
      // The cap is a triangle fan from the inner bottom of the return.
      const p=edge(a,rows[0])
      for(let i=2;i<rows.length;i++)g.face(p,edge(a,rows[i-1]),edge(a,rows[i]),0x948c81)
    }
  }
  if(!seat)return
  const [r0,r1,y]=seat
  const points:number[]=[],heights:number[]=[]
  for(const r of [r1,r0])for(let i=0;i<(closed?n:n+1);i++){
    const a=r===r0?end-i*da:start+i*da
    const [x,h,z]=point(m,a,r,y)
    points.push(x,z)
    heights.push(h)
  }
  const form=m.site.poly(points,Math.min(...heights)-.73,Math.max(...heights),heights)
  if(closed)Object.assign(form,{holes:[n]})
}

/** A single draw for a ballistic spray field. Quads stretch along projected
 * velocity, then widen and break up on descent. Splash positions and nozzle
 * bases both follow the actual water surface, even on sloped DEM cells. */
function* sprayMesh(m:Model){
  const start:number[]=[],end:number[]=[],traits:number[]=[]
  let seed=442932
  function random(){seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296}
  function drop(phase:number,a:number,r:number,b:number,s:number,height:number,size:number,alpha:number,base=.25){
    start.push(...point(m,a,r,base))
    end.push(...point(m,b,s,.219))
    traits.push(phase,height,size,alpha)
  }
  // Neighbouring segments of a pressure jet share projected endpoints
  // and tangents. Their negative optical weight selects one continuous
  // ribbon in the same draw as the detached spray.
  function stream(a:number,r:number,b:number,s:number,height:number,size:number,alpha:number,base:number){
    for(let i=0;i<36;i++)drop(i/36,a,r,b,s,height,size,-alpha,base)
  }
  // Independent nozzles supply a denser shaft, intermediate arcs and mist.
  for(let i=0;i<17;i++){
    if(i%5===0)yield
    const a=i*tau/17,b=(i+.17)*tau/17
    stream(a,.092,b,.526+.362*random(),4.117+.496*random(),.053,.39,.447)
    for(let j=0;j<75;j++){
      const phase=(j+random())/75
      const height=4.6+.36*Math.cos(3*a)+.43*random()
      drop(phase,a,.075+.066*random(),b+.23*(random()-.5),.375+random()*.92,height,.016+random()*.032,.59,.447)
    }
  }
  for(let i=0;i<12;i++){
    if(i%4===0)yield
    const a=i*tau/12
    stream(a,2.18,a,5.217,1.591,.024,.61,.292)
    for(let j=0;j<82;j++){
      drop((j+.42*random())/82,a,2.18,a+.021*(random()-.5),5.07+.29*random(),1.54+random()*.103,.009+random()*.013,.84,.292)
    }
    for(let j=0;j<27;j++){
      drop(random(),a+.035*(random()-.5),5.23,a+.111*(random()-.5),4.83+random()*.88,.07+random()*.23,.018+random()*.038,.53)
    }
  }
  for(let j=0;j<414;j++){
    const a=tau*random()
    drop(random(),a,.119,a,.4+1.61*random(),2.45+2.87*random(),.094+.113*random(),.049,.424)
  }
  yield
  const geometry=new T.InstancedBufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,1,-1,0,1,1,0,-1,1,0],3))
  geometry.setIndex([0,1,2,0,2,3])
  geometry.setAttribute('nozzle',new T.InstancedBufferAttribute(new Float32Array(start),3))
  geometry.setAttribute('splash',new T.InstancedBufferAttribute(new Float32Array(end),3))
  geometry.setAttribute('dropData',new T.InstancedBufferAttribute(new Float32Array(traits),4))
  geometry.instanceCount=traits.length/4
  geometry.boundingSphere=new T.Sphere(new T.Vector3(U,m.ground(U,V)+1.85,V),7.25)
  const clock={value:0}
  const material=new T.ShaderMaterial({
    transparent:true,depthWrite:false,fog:true,
    uniforms:{...T.UniformsUtils.clone(T.UniformsLib.fog),...lightCycle,clock,sun:{value:SUN}},
    vertexShader:`
      #include <common>
      #include <fog_pars_vertex>
      uniform float clock,storm,night;
      uniform vec3 sun;
      attribute vec3 nozzle,splash;
      attribute vec4 dropData;
      varying vec2 vDroplet;
      varying vec4 vLight;
      void main(){
        float h=dropData.y;
        bool pressure=dropData.w<0.;
        float t=pressure?dropData.x+(position.y+1.)/72.:fract(dropData.x+clock*inversesqrt(8.*h/9.81));
        float rise=4.*t*(1.-t);
        vec3 dst=splash;
        dst.x+=h*(.029+.062*storm)*sin(clock*.94+(pressure?0.:dropData.x*.14));
        vec3 p=mix(nozzle,dst,t);
        p.y+=rise*h*(1.+.022*sin(clock*3.1+.94*h));
        vec3 velocity=dst-nozzle+vec3(0.,4.*(1.-2.*t)*h,0.);
        vec4 mvPosition=modelViewMatrix*vec4(p,1.);
        vec2 across=(modelViewMatrix*vec4(velocity,0.)).xy;
        vec2 ax=normalize(across+vec2(.0001));
        vec2 side=vec2(ax.y,-ax.x);
        float size=dropData.z*(.71+1.01*t*t)+min(.053,max(0.,-mvPosition.z)*.00047);
        float tail=size+.0078*length(across);
        mvPosition.xy+=position.x*side*size;
        if(!pressure)mvPosition.xy+=position.y*ax*tail;
        vDroplet=vec2(position.x,pressure?t:position.y);
        vec3 eye=normalize(cameraPosition-(modelMatrix*vec4(p,1.)).xyz);
        float forward=pow(max(0.,dot(eye,-sun)),5.);
        float glitter=(pressure?.641+.179*sin(76.*t-31.*clock):.77+.37*sin(813.*dropData.x+3.3*clock))+forward*.96;
        vec3 light=mix(vec3(.89,1.12,1.28),vec3(.171,.237,.337),night);
        vLight=vec4(light*glitter*(1.-.39*storm),dropData.w);
        gl_Position=projectionMatrix*mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader:`
      #include <common>
      #include <fog_pars_fragment>
      varying vec2 vDroplet;
      varying vec4 vLight;
      void main(){
        float r=dot(vDroplet,vDroplet);
        float foggy=1.-smoothstep(.058,.92,r);
        float alpha=vLight.a*foggy;
        vec3 color=vLight.rgb;
        if(vLight.a<0.){
          float x=abs(vDroplet.x),t=vDroplet.y;
          float jet=1.-smoothstep(.65,1.,x);
          float rim=1.-smoothstep(.018,.19,abs(x-.57));
          color+=vec3(.39,.46,.48)*rim;
          alpha=-vLight.a*jet*(1.-.86*smoothstep(.35,.89,t));
        }
        gl_FragColor=vec4(color,alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  })
  const spray=new T.Mesh(geometry,material)
  spray.name='Washington Square central jet, mist and twelve satellite nozzles'
  spray.castShadow=spray.receiveShadow=false
  spray.visible=false
  m.site.root.add(spray)
  const [x,z]=m.site.point(U,V)
  return {update(t:number,p?:T.Vector3){
    clock.value=t
    spray.visible=!!p&&Math.hypot(p.x-x,p.z-z,p.y-m.site.y)<254
  }}
}

export function fountain(m:Model){
  // The polygon's longest chord dips inside its fitted radius by .44 m.
  // The sloping inner granite face covers that difference without a new lake.
  band(m,m.main.stone,0,tau,96,[
    [inner,.096,0x494e4f],[inner,.27,0x777779],[inner+.084,.381,0x918f8b],
    [inner+.084,.431,0x676964],[inner+.034,.468,0xb4afa5],
    [inner+.074,.505,0xaaa9a7],[outer-.044,.505,0xb4aeaa],[outer,.463,0xa49e98],
    [outer,.383,0x8e8986],[outer-.064,.36,0x5d5d5c],[outer-.064,-.034,0x7c7974]
  ],[inner+.038,outer,.505])
  const pump=m.ground(U,V)
  m.main.steel.cylinder(U,pump+.203,V,.483,.351,iron,24)
  m.main.steel.cylinder(U,pump+.399,V,.268,.109,bronze,18)
  for(let i=0;i<12;i++){
    const [x,z]=compass(i*tau/12,2.18)
    m.main.steel.cylinder(x,m.ground(x,z)+.203,z,.126,.216,bronze,8)
  }
  for(let i=0;i<4;i++){
    const start=i*tau/4+.296,end=(i+1)*tau/4-.296
    // Leave each of the four radial paths unobstructed.
    band(m,m.main.stone,start,end,24,[
      [22.32,-.02,0x746e67],[22.32,.277,0x928779],[22.266,.31,0x796e60],
      [22.266,.426,0xb5aa9f],[22.314,.47,0xc1b9ab],[22.971,.47,0xbcb4a8],
      [23.015,.421,0xaba191],[23.015,.299,0x8a8175],[22.96,-.02,0x968e85]
    ],[22.28,23.0,.47])
    for(const a of [start,end])lantern(m,a,24.12)
  }
  return sprayMesh(m)
}

function lantern(m:Model,a:number,r:number){
  const [x,z]=compass(a,r),y=m.ground(x,z),g=m.main.steel
  for(const [h,radius,len,tone] of [
    [.069,.294,.198,iron],[.23,.236,.159,iron],[.61,.174,.716,iron],[.978,.193,.101,iron],
    [1.107,.142,.178,bronze],[2.456,.077,2.74,iron],[3.77,.112,.283,iron],
    [3.95,.177,.117,bronze],[4.071,.213,.118,iron],[4.627,.28,.116,iron],
    [4.751,.149,.136,iron],[4.865,.055,.169,bronze],
  ])g.cylinder(x,y+h,z,radius,len,tone,8)
  g.cylinder(x,y+4.346,z,.191,.473,0xd9d4bc,8)
  m.main.glow.cylinder(x,y+4.346,z,.196,.464,0xffdfaa,8)
  for(let k=0;k<6;k++){
    const dx=.209*Math.cos(k*tau/6),dz=.209*Math.sin(k*tau/6)
    g.beam([x+dx,y+4.118,z+dz],[x+dx*1.185,y+4.576,z+dz*1.185],.029,iron)
  }
}

/** Inlaid plaza bands are flush with the existing paving. The marked rings
 * stay off the pedestrian and water meshes. */
export function plaza(m:Model,g:Work){
  for(const [r,w,c] of [[rim+.66,.132,0x736d66],[14.48,.099,0x9e9586],[21.31,.163,0x7b7368],[23.732,.107,0x918574]]){
    band(m,g.stone,0,tau,128,[[r,.015,c],[r+w,.015,c]])
  }
  for(let i=0;i<64;i++){
    const a=i*tau/64
    const innerEdge=point(m,a,inner+.073,.506),outerEdge=point(m,a,outer-.045,.506)
    g.stone.beam(innerEdge,outerEdge,.014,0x635f55)
  }
}
