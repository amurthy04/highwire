import {MathUtils} from 'three'
import {MAP_MIN,MAP_EXTENT,MAP_MAX_LEVEL,loadMapTile,loadGazetteer,project,type Place} from '../geo'
import {PICKS,HOME,meters,distance,inBounds,describe,district,label,type Spot} from '../game/places'
import type {Point2} from '../world/spatial'
import {type Game} from '../game/game'
import {el,icon,safe} from './icons'

const normalize=(s:string)=>s.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()
const {clamp}=MathUtils
const span=MAP_EXTENT
const low=MAP_MIN
interface Tile {id:string;x:number;z:number;level:number;image?:ImageBitmap|null;last:number}
interface Pin {x:number;y:number;point:Spot;kind:string}
function pin(p:Spot,index:number,d:number,current?:boolean) {
  return `<button data-pick="${index}" class="place${current?' current':''}">${icon(current?'objective':'pin')}<span><strong>${safe(p.name)}</strong><small>${safe(p.area)}</small></span><em>${distance(d)}</em></button>`
}
async function streets(){
  const rows=await loadGazetteer('streets')
  return rows
}
export class Atlas {
  private canvas!:HTMLCanvasElement
  private ctx!:CanvasRenderingContext2D
  private center:Point2={x:0,z:0}
  private scale=.136
  private width=0
  private height=0
  private active=false
  private frame=0
  private cache=new Map<string,Tile>()
  private clock=0
  private refresh=0
  private picks:Spot[]=[]
  private indexed:Place[]=[]
  private roads:Place[]=[]
  private pins:Pin[]=[]
  private filling=false
  private searchTimer=0
  private selection:Spot=HOME
  private query=''
  private observed:ResizeObserver
  private pointers=new Map<number,{x:number;y:number}>()
  private selectionId=''
  private lastScale=1
  private totalDrag=0
  constructor(private game:Game) {
    this.observed=new ResizeObserver(()=>this.resize())
  }
  open(container:HTMLElement) {
    const p=this.game.motion.pos
    this.active=true
    const target=this.game.patrol.objective
    this.query=''
    this.selection=target??{...this.pos(p),name:'My position',area:district(p)}
    this.center=this.pos(p)
    this.scale=Math.min(.43,innerWidth/4660)
    if(target&&meters(p,target)>130&&meters(p,target)<5300) {
      this.center={x:(p.x+target.x)/2,z:(p.z+target.z)/2}
      this.scale=clamp(Math.min(innerWidth*.45,innerHeight*.45)/meters(p,target),.042,.41)
    }
    this.pointers.clear()
    container.innerHTML=`
    <div id="region"><canvas id="atlas" aria-label="Map of New York and New Jersey"></canvas>
      <div id="map-top"><span>N</span><i></i></div>
      <div id="map-tools">
        <button aria-label="Zoom in" title="Zoom in" id="map-plus">+</button>
        <button aria-label="Zoom out" title="Zoom out" id="map-minus">−</button>
        <button aria-label="My location" title="My location" id="map-center">${icon('crosshair')}</button>
        <button aria-label="Both states" title="Both states" id="map-all">${icon('map')}</button>
      </div>
      <div id="map-note" hidden>Choose a point inside New York or New Jersey.</div>
      <div id="map-metrics"><span id="map-scale"></span><a href="https://www.openstreetmap.org/copyright" rel="noopener" target="_blank">© OpenStreetMap contributors</a></div>
      <div id="map-selection"></div>
    </div>
    <aside id="map-finder">
      <div class="search">${icon('search')}<input type="search" id="locate" autocomplete="off" spellcheck="false" placeholder="Search places or streets" aria-label="Search places or streets"/></div>
      <div class="map-tabs"><button id="featured" class="chosen">Explore</button><button id="schools">Universities</button><button id="found">Visited</button></div>
      <div id="destinations"></div>
    </aside>`
    this.canvas=el('atlas')
    this.ctx=this.canvas.getContext('2d')!
    this.bind()
    this.resize()
    this.observed.observe(this.canvas)
    this.search()
    this.describe()
    if(!this.indexed.length)loadGazetteer().then(rows=>{this.indexed=rows;if(this.active&&this.query)this.search()})
      .catch(()=>{if(this.active)el('locate').title='Check your connection to search local names.'})
  }
  private bind(){
    const node=this.canvas
    const xy=(e:PointerEvent|WheelEvent)=>{
      const r=node.getBoundingClientRect()
      return {x:e.clientX-r.left,y:e.clientY-r.top}
    }
    el('map-plus').onclick=()=>this.zoom(1.86)
    el('map-minus').onclick=()=>this.zoom(1/1.86)
    el('map-center').onclick=()=>{this.center=this.pos(this.game.motion.pos);this.scale=.26;this.draw()}
    el('map-all').onclick=()=>{
      this.center={x:-144000,z:-137000}
      this.scale=Math.min(this.width/702000,this.height/809000)
      this.draw()
    }
    node.onpointerdown=e=>{
      if(e.button!==0)return
      node.setPointerCapture(e.pointerId)
      this.pointers.set(e.pointerId,xy(e))
      this.totalDrag=this.pointers.size>1?111:0
      if(this.pointers.size===2){
        const [a,b]=[...this.pointers.values()]
        this.lastScale=Math.hypot(a.x-b.x,a.y-b.y)
      }
    }
    node.onpointermove=e=>{
      const last=this.pointers.get(e.pointerId)
      if(!last)return
      const pt=xy(e)
      this.pointers.set(e.pointerId,pt)
      if(this.pointers.size===2){
        const [a,b]=[...this.pointers.values()]
        const d=Math.hypot(a.x-b.x,a.y-b.y)
        this.zoom(clamp(d/Math.max(this.lastScale,1),.67,1.5),(a.x+b.x)/2,(a.y+b.y)/2)
        this.lastScale=d
        return
      }
      const dx=pt.x-last.x,dy=pt.y-last.y
      this.totalDrag+=Math.hypot(dx,dy)
      this.center.x-=dx/this.scale
      this.center.z-=dy/this.scale
      this.draw()
    }
    node.onpointerup=e=>{
      if(!this.pointers.delete(e.pointerId)||this.totalDrag>6)return
      const pt=xy(e)
      const visible=this.pins.find(pin=>Math.hypot(pin.x-pt.x,pin.y-pt.y)<18)
      if(visible){this.select(visible.point,false);return}
      const p={x:this.center.x+(pt.x-this.width/2)/this.scale,z:this.center.z+(pt.y-this.height/2)/this.scale}
      if(!inBounds(p)){el('map-note').hidden=false;return}
      this.select({...p,name:'Map pin',area:district(p)},false)
    }
    node.onpointercancel=e=>this.pointers.delete(e.pointerId)
    node.onwheel=e=>{
      e.preventDefault()
      const p=xy(e)
      this.zoom(Math.exp(clamp(-e.deltaY*.0024,-.82,.82)),p.x,p.y)
    }
    const input=el<HTMLInputElement>('locate')
    input.oninput=()=>{
      this.query=input.value
      clearTimeout(this.searchTimer)
      this.searchTimer=window.setTimeout(()=>this.search(),110)
    }
    input.onkeydown=e=>{
      if(e.key==='Enter'&&input.value.trim()){
        this.query=input.value
        this.search()
        if(this.picks.length)this.select(this.picks[0])
        input.blur()
      }
    }
    for(const tab of ['featured','schools','found'])el(tab).onclick=()=>{
      this.query=input.value=''
      for(const other of ['featured','schools','found'])el(other).classList.toggle('chosen',other===tab)
      this.search()
    }
    el('destinations').onclick=e=>{
      const button=(e.target as Element).closest<HTMLElement>('[data-pick]')
      if(button)this.select(this.picks[Number(button.dataset.pick)])
    }
  }
  private pos(p:Point2){return {x:p.x,z:p.z}}
  private search(){
    if(!this.active)return
    const q=normalize(this.query)
    const player=this.game.motion.pos,mission=this.game.patrol.objective
    if(!q){
      const chosen=document.querySelector('.map-tabs .chosen')?.id
      if(chosen==='schools')this.picks=PICKS.filter(p=>/universit|college|rensselaer|suny/i.test(p.name))
      else if(chosen==='found')this.picks=this.game.book.points.map(i=>PICKS[i]).filter(Boolean)
      else this.picks=mission?[mission,...PICKS]:PICKS.slice()
    } else {
      const scores:{score:number;site:Spot}[]=[]
      const tokens=q.split(' ')
      const parse=this.query.trim().match(/^(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)$/)
      if(parse) {
        const a=Number(parse[1]),b=Number(parse[2])
        const coords=a<0?project(a,b):project(b,a)
        if(inBounds(coords))scores.push({score:-1,site:{...coords,name:'Coordinates',area:district(coords)}})
      }
      for(const item of [mission,...PICKS]){
        if(!item)continue
        const name=normalize(item.name)
        const all=name+' '+normalize(item.area+' '+(item.alias??''))
        if(tokens.every(t=>all.includes(t)))scores.push({score:name===q?0:name.startsWith(q)?1:name.includes(q)?2:4,site:item})
      }
      if(q.length>=2) {
        const first=tokens[0]
        for(const dataset of [this.indexed,...(q.length>=3?[this.roads]:[])]){
          let found=0
          for(const p of dataset){
            if(!p.name.toLowerCase().includes(first)&&!p.locality.toLowerCase().includes(first))continue
            const name=normalize(p.name)
            if(!tokens.every(t=>name.includes(t)||normalize(p.locality).includes(t)))continue
            if(!tokens.some(t=>name.includes(t)))continue
            const rank=(name===q?3:name.startsWith(q)?5:9)+(p.kind==='street'?.23:0)+Math.min(meters(player,p)*.000003,1.5)
            scores.push({score:rank,site:label(p)})
            if(++found>=210)break
          }
        }
        if(q.length>=3&&!this.roads.length&&!this.filling){
          this.filling=true
          streets().then(rows=>{this.roads=rows;if(this.active)this.search()}).catch(()=>{}).finally(()=>{this.filling=false})
        }
      }
      this.picks=[]
      for(const {site} of scores.sort((a,b)=>a.score-b.score)){
        if(this.picks.length>=27)break
        if(!this.picks.some(t=>site.name===t.name&&meters(site,t)<2950))this.picks.push(site)
      }
    }
    el('destinations').innerHTML=this.picks.map((s,i)=>pin(s,i,meters(s,player),s===mission)).join('')
      ||'<div class="empty">'+(q?this.filling?'Looking up street names…':'No places found. Try a street name, a town or coordinates.':'Visit a landmark to save it here.')+'</div>'
    el('destinations').scrollTop=0
  }
  private select(p:Spot,zoom=true) {
    if(!p)return
    this.selection=p
    this.game.sound.ui('select')
    el('map-note').hidden=true
    if(zoom){
      this.scale=Math.max(.19,this.scale)
      this.center=this.pos(p)
    }
    this.describe();this.draw()
  }
  private describe(){
    const s=this.selection,patrol=this.game.patrol,m=patrol.task
    const isTask=!!m&&!!patrol.objective&&!patrol.book.tracked&&meters(s,patrol.objective)<1
    const tracked=patrol.book.tracked&&meters(s,patrol.book.tracked)<1
    el('map-selection').innerHTML=`
      <div class="pin-name"><div><small>${safe(isTask?m!.title:s.area)} &nbsp; / &nbsp; ${distance(meters(s,this.game.motion.pos))}</small>
      <h2>${safe(s.name)}</h2><div class="digits">${describe(s)}</div></div></div>
      <div class="map-actions">
       <button class="primary" id="loc-go">${icon('bolt')}${isTask?'Go to mission':'Fast travel'}</button>
       <button id="loc-track">${icon('pin')}${tracked?'Clear pin':isTask?'Track':'Set waypoint'}</button>
       <button id="loc-ground">Street level</button>
      </div>`
    el('loc-go').onclick=()=>{
      if(!isTask&&patrol.trial>=0)patrol.choose()
      if(isTask)this.game.jumpTask()
      else void this.game.travel(s)
    }
    el('loc-track').onclick=()=>{
      if(!isTask)patrol.track(tracked?null:s)
      this.game.close()
      if(patrol.objective)this.game.chase.follow(patrol.objective)
    }
    el('loc-ground').onclick=()=>void this.game.travel({...s,street:true})
  }
  private zoom(f:number,x=this.width/2,y=this.height/2){
    const old=this.scale
    this.scale=clamp(this.scale*f,Math.min(.00045,this.width/940000),1.84)
    this.center.x+=(x-this.width/2)*(1/old-1/this.scale)
    this.center.z+=(y-this.height/2)*(1/old-1/this.scale)
    this.draw()
  }
  private bitmap(x:number,z:number,level:number) {
    const id=level+'_'+x+'_'+z
    let t=this.cache.get(id)
    if(!t){
      t={id,x,z,level,last:this.clock}
      this.cache.set(id,t)
      loadMapTile(x,z,level).then(image=>{
        if(!this.cache.has(id)){image?.close();return}
        t!.image=image
        this.draw()
      }).catch(()=>{this.cache.delete(id)})
    }
    t.last=this.clock
    return t
  }
  private paint(l:number,x:number,z:number,x0:number,z0:number) {
    let t=this.bitmap(x,z,l)
    while(!t.image&&t.level>0)t=this.bitmap(t.x>>1,t.z>>1,t.level-1)
    if(!t.image)return
    const size=span>>l,side=size*this.scale
    const blocks=1<<(l-t.level)
    const px=t.image.width/blocks
    const left=Math.round((low+x*size-x0)*this.scale),top=Math.round((low+z*size-z0)*this.scale)
    const right=Math.round((low+(x+1)*size-x0)*this.scale),bottom=Math.round((low+(z+1)*size-z0)*this.scale)
    this.ctx.drawImage(t.image,(x%blocks)*px,(z%blocks)*px,px,px,left,top,right-left+.42,bottom-top+.42)
  }
  private draw(){
    if(!this.active||this.frame)return
    this.frame=requestAnimationFrame(()=>{
      this.frame=0
      if(!this.active)return
      this.paintMap()
    })
  }
  private paintMap(){
    const c=this.ctx,w=this.width,h=this.height,u=this.scale
    this.clock++
    this.center.x=clamp(this.center.x,-484000,192000)
    this.center.z=clamp(this.center.z,-490000,221000)
    const x0=this.center.x-w*.5/u,z0=this.center.z-h*.5/u
    const x1=x0+w/u,z1=z0+h/u
    c.fillStyle='#0b1929';c.fillRect(0,0,w,h)
    const l=clamp(Math.ceil(Math.log2(u*span/512)),0,MAP_MAX_LEVEL)
    const size=span>>l
    const tile=(a:number)=>clamp(Math.floor((a-low)/size),0,(1<<l)-1)
    for(let z=tile(z0);z<=tile(z1);z++)for(let x=tile(x0);x<=tile(x1);x++)this.paint(l,x,z,x0,z0)
    if(this.cache.size>110){
      for(const t of this.cache.values())if(t.last<this.clock-4){
        t.image?.close()
        this.cache.delete(t.id)
      }
    }
    const p=this.game.motion.pos
    const X=(a:Point2)=>(a.x-x0)*u,Y=(a:Point2)=>(a.z-z0)*u
    c.save()
    c.lineWidth=1;c.font='800 11px Open, sans-serif';c.textAlign='center';c.textBaseline='middle'
    const occupied:{x:number;y:number;r:number}[]=[]
    this.pins=[]
    const draw=(point:Spot,kind='site',forced=false)=>{
      const x=X(point),y=Y(point)
      if(x<-24||x>w+24||y<-24||y>h+24)return
      const r=c.measureText(point.name).width*.5+10
      if(!forced&&occupied.some(a=>Math.abs(a.x-x)<r+a.r&&Math.abs(a.y-y)<54))return
      this.pins.push({x,y,point,kind});occupied.push({x,y,r})
      const selected=kind==='selected',active=kind==='task'
      const color=active?'#ffd469':selected?'#ff3756':'#d5fcff'
      c.save();c.translate(x,y)
      c.shadowBlur=6;c.shadowColor='#061120'
      c.fillStyle=selected||active?color:'#0e1f34'
      c.lineWidth=selected?2.7:1.8;c.strokeStyle=selected?'white':color
      c.rotate(Math.PI/4)
      const rad=selected?9:active?8:4.7
      c.fillRect(-rad,-rad,2*rad,2*rad);c.strokeRect(-rad,-rad,2*rad,2*rad)
      c.rotate(-Math.PI/4);c.fillStyle=selected?'#fff':color
      c.strokeStyle='#061321';c.lineWidth=4
      c.strokeText(point.name,0,-23);c.fillText(point.name,0,-23)
      c.restore()
    }
    const objective=this.game.patrol.objective
    c.strokeStyle='#ffda749b';c.setLineDash([5,7]);c.lineWidth=1.5
    c.beginPath();c.moveTo(X(p),Y(p));c.lineTo(X(this.selection),Y(this.selection));c.stroke();c.setLineDash([])
    draw(this.selection,'selected',true)
    if(objective&&meters(this.selection,objective)*u>55)draw(objective,'task')
    for(const s of PICKS)draw(s)
    const dx=X(p),dy=Y(p)
    if(dx>-48&&dy>-48&&dx<w+48&&dy<h+48){
      c.translate(dx,dy);c.rotate(this.game.chase.yaw)
      c.fillStyle='#67f3ff29';c.beginPath();c.arc(0,0,17,0,Math.PI*2);c.fill()
      c.beginPath();c.moveTo(0,-12);c.lineTo(8,9);c.lineTo(0,5);c.lineTo(-8,9);c.closePath()
      c.fillStyle='#a6f4ff';c.strokeStyle='#06162b';c.lineWidth=2.5;c.stroke();c.fill()
    }
    c.restore()
    const factor=10**Math.floor(Math.log10(86/u))
    const unit=factor*[5,2,1].find(k=>factor*k*u<=98)!
    el('map-scale').textContent=distance(unit)
    el('map-scale').style.width=Math.round(u*unit)+'px'
  }
  resize(){
    if(!this.active)return
    const r=this.canvas.getBoundingClientRect()
    if(!r.width||!r.height)return
    const dpi=Math.min(2,devicePixelRatio)
    this.width=r.width;this.height=r.height
    this.canvas.width=Math.floor(r.width*dpi);this.canvas.height=Math.floor(r.height*dpi)
    this.ctx.setTransform(dpi,0,0,dpi,0,0)
    this.draw()
  }
  close(){
    this.active=false
    this.observed.disconnect()
    cancelAnimationFrame(this.frame)
    this.frame=0
    clearTimeout(this.searchTimer)
  }
  dispose(){this.close();for(const t of this.cache.values())t.image?.close();this.cache.clear()}
}
