import type {World} from '../world/stream'
import type {GeoPolygon} from '../geo'
import type {Point2} from '../world/spatial'
import type {Patrol} from '../game/patrol'
import {district} from '../game/places'

type C=CanvasRenderingContext2D
const xz=(a:Point2,b:Point2)=>Math.hypot(a.x-b.x,a.z-b.z)
function polygon(ctx:C,poly:GeoPolygon){
  const {points,holes}=poly
  ctx.beginPath()
  for(let r=0,s=0;r<=(holes?.length??0);r++){
    const e=holes?.[r]==null?points.length:holes[r]*2
    ctx.moveTo(points[s],points[s+1])
    for(let i=s+2;i<e;i+=2)ctx.lineTo(points[i],points[i+1])
    ctx.closePath()
    s=e
  }
}
function circle(ctx:C,r:number){
  ctx.beginPath();ctx.arc(0,0,r,0,Math.PI*2);ctx.closePath()
}
export class Radar {
  private texture=document.createElement('canvas')
  private atlas:C
  private ctx:C
  private center={x:Infinity,z:Infinity}
  private rev=-1
  private timer=0
  private redraw=0
  private lastPlace=''
  private labelAt={x:Infinity,z:Infinity}
  private units=1
  private scale=1
  constructor(private world:World,private canvas:HTMLCanvasElement,private place:HTMLElement){
    this.texture.width=this.texture.height=896
    canvas.width=canvas.height=344
    this.ctx=canvas.getContext('2d')!
    this.atlas=this.texture.getContext('2d')!
  }
  private rebuild(p:Point2) {
    const w=this.texture.width,ctx=this.atlas
    this.center={x:p.x,z:p.z}
    ctx.setTransform(1,0,0,1,0,0)
    ctx.fillStyle='#112438';ctx.fillRect(0,0,w,w)
    ctx.translate(w/2,w/2)
    const tiles=[...this.world.detailTiles()]
    const nearby=tiles.filter(t=>Math.max(Math.abs(p.x/t.size-t.tx-.5),Math.abs(p.z/t.size-t.tz-.5))<1.49)
    const density=nearby.reduce((n,t)=>n+t.buildings.length,0)
    this.units=density>235?.93:1.35
    ctx.scale(1/this.units,1/this.units)
    ctx.translate(-p.x,-p.z)
    for(const t of nearby)for(const a of t.areas){
      polygon(ctx,a)
      ctx.fillStyle=a.kind==='water'?'#071421':a.kind==='sand'?'#253243':a.kind==='park'||a.kind==='field'||a.kind==='woods'?'#144347':'#192e41'
      ctx.fill('evenodd')
    }
    ctx.lineCap=ctx.lineJoin='round'
    for(const t of nearby)for(const r of t.roads) {
      if(r.tunnel||r.kind==='trail'&&density>300)continue
      const v=r.points
      ctx.beginPath();ctx.moveTo(v[0],v[1])
      for(let j=2;j<v.length;j+=2)ctx.lineTo(v[j],v[j+1])
      ctx.lineWidth=Math.max(2,Math.min(10.5,r.width*.69))
      ctx.strokeStyle=r.kind==='rail'?'#213349':r.kind==='primary'||r.kind==='motorway'||r.bridge?'#6a869c':'#425e78'
      ctx.stroke()
    }
    for(const t of nearby)for(const b of t.buildings){
      if(Math.abs(b.points[0]-p.x)>550||Math.abs(b.points[1]-p.z)>550)continue
      polygon(ctx,b)
      const h=b.height-(b.ground||0)
      ctx.fillStyle=h<15?'#20384e':h<50?'#243f59':h<125?'#304c67':'#3d5771'
      ctx.fill('evenodd')
      ctx.lineWidth=1;ctx.strokeStyle='#14273b';ctx.stroke()
    }
    this.rev=this.world.revision
    this.redraw=1
  }
  update(dt:number,player:Patrol,yaw:number,force=false){
    this.redraw-=dt
    if(!force&&(this.timer-=dt)>0)return
    this.timer=.033
    const a=player.actor,p=a.pos,c=this.ctx
    if(force||xz(p,this.center)>78||this.rev!==this.world.revision&&this.redraw<0)this.rebuild(p)
    // A shoreline crossing can happen well before the next map redraw.
    if(xz(p,this.labelAt)>(force?0:8)){
      this.labelAt.x=p.x
      this.labelAt.z=p.z
      const name=district(p)
      if(name!==this.lastPlace)this.place.textContent=this.lastPlace=name
    }
    this.scale+=(Math.max(.72,1.11-a.vel.length()*.0058)-this.scale)*.12
    c.setTransform(1,0,0,1,172,172)
    c.clearRect(-172,-172,344,344)
    c.save()
    circle(c,154);c.clip()
    c.rotate(-yaw)
    c.scale(this.scale,this.scale)
    c.drawImage(this.texture,(this.center.x-p.x)/this.units-448,(this.center.z-p.z)/this.units-448)
    c.restore()
    const gradient=c.createRadialGradient(0,0,34,0,0,153)
    gradient.addColorStop(0,'rgba(10,18,28,0)')
    gradient.addColorStop(1,'rgba(10,18,28,.32)')
    c.fillStyle=gradient;circle(c,154);c.fill()
    c.strokeStyle='#c5e1efc2';c.lineWidth=1.8;c.stroke()
    c.strokeStyle='#cceaff60';circle(c,159);c.stroke()
    c.save()
    c.rotate(-yaw)
    for(let i=0;i<36;i++){
      c.beginPath();c.moveTo(0,-151);c.lineTo(0,-(i%9?146:138))
      c.strokeStyle=i%9?'#cceaff56':'#d7f7ffe6';c.lineWidth=i%9?1.5:3;c.stroke()
      c.rotate(Math.PI/18)
    }
    c.restore()
    const marker=(q:Point2,f:(edge:boolean)=>void,minimum=0)=>{
      const dx=(q.x-p.x)*this.scale/this.units,dz=(q.z-p.z)*this.scale/this.units
      const t=Math.atan2(dz,dx)-yaw
      const len=Math.hypot(dx,dz),range=Math.min(134,Math.max(minimum,len))
      c.save()
      if(len<minimum){
        c.beginPath();c.moveTo(Math.cos(t)*len,Math.sin(t)*len);c.lineTo(Math.cos(t)*range,Math.sin(t)*range)
        c.strokeStyle='#a3f6ef';c.lineWidth=3;c.stroke()
      }
      c.translate(Math.cos(t)*range,Math.sin(t)*range);f(len>134);c.restore()
    }
    const n=-Math.PI/2-yaw
    c.save();c.translate(Math.cos(n)*151,Math.sin(n)*151)
    c.fillStyle='#152535';circle(c,15);c.fill()
    c.strokeStyle='#cde9f8';c.lineWidth=1.25;c.stroke()
    c.fillStyle='white';c.font='700 20px Open, sans-serif';c.textAlign='center';c.textBaseline='middle'
    c.fillText('N',0,1);c.restore()
    if(player.objective)marker(player.objective,edge=>{
      c.rotate(Math.PI/4)
      c.strokeStyle='rgb(5,14,21)';c.lineWidth=5;c.strokeRect(-10,-10,20,20)
      c.strokeStyle=player.book.tracked?'#48dbff':'#ffcd59';c.lineWidth=3.6;c.strokeRect(-10,-10,20,20)
      c.fillStyle=c.strokeStyle;c.fillRect(-5,-5,10,10)
    })
    for(const enemy of player.enemies)if(enemy.hp>0)marker(enemy.position,()=>{
      c.fillStyle='#ff4958';circle(c,7);c.strokeStyle='#4a111a';c.lineWidth=2;c.fill();c.stroke()
    })
    // Keep nearby rescues visible outside the player's arrow, with a
    // leader back to the driver's true position in the street grid.
    const incident=this.world.street.incident
    if(incident)marker(incident,()=>{
      c.fillStyle='#a3f6ef';circle(c,18);c.fill()
      c.strokeStyle='#0a2536';c.lineWidth=4;c.stroke()
      c.fillStyle='#0a2536';c.textAlign='center';c.textBaseline='middle'
      c.font='800 28px Open, sans-serif';c.fillText('!',0,0)
    },44)
    c.beginPath()
    c.moveTo(0,-54);c.lineTo(-37,-98);c.lineTo(37,-98);c.closePath()
    const field=c.createLinearGradient(0,-95,0,0)
    field.addColorStop(0,'#63d9ff00');field.addColorStop(1,'#63d9ff43')
    c.fillStyle=field;c.fill()
    c.rotate(Math.atan2(a.forward.x,-a.forward.z)-yaw)
    c.beginPath();c.moveTo(0,-19);c.lineTo(14,15);c.lineTo(0,8);c.lineTo(-14,15);c.closePath()
    c.fillStyle='#f7fcff';c.strokeStyle='#072334';c.lineWidth=5;c.stroke();c.fill()
  }
}
