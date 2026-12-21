import { BLACK, CHROME, GAP, HALF, IRON, STEEL, TAU, TUNGSTEN, ZERO, lamp, metal } from './forge'
import type { Forge, Point, Finish } from './forge'

/** Optical assembly viewed along +Z. */
export function optic(b: Forge, origin: Point, r: number, color: number, fine = true) {
  b.at(origin, ZERO, () => {
    b.rod([0,0,-.48],[0,0,.014],1,IRON,fine?24:12,.96)
    b.rod([0,0,.005],[0,0,.12],.87,TUNGSTEN,fine?24:12,.83)
    b.rod([0,0,.112],[0,0,.134],.74,GAP,fine?24:12,.71)
    b.oval([0,0,.108],[.68,.68,.143],metal(0x192632,.105),fine?20:10)
    b.ring([0,0,.137],.685,.028,lamp(color,1.55),fine?30:12,ZERO,TAU,4)
    if (fine) {
      b.ring([0,0,.145],.772,.031,CHROME,24)
      b.ring([0,0,.186],.54,.017,IRON,24,ZERO,TAU,4)
      for (let i = 0; i < 8; i++) {
        const x = .926*Math.sin(i*TAU/8), y = .926*Math.cos(i*TAU/8)
        b.rod([x,y,.01],[x,y,.045],.04,BLACK,6)
      }
    }
    b.oval([0,0,.242],[.29,.29,.076],lamp(color,3.2),fine?14:9)
    if (fine) b.oval([-.13,.134,.293],[.077,.068,.042],lamp(0xffffff,2.4),7)
  }, [r,r,r])
}

export function bolt(b: Forge, at: Point, radius: number, mat = STEEL) {
  const [x,y,z] = at
  b.rod([x,y,z-radius*.3],[x,y,z+radius*.45],radius,mat,6)
  b.rod([x,y,z+radius*.43],[x,y,z+radius*.5],radius*.48,GAP,6)
}

export function piston(b: Forge, a: Point, z: Point, r: number, trim = TUNGSTEN) {
  const point = (t: number): Point => [a[0]+(z[0]-a[0])*t,a[1]+(z[1]-a[1])*t,a[2]+(z[2]-a[2])*t]
  b.rod(a,z,r*.51,CHROME)
  b.rod(a,point(.63),r,trim,10)
  b.rod(point(.594),point(.671),r*1.07,IRON,10)
  b.rod(point(.043),point(.082),r*1.08,STEEL,10)
  b.oval(a,[r,r,r],IRON,8)
  b.oval(z,[r*.8,r*.8,r*.8],TUNGSTEN,8)
}

/** Tapered turbine duct. Mouth faces +Z. */
export function duct(b: Forge, r: number, caseColor: Finish, light: number, fine = true) {
  b.at(ZERO,[HALF,0,0],() => {
    b.loft([[-.26,.84,.84],[-.19,.92,.92],[.127,1,1],[.21,.994,.994],
      [.279,.954,.954],[.29,.858,.858]],caseColor,fine?32:18)
    b.loft([[.29,.862,.862],[.248,.823,.823],[.158,.813,.813],[-.029,.791,.791],
      [-.226,.722,.722],[-.26,.84,.84]],IRON,fine?32:18)
    b.loft([[.153,1.005,1.005],[.182,1.003,1.003]],TUNGSTEN,fine?32:18)
    b.loft([[-.211,.899,.899],[-.152,.946,.946]],BLACK,fine?32:18)
  },[r,r,r])
  b.ring([0,0,r*.206],r*.814,r*.026,lamp(light,1.74),fine?36:16,ZERO,TAU,4)
  if(fine) {
    b.ring([0,0,r*.277],r*.91,r*.019,CHROME,32,ZERO,TAU,5)
    b.ring([0,0,-r*.226],r*.744,r*.026,lamp(light,1.2),32,ZERO,TAU,4)
    for(let i=0;i<12;i++) {
      const angle = i*TAU/12
      bolt(b,[r*.884*Math.cos(angle),r*.884*Math.sin(angle),r*.292],r*.021,BLACK)
    }
  }
}

/** Swept, pitched compressor blades with a finite hub. */
export function rotor(b: Forge, radius: number, count: number, light: number) {
  b.at(ZERO,ZERO,() => {
    b.rod([0,0,-.155],[0,0,.151],.218,TUNGSTEN,16,.191)
    b.rod([0,0,.143],[0,0,.237],.18,STEEL,14,.124)
    b.rod([0,0,.237],[0,0,.252],.087,lamp(light),12)
    for(let i=0;i<count;i++) {
      b.at(ZERO,[0,0,i*TAU/count],() => {
        b.grid(3,4,(u,v)=>{
          const r=.16+.62*v
          const a=(u-.5)*TAU/count*.83+.39*v*v-.09
          return [Math.sin(a)*r,Math.cos(a)*r,(u-.5)*(.22-.064*v)+.036*Math.sin(3*v)]
        },u=>u>.9?CHROME:i%2?IRON:TUNGSTEN)
      })
    }
  },[radius,radius,radius])
}

/** A compact exhaust bell oriented down (-Y). */
export function jet(b: Forge, at: Point, r: number, color: number) {
  b.at(at,ZERO,()=>{
    b.loft([[-.32,.93,.93],[-.17,1,1],[.13,.86,.86],[.39,.89,.89],[.47,.76,.76]],TUNGSTEN,16)
    b.loft([[-.33,.96,.96],[-.27,1.01,1.01],[-.2,.99,.99]],IRON,16)
    b.rod([0,-.299,0],[0,-.31,0],.85,GAP,14)
    b.rod([0,-.308,0],[0,-.321,0],.6,lamp(color,3.8),14)
    b.ring([0,-.32,0],.714,.044,lamp(color),16,[HALF,0,0],TAU,4)
  },[r,r,r])
}
