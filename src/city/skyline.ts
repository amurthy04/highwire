import type {Building} from '../geo/types'
import {surveyGroup} from './surveys'
import crowns from './skyline-roofs.json'

const archive=new Map(crowns.map(row=>[row[0],row]))

/** For distant rendering only. Use the actual higher survey surfaces above
 * the existing coarse shaft. The matching detail bucket replaces both as
 * one unit. The owner and source hash reject a stale or displaced crown.
 * Record layout is documented in tools/city/skyline.ts. */
export function skylineRoof(b:Building):Building[]|undefined {
  const data=archive.get(b.id)
  if(!data||'style' in b||b.roofY||(b.year??0)>2015||b.ownerX!==data[3]||b.ownerZ!==data[4])return
  if((b.doittId&&b.doittId!==data[1])||surveyGroup([b]).signature!==data[2])return
  const ground=b.ground??0,base=ground+data[5]*.05
  const x=Math.round(b.points[0]*10),z=Math.round(b.points[1]*10)
  const parts:Building[]=[{...b,height:base,roof:'flat'}]
  for(let k=6;k<data.length;){
    const count=data[k++],points:number[]=[],roofY:number[]=[]
    for(let i=0;i<count;i++){
      points.push((x+data[k++])*.1,(z+data[k++])*.1)
      roofY.push(ground+data[k++]*.05)
    }
    parts.push({...b,doittId:data[1],points,holes:undefined,roofY,roof:'flat',base,height:Math.max(...roofY)})
  }
  return parts
}
