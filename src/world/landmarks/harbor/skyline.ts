import { ShapeUtils,Vector2 } from 'three'
import { Details } from '../batch'
import type { Site } from '../batch'
import { flameX,flameZ,pedestal,towerXs,towerZs } from './plan'
import type { Harbor } from './plan'

/** Synchronous silhouette for first-frame visibility and the far horizon. */
export function silhouette(name:Harbor,site:Site) {
  const parts=new Details()
  const c=Math.cos(site.angle),s=Math.sin(site.angle)
  for(const f of site.forms) {
    const p=f.points
    const base=f.base-site.y,top=f.height-site.y
    const xy:Vector2[]=[]
    for(let i=0;i<p.length;i+=2) {
      const dx=p[i]-site.x,dz=p[i+1]-site.z
      xy.push(new Vector2(dx*c+dz*s,-dx*s+dz*c))
    }
    const slope=f.roofY?.map(v=>v-site.y)
    const stone=name==='liberty'
    const hue=stone
      ?top>pedestal+42.35?0xfec948:top>pedestal?0x75ab9e:base<0?0x8c8b7e:0xbdb3a0
      :top>=33?0x758d83:base>19&&(top<31||base>31)?0x797876:0xb2765d
    const point=(i:number,y=slope?.[i]??top)=>[xy[i].x,y,xy[i].y] as const
    for(let i=0,j=xy.length-1;i<xy.length;j=i++) {
      parts.face(point(j,base),point(i,base),point(i),hue,point(j))
    }
    for(const [i,j,k] of ShapeUtils.triangulateShape(xy,[]))parts.face(point(i),point(k),point(j),hue)
  }
  if(name==='liberty') {
    for(let i=-3;i<=3;i++){
      const a=i*.507
      parts.beam([.04+2*Math.sin(a),pedestal+32.9,.39+1.78*Math.cos(a)],
        [.04+5.1*Math.sin(a),pedestal+32.5+4.06*Math.cos(a),.39+3.62*Math.cos(a)],.26,0x709b90)
    }
    for(const y of [19.4,23.2,39.22,45.6])parts.box(0,y,0,y<24?20:17.5,.54,y<24?20:17.5,0xe4d6b9)
    for(const sign of [-1,1])for(let k=-3;k<=3;k++){
      parts.box(k*1.72,41.77,sign*7.74,1.32,3.38,.1,0x494845)
      parts.box(sign*7.74,41.77,k*1.72,.1,3.38,1.32,0x494845)
    }
    parts.cylinder(flameX,pedestal+42.26,flameZ,2.44,.15,0x354938,12)
  }else{
    for(const x of towerXs)for(const z of towerZs){
      for(const y of [23.4,26.9,31.64])parts.box(x,y,z,7.8,.56,7.68,0xf0d8b3)
      parts.cylinder(x,36.91,z,.22,2.08,0xecc758,5)
    }
    for(const sign of [-1,1]) {
      const x=sign*39.25+.35
      for(const y of [5.3,18.91])parts.box(x,y,.49,41.43,.76,51.93,0xeacaa6)
      for(let i=-3;i<=3;i++)parts.box(x+4.1*i,11.73,26.03,2.55,9.66,.34,0x433636)
    }
    for(let i=-1;i<=1;i++)parts.box(i*11.9+.35,12.01,19.11,8.24,12,.57,0x403835)
  }
  const mesh=parts.mesh(.11,.74)
  mesh.name='Harbor silhouette'
  mesh.castShadow=false
  return mesh
}
