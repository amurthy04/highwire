import type {Building,GeoTile} from '../geo/types'
import type {RoofCell} from '../world/roofs'
import {measuredProfiles} from './surveys'
import type {Batch} from './geometry'
import {beam,SILVER,STEEL} from './metal'

const BOOTH=2155807031

/** This measured trapezoid is Duffy Square's public staircase, not a flat
 * roof. Its south edge touches the plaza and the rear is five metres tall. */
export function prepareCityLandmarks(tile:GeoTile,relief?:RoofCell|null):GeoTile {
  tile=measuredProfiles(tile,relief)
  if(tile.tx!==0 || tile.tz!==-3 || tile.lod!=='detail')return tile
  const buildings=tile.buildings.map(b=>{
    if(b.id!==BOOTH || b.points.length!==8)return b
    const front=b.base+.23
    return {...b,roofY:[front,b.height,b.height,front]}
  })
  return {...tile,buildings}
}

export function duffySquare(t:Batch,b:Building) {
  if(b.id!==BOOTH || b.points.length!==8)return false
  const a=b.points, y=b.base,top=b.height
  const stairs=27
  t.tint=0xffffff
  t.ground=y
  t.seed=91
  function corner(side:number,step:number) {
    const p=step/stairs
    const leftX=a[0]+(a[2]-a[0])*p,leftZ=a[1]+(a[3]-a[1])*p
    const rightX=a[6]+(a[4]-a[6])*p,rightZ=a[7]+(a[5]-a[7])*p
    const x=leftX+(rightX-leftX)*side,z=leftZ+(rightZ-leftZ)*side
    return {x,z,y:y+.224+(top-y-.224)*p}
  }
  for(let i=0;i<stairs;i++) {
    const A=corner(0,i), B=corner(1,i), C=corner(1,i+1), D=corner(0,i+1)
    const row=D.y
    t.wall(A.x,A.z,B.x,B.z,i?A.y:y-.3,row,row,9,1,102)
    const k=t.size
    for(const [pt,u,v] of [[A,0,0],[B,1,0],[C,1,1],[D,0,1]] as const)
      t.vertex(pt.x,row,pt.z,0,1,0,u*9,v,103)
    t.quad(k)
    t.wall(D.x,D.z,A.x,A.z,y-.3,row,row,1,i*.17+.4,102)
    t.wall(B.x,B.z,C.x,C.z,y-.3,row,row,1,i*.17+.4,102)
    beam(t,A.x,row+.009,A.z,B.x,row+.009,B.z,.025,SILVER)
  }
  for(const side of [.018,.5,.982]) {
    for(let i=0;i<=stairs;i+=3) {
      const {x,y,z}=corner(side,i)
      beam(t,x,y-.035,z,x,y+1.08,z,.045,SILVER)
    }
    const A=corner(side,0),B=corner(side,stairs)
    for(const h of [.28,.66,1.07])beam(t,A.x,A.y+h,A.z,B.x,B.y+h,B.z,h>1?.063:.026,SILVER)
  }
  const A=corner(1,stairs),B=corner(0,stairs)
  t.wall(A.x,A.z,B.x,B.z,y-.3,top,top,3,1,33)
  for(const h of [.49,1.07])beam(t,A.x,top+h,A.z,B.x,top+h,B.z,.066,STEEL)
  for(let i=0;i<=8;i++) {
    const p=corner(i/8,stairs)
    beam(t,p.x,top,p.z,p.x,top+1.08,p.z,.044,SILVER)
  }
  return true
}
