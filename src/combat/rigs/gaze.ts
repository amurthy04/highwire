import { finish, shade, TAU } from './forge'
import type { Forge } from './forge'

/**
 * The aperture, lid rim and surrounding skin share an almond contour. Both
 * lids extend into the shadow beneath the rolled visor. Finish values below
 * zero are reserved for skin, wet sclera and the moving iris. Encode each
 * lid vertex's signed travel to the common closed curve in this channel.
 */
export function gaze(b:Forge,sign:number) {
  const skin=finish(0x97624b,.71,0,0,-1)
  const lid=finish(0x7e4635,.51,0,0,-1)
  const lash=finish(0x331e18,.69,0,0,-1)
  const white=finish(0x7d7064,.303,.016,0,-2)
  const pupil=finish(0x09110e,.156,0,0,-3)
  const glint=finish(0xb3d0c8,.142,.027,.42,-3)
  const iris=finish(0x76864a,.278,.012,0,-3)
  const cx=.0438,cy=.15652+sign*.00019
  const width=.0169,tilt=.113
  const gap=(x:number,upper:boolean)=>{
    const arc=Math.max(0,1-x*x)**.805
    return arc*(upper?.00255+.00141*x:-.00549+.00041*x)
  }
  const globe=(x:number,y:number)=>{
    const lateral=(x-cx)/.018
    const vertical=(y-cy-tilt*(x-cx))/.012
    return .1513-.00384*lateral*lateral-.0018*vertical*vertical
  }
  b.grid(26,9,(u,v)=>{
    const t=2*u-1,x=cx+t*width
    const y=cy+tilt*t*width+(1-v)*gap(t,false)+v*gap(t,true)
    return [x,y,globe(x,y)]
  },(u,v)=>shade(white,(.38+.62*4*u*(1-u))*(.88-.67*v*v)))

  const layers=[0,.009,.023,.056,.085,.131,.174,.212,.262,.327,.402,.525,.67,.82,1]
  const profile=(u:number,j:number)=>{
    const t=Math.cos(TAU*u),a=Math.sin(TAU*u),v=layers[j]
    const dy=gap(t,a>0)
    const edgeX=cx+t*width
    const edgeY=cy+tilt*t*width+dy
    const x=edgeX+v*(.0421*t+.006)
    const y=edgeY+v*(a*(.027+.003*t)+.0102*t)
    const arc=Math.max(0,1-t*t)**.805
    const travel=(-.0031*arc-dy)*(1-v)**4
    const root=globe(edgeX,edgeY)+.00152
    const puff=(.00142*Math.sin(Math.min(1,v*4.12)*Math.PI)
      -.00077*Math.exp(-(((v-.22)/.056)**2)))*Math.abs(a)
    const rim=.00046*Math.sin(15*u+3*v)+.00023*Math.sin(TAU*u*13.1-v*4.56)
    const z=root*(1-v)+v*(.143+.0018*t)+puff+rim*Math.min(1,4*v)
    return {x,y,z,travel,a,t,v}
  }
  b.grid(58,layers.length-1,(u,_v,_i,j)=>{
    const {x,y,z}=profile(u,j)
    return [x,y,z]
  },(u,_v,_i,j)=>{
    const {travel,a,t,v}=profile(u,j)
    const upper=a>0
    const crease=Math.exp(-(((v-.213)/.036)**2))
    const root=j===0&&upper?lash:j<=2?lid:skin
    const temple=.42+.58*(1-t*t)
    const wrinkle=1-.34*crease-.11*Math.cos(u*TAU*8+v*35)*v
    const exposed=upper?.58:.88
    return { ...shade(root,temple*wrinkle*exposed*(1-.52*v)),grain:-1+travel/.019 }
  },true)

  // Let the physical lid occlude the circular iris. Clamping it to the
  // opening would compress the limbal ring into a bright line at each lash.
  const center=cx-.00076-sign*.00021
  const level=cy-.00019
  const radius=.00649
  const cornea=(x:number,y:number,r:number)=>globe(x,y)+.00031+.00053*(1-r*r)
  b.grid(46,7,(u,v)=>{
    const r=.37+.63*v
    const x=center+radius*r*Math.cos(TAU*u),y=level+radius*r*Math.sin(TAU*u)
    return [x,y,cornea(x,y,r)]
  },(u,v)=>{
    const fiber=.91+.23*Math.sin(17*TAU*u+.83*v)+.19*Math.sin(11*TAU*u-v)
    const tone=shade(iris,fiber*(.53+.53*Math.sin(v*3.2))*(v>.84?.29:1)*(.83-.39*Math.sin(u*TAU)))
    tone.color.r*=.8+Math.max(0,.45-v)*1.37
    return tone
  },true)
  b.oval([center,level,.15207],[.00297,.00304,.00042],pupil,15)
  b.oval([center-.00207*sign,level+.00113,.15253],[.00057,.00048,.00021],glint,8,[0,0,.19])
  b.oval([center+.00384*sign,level-.0024,.15183],[.00036,.00029,.00019],shade(glint,.4),6)
}
