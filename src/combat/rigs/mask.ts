import {gaze} from './gaze'
import { BufferGeometry, Float32BufferAttribute } from 'three'
import { CHROME, GAP, IRON, STEEL, TUNGSTEN, TAU, ZERO, cloth, metal, shade } from './forge'
import type { Forge, Point, XY } from './forge'

const BRIGHT = metal(0x9fa5a6, .393)
const DARK = metal(0x434749, .432)

/** Nasal shell, fluted on both sides, rolled over a shallow underside. */
function nasal(b: Forge) {
  const sections = [
    [.091,.028,.157,.18],[.093,.027,.164,.192],[.097,.025,.164,.194],
    [.109,.021,.162,.191],[.142,.016,.157,.18],[.169,.015,.163,.175],
    [.178,.014,.166,.174],[.19,.01,.159,.165],
  ]
  b.grid(14,sections.length-1,(u,v,i,j)=>{
    const [height,w,base,tip]=sections[j]
    const x=u*2-1
    return [x*w,height-.0025*x*x,tip-(tip-base)*(Math.abs(x)**1.3-.024*Math.sin(2*TAU*u)**2)]
  },(u,v)=>u===0||u===1?TUNGSTEN:v===0?DARK:BRIGHT)
  b.grid(14,2,(u,v)=>{
    const x=2*u-1
    return [.028*x,.091-.0025*x*x+.002*v,.18-(1-v)*.023*Math.abs(x)**1.3-.022*v]
  },DARK)
  b.cable([[-.027,.09,.161],[-.016,.092,.18],[0,.093,.192],[.016,.092,.18],[.027,.09,.161]],.00095,STEEL,5,19)
}

