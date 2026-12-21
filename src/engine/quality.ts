import type {Quality} from '../environment'
import type {Settings} from '../game/records'

/** Keep the HTML interface at native panel resolution. Split the pixel budget
 * between the device's real viewport, scene cost and requested detail. */
export function qualityFor(canvas:HTMLCanvasElement,settings:Settings):Quality|'cinematic' {
  if(['cinematic','high','medium','low'].includes(settings.quality))return settings.quality as Quality|'cinematic'
  const gl=canvas.getContext('webgl2',{powerPreference:'high-performance',alpha:false,stencil:false,antialias:false})
  if(!gl)throw new Error('WebGL 2 is unavailable. Turn on graphics acceleration in your browser and reopen the game.')
  const ext=gl.getExtension('WEBGL_debug_renderer_info')
  const gpu=ext?String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)):''
  if(/swiftshader|llvmpipe|software rasterizer/i.test(gpu))return 'low'
  if(/Apple M[1-9]|Apple GPU/i.test(gpu)&&!/(iPad|iPhone|iPod)/i.test(navigator.userAgent)&&navigator.maxTouchPoints<2)return 'cinematic'
  if(/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)||navigator.maxTouchPoints>2&&matchMedia('(pointer:coarse)').matches)
    return navigator.hardwareConcurrency>5?'medium':'low'
  if(/UHD Graphics|Intel\(R\) HD|HD Graphics 6|Iris/i.test(gpu)||navigator.hardwareConcurrency<5)return 'medium'
  return 'high'
}
export class PixelBudget {
  private scale=1
  private history=0
  private samples=0
  private slow=0
  private fast=0
  private cooldown=3.5
  enabled=true
  constructor(private q:Quality,private software:boolean,private cinematic=false){}
  pixelRatio(settings:Settings,photo=false) {
    const budget=this.cinematic?8294400:photo?5600000:this.software&&this.q==='low'?415000:this.q==='low'?1024000:this.q==='medium'?1570000:2860000
    const area=Math.max(1,innerWidth*innerHeight)
    const top=Math.min(Math.max(1,devicePixelRatio),Math.sqrt(budget/area))
    const scale=photo?1:this.enabled&&settings.quality==='auto'?this.scale:1
    return Math.min(Math.sqrt(8294400/area),top*settings.resolution*scale)
  }
  /** Amortise render-target recreation. Ignore long pauses and startup. */
  tick(dt:number){
    if(!this.enabled||dt>.35||dt<=0||(this.cooldown-=dt)>0)return false
    // Bound isolated compilation and garbage collection stalls. Repeated missed
    // refreshes still count toward the two-window reduction threshold.
    // The cinematic overload threshold is 52 ms. Preserve the signal for
    // sustained 15–20 fps runs, but cap individual stalls to one bad frame.
    this.history+=Math.min(dt,this.cinematic?.083:.05)
    this.samples++
    if(this.history<1.4)return false
    const ms=this.history*1000/this.samples
    this.samples=this.history=0
    // On Apple silicon prioritise native pixels through the 30 fps range.
    this.slow=ms>(this.cinematic?37:19.3)?this.slow+1:0
    this.fast=ms<(this.cinematic?31:17.3)?this.fast+1:0
    let next=this.scale
    if(this.slow>=2)next=Math.max(this.cinematic?.75:.62,this.scale-(ms>(this.cinematic?52:29)?.15:.075))
    if(this.fast>=7)next=Math.min(1,this.scale+.065)
    if(next===this.scale)return false
    this.scale=next
    this.slow=this.fast=0
    this.cooldown=4
    return true
  }
  reset(){this.scale=1;this.history=this.slow=this.fast=this.samples=0;this.cooldown=3.5}
}
