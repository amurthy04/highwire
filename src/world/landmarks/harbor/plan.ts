import { terrain } from '../../../terrain'
import { Site } from '../batch'

export type Harbor = 'liberty' | 'ellis'
export type XY = [number, number]

export const origin = {
  liberty: {x:-4965.5, z:6572, angle:-32.7, id:-305000},
  ellis: {x:-4542.8, z:5476.45, angle:44.35, id:-307000},
}
// OSM Fort Wood way 65930824, converted to local metres relative to the
// center of the statue pedestal. The rear point splits at the sally port.
export const ramparts:XY[] = [
  [-35.16,-34.90],[-18.40,-34.17],[-12.75,-47.47],[-4.41,-39.30],[1.38,-39.52],
  [9.17,-48.18],[16.11,-34.81],[32.83,-34.70],[32.54,-18.40],[45.30,-12.95],
  [34.72,-1.33],[46.77,9.52],[33.18,16.92],[33.59,36.64],[17.83,33.43],
  [-.12,52.13],[-18.82,33.37],[-35.10,36.51],[-35.24,17.18],[-48.95,10.54],
  [-37.63,-.39],[-49.12,-12.45],[-35.27,-18.63],
]
// Museum wing outlines, OSM building 1777517120.
export const museum:XY[][] = [
  [[-58.09,-246.52],[-31.84,-256.63],[-20.71,-246.43],[-7.41,-245.4],[-3.55,-234.75],[-4.85,-234.24],[-6.18,-238.29],[-9.66,-237.04],[-19.4,-240.02],[-29.78,-234.28],[-22.09,-213.97],[-31.15,-218.15],[-45.88,-214.98],[-59.8,-217.83]],
  [[-67.55,-250.29],[-45.05,-259.09],[-40.68,-253.39],[-58.09,-246.52],[-59.78,-219.6],[-73.78,-219.53],[-73.37,-235.68],[-67.51,-235.78]],
  [[-29.78,-234.28],[-19.4,-240.02],[-9.66,-237.04],[-6.18,-238.29],[-4.85,-234.24],[-1.86,-235.3],[10.71,-221.8],[-9.68,-217.22],[-20.64,-234.51],[-28.72,-231.52]],
  [[-28.72,-231.52],[-20.64,-234.51],[-9.68,-217.22],[-22.09,-213.97]],
]
export const museumY=(x:number,z:number)=>Math.min(9.65,6.23-.061*(z+215)-.029*(x+25))
export const terrace=7.44
export const pedestal=46.94
export const flameX=-7.117, flameZ=3.47
export const towerXs=[-23.29,24.1], towerZs=[-19.87,20.58]
const TAU=Math.PI*2

export function ellipse(x:number,z:number,a:number,b:number,n=10) {
  const p:number[]=[]
  for(let i=0;i<n;i++) p.push(x+a*Math.cos(i*TAU/n),z+b*Math.sin(i*TAU/n))
  return p
}

function incline(site:Site,x:number,z0:number,z1:number,w:number,y0:number,y1:number,base:number) {
  site.poly([x-w,z0,x+w,z0,x+w,z1,x-w,z1],base,Math.max(y0,y1),[y0,y0,y1,y1])
}

/** Broad, climbable solids. The separate crown and flame have real landing
 * surfaces, and the gap between the raised arm and head stays traversable. */
function statue(site:Site) {
  const circle=(x:number,z:number,a:number,b:number,lo:number,hi:number)=>
    site.poly(ellipse(x,z,a,b,12),pedestal+lo,pedestal+hi)
  circle(0,-.82,5.95,5.25,-.15,4.8)
  circle(.12,-.63,5.63,4.75,4.8,11.4)
  circle(.21,-.2,5.28,4.34,11.4,17.1)
  circle(.15,.02,4.62,3.54,17.1,23.44)
  circle(.16,.11,4.13,2.95,23.44,25.9)
  circle(.02,.21,2.42,2.08,25.9,27.48)
  circle(.1,.29,1.58,1.69,27.48,29.6)
  circle(.07,.38,2.13,2.37,29.6,32.3)
  circle(.06,.4,2.45,2.64,32.3,33.28)
  circle(.06,.12,1.83,1.93,33.28,34.05)
  circle(5.17,.65,1.87,2.23,14.25,20.45)
  circle(5.24,3.14,1.53,1.5,17.9,22.62)
  site.poly([1.89,2.26,3.06,1.67,7.94,3.33,7.32,4.52,3.36,4.36],pedestal+17.63,pedestal+25.24)
  circle(-4.19,.05,1.84,2.24,20.11,26.72)
  circle(-4.71,.24,1.53,1.75,26.72,29.14)
  circle(-5.5,1.18,1.51,1.45,29.14,31.38)
  circle(-6.35,2.15,1.26,1.38,31.38,34.41)
  circle(-6.89,2.9,1.06,1.27,34.41,36.18)
  circle(flameX,flameZ,1.27,1.38,36.18,39.37)
  circle(flameX,flameZ,.69,.69,39.37,40.45)
  circle(flameX,flameZ,1.66,1.66,40.45,41.83)
  circle(flameX,flameZ,2.45,2.45,41.83,42.18)
  circle(flameX,flameZ,1.5,1.5,42.18,43.42)
  circle(flameX,flameZ,.94,.99,43.42,44.98)
  circle(flameX+.2,flameZ,.44,.48,44.98,46.05)
}