export function mask(b: Forge) {
  b.loft([
    [-.005, .051, .045, 0, .065], [.035, .087, .051, 0, .063],
    [.115, .113, .059, 0, .063], [.209, .107, .058, 0, .06],
    [.28, .078, .041, 0, .069], [.301, .019, .016, 0, .089],
  ], GAP, 24)
  const plate = (points: XY[], z: number, mat = STEEL, bevel = .0018, depth = .012) =>
    b.plate(points, z, depth, mat, bevel)
  const stud = (x: number, y: number, z: number, r = .0031) => {
    b.rod([x, y, z - .001], [x, y, z + .00042], r * 1.21, IRON, 10)
    b.rod([x, y, z + .0004], [x, y, z + .0015], r, STEEL, 10, r * .73)
  }
  plate([[-.11,.20],[-.105,.252],[-.06,.283],[0,.294],[.06,.283],[.105,.252],[.11,.20],[0,.172]],.146,DARK,.0025)
  plate([[-.106,.203],[-.099,.248],[-.059,.28],[0,.29],[.059,.28],[.099,.248],[.106,.203],[0,.179]],.152,BRIGHT,.0027)
  plate([[-.012,.167],[-.01,.19],[-.006,.232],[.006,.232],[.01,.19],[.012,.167]], .162, DARK, .0017)
  plate([[-.008,.172],[-.007,.19],[-.004,.229],[.004,.229],[.007,.19],[.008,.172]], .166, BRIGHT,.001)
  stud(0,.196,.166)
  for(const sign of [-1,1]) b.at(ZERO,ZERO,()=>{
    plate([[.006,.14],[.017,.19],[.11,.212],[.127,.194],[.116,.123],[.029,.107]],.14,GAP)
    plate([[.084,.092],[.099,.205],[.118,.207],[.123,.114],[.10,.059]],.143,DARK)
    gaze(b,sign)
    // Recessed black gasket, polished lip, domed upper brow.
    const brow=(u:number,v:number):Point=>{
      const ridge=.1612-.0011*Math.sin(u*TAU)+.0218*(.5-.5*Math.cos(u*Math.PI))
      return [.006+u*.106,ridge+v*(.036-.009*u),
        .17+.003*Math.sin(u*Math.PI)-.016*v*v-.01*u*u-.0015*Math.cos(TAU*v)]
    }
    b.grid(26,7,brow,(u,v)=>shade(BRIGHT,.96-.32*v+.08*Math.cos(u*3)))
    const path=(offset:number,z:number)=>Array.from({length:19},(_,i):Point=>{
      const [x,y,d]=brow(i/18,0)
      return [x,y+offset,d+z]
    })
    b.cable(path(-.002,-.005),.0036,DARK,6,22)
    b.cable(path(0,0),.00115,shade(CHROME,.76),6,25)
    b.grid(22,2,(u,v)=>{
      const [x,y,d]=brow(u,0)
      return [x,y-.003*v,d-.018*v]
    },IRON)
    for(const i of [5,11,17]) {
      const [x,y,z]=brow(i/22,.27)
      stud(x,y,z,.0029)
    }
    // Lower socket flange rolls onto a rounded malar plate.
    const rim:Point[]=[[.017,.148,.161],[.024,.145,.162],[.044,.143,.162],[.065,.147,.163],[.083,.155,.164],[.104,.169,.153]]
    b.cable(rim,.0043,DARK,7,22)
    b.cable(rim.map(([x,y,z]):Point=>[x,y+.002,z+.004]),.0011,STEEL,6,22)
    plate([[.015,.136],[.045,.134],[.065,.139],[.083,.148],[.109,.17],[.117,.117],[.073,.064],[.032,.079]],.15,IRON,.002)
    plate([[.021,.135],[.043,.136],[.066,.14],[.081,.147],[.108,.167],[.112,.124],
      [.094,.118],[.079,.11],[.067,.1],[.056,.084],[.035,.084]],.16,BRIGHT,.0022)
    plate([[.044,.048],[.048,.105],[.073,.118],[.108,.128],[.095,.065],[.058,.017]],.151,DARK,.002)
    plate([[.054,.081],[.071,.101],[.089,.111],[.108,.115],[.092,.104],[.065,.069]],.155,STEEL,.0016)
    plate([[.057,.076],[.069,.094],[.082,.106],[.098,.114],[.114,.118],[.108,.085],[.081,.018],[.053,.007]],.15,TUNGSTEN,.002)
    plate([[.076,.068],[.108,.112],[.108,.091],[.085,.03],[.063,.014]],.154,STEEL,.001)
    for(const [x,y,z] of [[.038,.122,.16],[.069,.128,.16],[.1,.139,.16],[.095,.082,.154],[.083,.051,.154]])stud(x,y,z)
  },[sign,1,1])
  // Pressed, downturned mouth with a shadowed ventilation slot.
  plate([[-.069,.084],[-.033,.107],[0,.098],[.033,.107],[.069,.084],[.063,.03],[0,.012],[-.063,.03]],.155,DARK,.002)
  plate([[-.063,.056],[-.042,.066],[0,.068],[.042,.066],[.063,.056],[.046,.046],[0,.05],[-.046,.046]],.159,GAP,.001)
  for(let i=-6;i<=6;i++) b.rod([i*.0076,.049,.16],[i*.0076,.068,.16],.00091,shade(IRON,.48),5)
  // Both lips return into the dark grille. Roll their edges rather than
  // cutting a flat opening across the curve of the lower face.
  b.grid(32,9,(u,v)=>{
    const x=u*2-1,t=Math.abs(x)
    const bottom=.0658-.0113*t**3
    const top=.097+.01*Math.sin(t*Math.PI)-.012*t**2
    const bevel=.007*(Math.max(0,1-v*8)**2+Math.max(0,v*8-7)**2+Math.max(0,t*12-11)**2)
    return [.063*x,bottom+(top-bottom)*v,.166+.004*Math.cos(3.3*x)+.002*Math.sin(v*2.2)-bevel]
  },(u,v)=>u===0||u===1||v===1?DARK:v===0?TUNGSTEN:BRIGHT)
  const jaw=[
    [.001,.029,.149,.145],[.004,.039,.158,.151],[.01,.047,.164,.155],
    [.019,.055,.171,.154],[.03,.059,.174,.154],[.04,.06,.172,.156],
    [.049,.061,.169,.156],[.053,.061,.167,.154],[.055,.061,.16,.15],
  ]
  b.grid(28,jaw.length-1,(u,v,i,j)=>{
    const x=2*u-1,[y,w,d,z]=jaw[j]
    return [w*x,y-.0082*x*x*v,d+(z-d)*Math.abs(x)**2.85+.0012*Math.sin(7*x)**2]
  },(u,v)=>v===0||u===0||u===1?DARK:v===1?TUNGSTEN:BRIGHT)
  b.grid(22,4,(u,v)=>{
    const x=2*u-1
    return [x*(.029+.012*v),.032+.013*v+.001*x*x,.175-.004*x*x+.0017*Math.sin(v*Math.PI)]
  },(u,v)=>v===0||v===1?DARK:TUNGSTEN)
  for(const s of [-1,1])stud(s*.042,.024,.166)
  nasal(b)
}
/** Roll the cut metal pieces around the sides of the face, transforming normals analytically. */
export function rollMask(geometry: BufferGeometry) {
  // Split long triangles before bending. Otherwise planar front faces would
  // cut straight through the visor and leave cracks at the lip and forehead.
  const channels = ['position','normal','color','finish']
  const attributes = channels.map(name => geometry.getAttribute(name))
  const arrays = attributes.map(a => Array.from(a.array))
  const index = geometry.getIndex()!.array
  const faces: number[] = []
  const mid = (a: number, b: number) => {
    const i = arrays[0].length / 3
    attributes.forEach((attr,c) => {
      const s = attr.itemSize, values = arrays[c]
      for (let j=0;j<s;j++) values.push((values[a*s+j]+values[b*s+j])*.5)
    })
    return i
  }
  const distance = (a:number,b:number)=>Math.max(Math.abs(arrays[0][a*3]-arrays[0][b*3]),Math.abs(arrays[0][a*3+1]-arrays[0][b*3+1])*.64)
  const split = (a: number, b: number, c: number) => {
    const ab = distance(a,b), bc = distance(b,c), ca = distance(c,a)
    const longest = Math.max(ab,bc,ca)
    if (longest < .019) { faces.push(a,b,c); return }
    if (ab < longest && longest === bc) { split(b,c,a); return }
    if (ab < longest && longest === ca) { split(c,a,b); return }
    const h = mid(a,b)
    split(a,h,c)
    split(h,b,c)
  }
  for (let i=0;i<index.length;i+=3) split(index[i],index[i+1],index[i+2])
  channels.forEach((name,c) => geometry.setAttribute(name, new Float32BufferAttribute(arrays[c], attributes[c].itemSize)))
  geometry.setIndex(faces)
  const color = geometry.getAttribute('color')
  const p = geometry.getAttribute('position'), n = geometry.getAttribute('normal')
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i)
    const z = p.getZ(i)
    const y = p.getY(i)
    const occlusion = Math.min(1, Math.max(.02, (.28 - y) * 8.8)) * (.93 - .43 * Math.abs(x) / .13)
    const ao = .27 + occlusion * .85
    color.setXYZ(i, color.getX(i)*ao, color.getY(i)*ao, color.getZ(i)*ao)
    // A curved skull, recessed orbit, zygomatic arches and rolled jaw.
    // Apply the analytic inverse-transpose of this shear to the cut edges.
    let adjust=-4.48*x*x, dx=-8.96*x, dy=0
    const sculpt=(cx:number,cy:number,w:number,h:number,r:number)=>{
      const ax=(Math.abs(x)-cx)/w, ay=(y-cy)/h
      const value=r*Math.exp(-ax*ax-ay*ay)
      adjust+=value
      dx-=2*Math.sign(x)*ax*value/w
      dy-=2*ay*value/h
    }
    sculpt(.075,.123,.037,.029,.009)
    sculpt(.043,.153,.026,.018,-.0036)
    sculpt(.032,.028,.074,.024,.005)
    sculpt(0,.269,.118,.043,-.02)
    // Cold-forming leaves broad, shallow ripples in the reflected horizon.
    const a=83*x+44*y,b=79*y-38*x
    const w=.00036
    adjust+=w*Math.sin(a)*Math.cos(b)
    dx+=w*(83*Math.cos(a)*Math.cos(b)+38*Math.sin(a)*Math.sin(b))
    dy+=w*(44*Math.cos(a)*Math.cos(b)-79*Math.sin(a)*Math.sin(b))
    p.setZ(i,z+adjust)
    const nx=n.getX(i)-dx*n.getZ(i),ny=n.getY(i)-dy*n.getZ(i),nz=n.getZ(i)
    const len = Math.max(.0001, Math.hypot(nx, ny, nz))
    n.setXYZ(i, nx / len, ny / len, nz / len)
  }
  geometry.computeBoundingSphere()
}

