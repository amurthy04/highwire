import * as THREE from 'three'
import {treeProfiles} from './canopyData'
import {clamp, mix, rng, TAU} from './math'
import {cross, dot, minus, norm, plus, times, type V3} from './sculpt'
import type {Fork} from './branch'

/** Matched tree meshes for the street renderer and offline distant views.
 * One mesh and one material per growth habit, independent of the tree count.
 * All lengths here are metres before the individual tree scale is applied. */
export const ARBOR_COUNT=5
const UP:V3=[0,1,0], FRONT:V3=[0,0,1]
const shift=(a:V3,b:V3,t:number)=>plus(a,times(b,t))
const lerp=(a:V3,b:V3,t:number)=>shift(a,minus(b,a),t)
const point=(row:number[],i=0):V3=>[row[i],row[i+1],row[i+2]]
const radial=(angle:number,y=0):V3=>[Math.cos(angle),y,Math.sin(angle)]
type Node=[V3,number]

export function arborGeometry(profile:number,mid:boolean,forks?:Fork[]) {
  const pos:number[]=[],normal:number[]=[],uv:number[]=[],color:number[]=[],sprout:number[]=[],index:number[]=[]
  // Every offshoot and spray descending from the same fork shares its
  // hinge. The centre leader has no hinge, even under a direct hit.
  const hinge:number[]=[],bases:V3[]=[]
  let limbId=-1
  function branch(base:V3,elbow:V3,tip:V3,second:V3,radius:number){
    limbId=bases.length
    bases.push(base)
    forks?.push({base,elbow,tip,second,radius})
  }
  const bark=[0,1,2,0,3][profile]
  const rand=rng(101+profile*17)
  // Differentiate paired terminal shoots. Both tiers carry each main
  // fork to the same place, so a gap in the silhouette survives a cut.
  const clusters=treeProfiles[profile]?.crown.map((row,i)=>{
    const centre=point(row)
    if(i<24){
      const pair=i>>1
      const turn=profile*1.97+pair*4.19
      const reach=.98+.15*Math.cos(turn)+.054*Math.sin(row[5])
      centre[0]*=reach
      centre[2]*=reach
      centre[1]+=.39*Math.sin(turn)+.18*Math.cos(row[5])
    }
    return centre
  })

  // Precompute the open sky over each shoot, once per shared mesh. The
  // fitted clumps are translucent ellipsoids with a soft edge. Overhead
  // neighbours reduce the light on a shoot without darkening exposed tips.
  function exposure(p:V3) {
    if(!clusters)return 1
    let density=0
    for(let i=0;i<clusters.length;i++){
      const centre=clusters[i],h=centre[1]-p[1]
      if(h<-.88)continue
      const dx=p[0]-centre[0],dz=p[2]-centre[2]
      const radius=treeProfiles[profile].crown[i][3]
      const weight=1-(dx*dx+dz*dz+.50*h*h)/(2.6*radius*radius)
      if(weight>0)density+=weight*weight*clamp(h+.88)
    }
    return 1/(1+.8*density)
  }

  // The w component separates opaque wood from the alpha-tested sprays.
  // Wood carries a lengthwise tangent for the scanned bark normal field.
  // Sprays carry a bend weight, phase and exposure to the sky.
  function vertex(p:V3,n:V3,u:number,v:number,shade:number,detail:V3,kind:number,warmth=0){
    pos.push(...p)
    normal.push(...n)
    uv.push(u,v)
    color.push(shade*(1+warmth),shade,shade*(1-.86*warmth))
    sprout.push(...detail,kind)
    const base=bases[limbId]
    if(base)hinge.push(base[0],base[1],base[2],limbId+1)
    else hinge.push(0,0,0,0)
  }

  /** Transport each ring's basis along the branch. Shared rings keep the
   * elbow closed and the texture, lighting and wind continuous at a bend. */
  function limb(nodes:Node[],sides:number,trunk=false) {
    let right:V3=FRONT,prev=0,metres=0
    const period=trunk?[1.22,1.50,1.08,1.14,1.55][profile]:.78
    for(let k=0;k<nodes.length;k++) {
      const [p,r]=nodes[k]
      const [a,ra]=nodes[Math.max(0,k-1)],[b,rb]=nodes[Math.min(nodes.length-1,k+1)]
      const axis=norm(minus(b,a))
      if (Math.abs(dot(axis,right))>.98)right=Math.abs(axis[1])<.87?UP:FRONT
      const next=cross(axis,right)
      const side=norm(next)
      right=cross(side,axis)
      const slope=(ra-rb)/Math.max(.001,Math.hypot(...minus(b,a)))
      metres+=Math.hypot(...minus(p,a))
      const start=pos.length/3
      const base=trunk?clamp(1-p[1]*1.8):0
      const flare=base*base
      for(let j=0;j<=sides;j++) {
        const alpha=j/sides*TAU
        const ray=plus(times(right,Math.cos(alpha)),times(side,Math.sin(alpha)))
        const ridge=Math.cos(alpha*5+.24*p[1]+profile*3)*.66+Math.sin(alpha*3-.46*p[1])*.34
        const foot=Math.max(0,ridge)
        const radius=r*(1+ridge*(trunk?.071:.025)+foot*foot*(.88*flare+.36*base))
        const n=norm(shift(ray,axis,slope))
        const ao=trunk?.98-.48*base+.09*ridge:mix(.86,.64,clamp((p[1]-2)*.18))
        vertex(shift(p,ray,radius),n,j/sides,-metres/period,ao,axis,-1-bark)
        if(j&&k)index.push(prev+j-1,prev+j,start+j,prev+j-1,start+j,start+j-1)
      }
      prev=start
    }
  }

  /** The UV origin of every spray is the shoot's woody end. A bent midrib,
   * curled outer leaflets and an independent tip flutter keep close foliage
   * volumetric from above and below. Silhouette anchors match the mid LOD. */
  function spray(origin:V3,axis:V3,side:V3,span:number,reach:number,tuft:number,
    facing:V3,shade:number,phase:number,extra=false,offshoot=false) {
    const face=norm(cross(side,axis))
    const bend=(.117+.088*Math.sin(phase))*reach
    const droop=reach*(tuft===3?.10:.14+.12*Math.cos(phase))
    const first=pos.length/3
    const div=mid||extra?1:2
    let stem=origin
    for(let j=0;j<=div;j++)for(let i=0;i<=div;i++) {
      const u=i/div, v=j/div, x=2*u-1
      const w=x*span
      const delta=plus(times(axis,reach*(v-.026)),times(side,w))
      const p=shift(plus(origin,delta),face,bend*4*v*(1-v)-.28*w*x*v)
      p[1]-=droop*(x*x*.54*v+v*v)
      // Round the normal field over each cluster, independent of the
      // planes carrying the leaves. Darken sheltered axils and cool them
      // relative to the new growth at the exposed ends of the branches.
      const outward=shift(facing,delta,1.33/Math.max(.65,reach))
      const n=norm(shift(outward,UP,.25+.27*v))
      const open=exposure(p)
      const sky=clamp(.19+.28*n[1]+.55*open)
      const ao=shade*(.70+.34*v+.09*n[1])*(.68+.48*open)
      const warmth=.13*Math.sin(2.7*phase)+.28*(sky-.58)
      if(i===1&&j===1)stem=p
      const flex=offshoot?.5+.5*v:v
      vertex(p,n,(tuft%2+u)*.5,((tuft>>1)+1-v)*.5,ao,[flex,phase,sky],1,warmth)
      const q=first+j*(div+1)+i
      if(i&&j)index.push(q-div-2,q-div-1,q,q-div-2,q,q-1)
    }
    return stem
  }

  function broadleaf(){
    const {wood,crown}=treeProfiles[profile]
    const trunk:Node[]=[[[0,-.29,0],.234],[[0,.025,0],.25],[[.006,.185,.008],.197]]
    for(let i=0;i<7;i++)trunk.push([point(wood[i],3),wood[i][7]])
    limb(mid?[trunk[0],trunk[3],trunk[5],trunk[7],trunk[9]]:trunk,mid?6:17,true)

    // Stagger the crotches along the central leader. The generated skeleton
    // groups three boughs per level, so identical origins look machine-cut.
    for(let j=0;j<12;j++){
      const row=wood[7+3*j]
      const t=2+Math.floor(j/3)
      const a=lerp(point(wood[t]),point(wood[t],3),.245*(j%3))
      const elbow=point(row,3),b=clusters[2*j],c=clusters[2*j+1]
      const drift=radial(j*2.4+profile,.36)
      const lateral=norm(cross(minus(b,a),UP))
      const kink=Math.cos(j*3.07+profile*2.11)
      const rise=shift(shift(lerp(a,elbow,.46),drift,-.169),lateral,.103*kink)
      const end=shift(shift(lerp(elbow,b,.53),drift,.129),lateral,-.14*kink)
      branch(a,elbow,b,c,.70*crown[2*j][3])
      if(mid) {
        if(j<8)limb([[a,.081],[elbow,.048],[b,.014]],3)
      } else {
        const collar=lerp(a,rise,.35)
        limb([[a,.115],[collar,.075],[rise,.062],[elbow,.051],[end,.033],[b,.012]],j<5?6:4)
        limb([[elbow,.035],[shift(lerp(elbow,c,.49),drift,.09),.022],[c,.009]],4)
        const tertiary=shift(end,radial(j*2.4+1.7,.58),.70)
        limb([[end,.021],[tertiary,.006]],3)
        const axis=norm(minus(tertiary,end))
        spray(tertiary,axis,norm(cross(axis,UP)),.38,.92,j%3,axis,.79,j+.1,true)
      }
      if(j<8){
        const side=(j+profile)%2?1:-1
        const axil=mid?lerp(elbow,b,.27):lerp(elbow,end,.51)
        const axis=norm(shift(shift(minus(b,axil),lateral,side*1.64),UP,.34))
        const tip=mid?axil:shift(axil,axis,.53+.19*kink)
        const right=norm(cross(axis,UP))
        if(!mid){
          limb([[axil,.017],[tip,.005]],3)
          const fork=norm(shift(axis,right,-side*1.21))
          const twig=shift(tip,fork,.38+.12*kink)
          limb([[tip,.008],[twig,.003]],3)
          spray(twig,fork,norm(cross(axis,right)),.30,.62,(j+2)%3,axis,.73,j+.8,true)
        }
        spray(tip,axis,right,.29+.07*kink,mid?1.05:.72,(j+1)%3,axis,.72,j+.31,true)
      }
    }
    for(let j=43;j<wood.length;j++) {
      const row=wood[j]
      const a=point(row),b=point(row,3)
      branch(a,lerp(a,b,.5),b,b,.66*crown[j-19][3])
      if(!mid)limb([[a,row[6]],[b,row[7]]],3)
    }
    for(let i=0;i<crown.length;i++){
      const row=crown[i]
      const centre=clusters[i],[x,y,z]=centre
      if(i<30)limbId=i<24?i>>1:12+i-24
      else branch([0,y-.58,0],centre,centre,centre,.7*row[3])
      const [,,,rx,ry,yaw,tuft,shade]=row
      const facing=norm([x*.68,(y-5.95)*.77+.58,z*.68])
      const side=norm(cross(facing,Math.abs(facing[1])>.86?FRONT:UP))
      const lift=cross(side,facing)
      for(let k=0;k<4;k++) {
        const phase=rand()*TAU
        const azimuth=yaw+k*TAU/3+.28*Math.cos(phase)
        const spoke=shift(times(side,Math.cos(azimuth)),lift,Math.sin(azimuth))
        const axis=k===3?facing:norm(shift(spoke,facing,.44+.25*Math.sin(phase)))
        const turn=cross(axis,facing)
        const across=k===3?spoke:norm(shift(turn,cross(axis,turn),1.42*Math.cos(phase+.4)))
        const extent=mix(rx,ry,Math.abs(axis[1]))
        const width=mix(rx,ry,Math.abs(across[1]))
        if(mid&&k===3&&i<24)continue
        const length=extent*(.99+.20*Math.sin(yaw+phase))
        const stem=spray(centre,axis,across,width*(mid?.69:.57),length,
          (tuft+k)%3,facing,shade,phase,k===3)
        // Grow a smaller shoot off each curved midrib. Start at the actual
        // middle vertex so it stays attached when viewed against the sky.
        if(!mid&&k!==3){
          const side=k%2?-1:1
          const normal=cross(axis,across)
          const shoot=norm(shift(shift(axis,across,side*.93),normal,.74*Math.cos(phase)))
          spray(stem,shoot,norm(cross(shoot,across)),.31*width,.66*extent,
            (tuft+k+1)%3,norm(shift(facing,shoot,.66)),shade*.94,phase,true,true)
        }
      }
    }
  }

  function evergreen(){
    const trunk:Node[]=[[[0,-.24,0],.248],[[0,.04,0],.272],[[.02,.48,.021],.182],
      [[.04,2.23,0],.15],[[.005,4.76,.02],.124],[[.085,7.1,.12],.07],[[.07,10.14,.06],.012]]
    limb(trunk,mid?5:13,true)
    for(let i=0;i<42;i++) {
      const level=i/42
      const az=i*2.399963+.57*rand()
      const p:V3=[.04,1.95+level*7.78,.06*level]
      const span=(.31+2.07*(1-level))*(.86+.24*rand())
      const dir=radial(az),right=radial(az+Math.PI*.5)
      const elbow=shift(p,dir,span*.52)
      elbow[1]+=span*(-.21+.37*level+.13*rand())
      const tip=shift(p,dir,span)
      tip[1]+=span*(-.08+.58*level+.26*rand())
      branch(p,elbow,tip,tip,.42*span)
      const ro=.047-.031*level
      if(!mid)limb([[p,ro],[elbow,ro*.54],[tip,.009]],4)
      else if(i<13)limb([[p,ro],[tip,.011]],3)
      const glow=.68+.40*level
      for(const k of [-1,1]){
        const axis=norm(shift(shift(dir,right,k*.51),UP,.12+.48*level))
        const side=norm(cross(axis,shift(shift(UP,dir,-.41),right,k*.68)))
        const n=norm(shift(axis,UP,.34))
        const centre=lerp(p,elbow,.47)
        spray(centre,axis,side,(mid?.51:.39)*span+.07,span+.3,3,n,glow,az+k)
      }
      const face=norm(shift(dir,UP,.31+.39*level))
      if(!mid||i%2===0)spray(elbow,face,norm(cross(face,right)),.36*span+.07,
        .75*span+.36,3,face,glow*.86,az,true)
      if(!mid)spray(p,norm(shift(dir,UP,.96)),right,.36*span+.09,span*.64+.57,3,face,glow*.83,az+.87)
    }
    const top:V3=[.07,9.17,.06]
    branch(top,top,[.07,10,.06],[.07,10,.06],.4)
    for(let i=0;i<3;i++)spray(top,UP,radial(i*2.1),.38,1.14,3,UP,1.12,i)
  }

  if(profile===4)evergreen()
  else broadleaf()
  const g=new THREE.BufferGeometry()
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3))
  g.setAttribute('normal',new THREE.Float32BufferAttribute(normal,3))
  g.setAttribute('color',new THREE.Float32BufferAttribute(color,3))
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2))
  g.setAttribute('sprout',new THREE.Float32BufferAttribute(sprout,4))
  g.setAttribute('hinge',new THREE.Float32BufferAttribute(hinge,4))
  g.setIndex(index)
  g.computeBoundingSphere()
  return g
}