function fort(site:Site) {
  site.poly(ramparts.flat(),-5,terrace)
  site.prism(-20.06,20.06,-20.06,20.06,terrace,12.24)
  site.prism(-12.85,12.85,-12.85,12.85,12.24,15.62)
  site.prism(-10.1,10.1,-10.1,10.1,15.62,19.64)
  site.prism(-9.48,9.48,-9.48,9.48,19.64,23.02)
  site.prism(-8.74,8.74,-8.74,8.74,23.02,30.2)
  site.prism(-8.28,8.28,-8.28,8.28,30.2,37.8)
  site.prism(-8.62,8.62,-8.62,8.62,37.8,39.5)
  site.prism(-7.72,7.72,-7.72,7.72,39.5,44.32)
  site.prism(-8.57,8.57,-8.57,8.57,44.32,45.82)
  site.prism(-6.34,6.34,-6.34,6.34,45.82,pedestal)
  for(const sign of [-1,1]) {
    incline(site,0,sign*28.45,sign*20.06,14.09,terrace,12.24,terrace-.1)
    incline(site,0,sign*18.78,sign*12.85,8.58,12.24,15.62,12.11)
  }
  statue(site)
  for(const poly of museum) {
    const ys=poly.map(([x,z])=>museumY(x,z))
    site.poly(poly.flat(),-5,Math.max(...ys),ys)
  }
  incline(site,-39.39,-198.8,-216.46,5.38,-1.5,6.8,-4)
  site.poly(ellipse(-.63,-176.83,.33,.33,6),-3,31.15)
  site.poly(ellipse(-.63,-176.83,3.41,3.41),-3,-.88)
  site.prism(-159.28,-118.2,-183.61,-169.06,-5.9,-2.77)
  site.prism(-157.4,-120.6,-180.54,-172.2,.95,1.62)
}

// CityGML DOITT 726694. Roof level 20.40 m, registry hall crown 30.20 m,
// copper towers 36.40–36.65 m tall in the 2014 survey.
function registration(site:Site) {
  for(const s of [-1,1]) {
    const x=s*39.25+.35
    site.prism(x-20.19,x+20.19,-24.86,25.84,-6,20.4)
  }
  site.prism(-19,19.7,-18,19,-6,20.4)
  site.prism(-18.94,19,-40.55,-18,-6,9.25)
  site.prism(-29.91,31,-10.36,10.82,20.4,25.92)
  for(let i=-4;i<4;i++){
    const z=.24+2.65*i
    const h=(k:number)=>25.92+4.28*Math.sqrt(Math.max(0,1-(k/4)**2))
    incline(site,.55,z,z+2.65,30.44,h(i),h(i+1),25.84)
  }
  for(const x of towerXs)for(const z of towerZs) {
    site.prism(x-3.58,x+3.58,z-3.45,z+3.45,20.4,31.79)
    site.poly(ellipse(x,z,3.44,3.32),31.79,33.74)
    site.poly(ellipse(x,z,2.94,2.83),33.74,35.63)
    site.poly(ellipse(x,z,1.23,1.17),35.63,36.54)
  }
  site.prism(-94.05,-24.25,-99.34,-74.08,-5,13.62)
  site.prism(-94.05,-24.25,-74.08,-38.64,-5,19.5)
  site.prism(-75.4,-70.44,-38.65,2.85,-5,7.25)
  site.prism(-70.44,-58.95,-2.45,2.85,-5,7.25)
  site.prism(-28.72,-18.9,-38.64,-27.3,-5,9.24)
  site.poly(ellipse(.35,36.43,.217,.217,6),-.26,29.81)
  site.poly(ellipse(.35,36.43,1.86,1.86),-.26,1.59)
}

export function harborSite(name:Harbor) {
  const o=origin[name]
  const site=new Site(o.x,terrain(o.x,o.z),o.z,o.angle*Math.PI/180,o.id)
  site.root.name=name==='liberty'?'Liberty Island and Fort Wood':'Ellis Island Immigration Station'
  if(name==='liberty')fort(site)
  else registration(site)
  return site
}