const FOREST = cloth(0x153a2b,.82)
const LINING = cloth(0x091811,.84)

function lip(a:number,v:number):Point {
  const x=Math.sin(a), f=Math.cos(a), top=Math.max(0,f), lower=Math.max(0,-f)
  const side=.85-.55*top+.19*lower
  const bulk=Math.sin(v*Math.PI), seal=Math.cos(v*Math.PI*.5)
  const pleat=(.012*Math.sin(9*a+2*v+.32*Math.cos(5*a))+.007*Math.sin(16*a-4*v))*side
  const bias=.005*Math.sin(3*a-1.94*v)+.004*Math.sin(5*a+v*3.6)
  const width=.148+.061*bulk+.048*lower+.017*Math.sin(2*v)+pleat*(.23+.77*bulk)
  return [
    x*width*(1-.145*top)*seal+.004*Math.sin(3*v)+.008*top**3*seal,
    .124+.125*f*seal+.011*top**6*seal+bulk*(.133*f-.012+pleat)-.092*v**3-.079*lower*seal+bias*seal,
    .143+.119*top**2.1*seal-.044*lower**2*seal-.345*v**.85+pleat*seal*(.28+.72*bulk)+.53*bias*seal,
  ]
}

export function hood(b:Forge) {
  const roll=(u:number,v:number)=>lip(u*TAU,v)
  b.grid(84,26,roll,(u,v)=>shade(FOREST,.84+.13*Math.sin(9*u*TAU+v*2)+.17*Math.cos(u*TAU)),true)
  b.grid(72,6,(u,v)=>{
    const [x,y,z]=roll(u,v*.22)
    return [x*(.975-.48*v),.13+(y-.13)*(.98-.31*v),z-.004-.112*v]
  },LINING,true)
  const pipe=(v:number,r:number,c:number)=>b.cable(
    Array.from({length:84},(_,i)=>roll(i/84,v)),r,shade(FOREST,c),5,96,true)
  pipe(0,.0056,.84)
  pipe(.043,.0018,1.31)
  pipe(.053,.0012,.64)
  for(const side of [-1,1]){
    const seam=Array.from({length:22},(_,i)=>lip(side*(.71+.42*i/21),i/22))
    b.cable(seam,.0022,shade(FOREST,.68),5,31)
  }
}
