/// <reference types="@webgpu/types" />
import {ColorManagement,SRGBColorSpace,type WebGLRenderer} from 'three'
import { DisplayP3ColorSpace,DisplayP3ColorSpaceImpl } from 'three/addons/math/ColorSpaces.js'

ColorManagement.define({[DisplayP3ColorSpace]:DisplayP3ColorSpaceImpl})

/**
 * Restore a limited amount of scene-referred highlight energy for displays
 * with native headroom. The WebGL backbuffer is 8 bits even on an XDR panel.
 * Log transport with final temporal dithering keeps the pass on GPU and
 * allows the native compositor to decide the actual available peak.
 */
export const highlightTransfer=/* glsl */`
  #ifdef FILM_METER
    if(extendedOutput>.5){
      vec3 base=sRGBTransferEOTF(vec4(max(gl_FragColor.rgb,vec3(0.)),1.)).rgb;
      float intensity=max(0.,dot(color,vec3(.2126,.7152,.0722))-.825);
      float extra=2.68*(1.-exp(-.296*intensity));
      vec3 hdrColor=base*(1.+extra*(1.-injury));
      gl_FragColor.rgb=log2(1.+64.*max(hdrColor,vec3(0.)))*.125;
      gl_FragColor.rgb+=grit/255.;
      return;
    }
  #endif
`

export const displayWGSL=/* wgsl */`
@group(0) @binding(0) var logImage: texture_2d<f32>;
@vertex fn vertex(@builtin(vertex_index) id: u32) -> @builtin(position) vec4f {
  let corners = array<vec2f, 3>(vec2f(-1.,-1.), vec2f(3.,-1.), vec2f(-1.,3.));
  return vec4f(corners[id],0.,1.);
}
@fragment fn display(@builtin(position) p: vec4f) -> @location(0) vec4f {
  let src = textureLoad(logImage,vec2i(p.xy),0).rgb;
  let light = (exp2(8.0*src)-vec3f(1.0))/64.0;
  return vec4f(light,1.0);
}
`
interface LiveSurface {
  gpu:GPUDevice
  ctx:GPUCanvasContext
  pipe:GPURenderPipeline
  screen:HTMLCanvasElement
  input?:GPUTexture
  textures?:GPUBindGroup
}

/** UI and input stay on their original elements. The second canvas is a
 * presentation surface only, allocated on wide range displays. The photo
 * exporter always receives conventional colour-managed pixels. */
export class WideDisplay {
  private live?:LiveSurface
  private enabled=true
  private generation=0
  private gamut:PredefinedColorSpace='srgb'
  private range=matchMedia('(dynamic-range: high)')
  private wide=matchMedia('(color-gamut: p3)')
  private failed=false
  private allowed:boolean
  private readonly onScreen=()=>this.choose()
  constructor(private renderer:WebGLRenderer,private source:HTMLCanvasElement,allowHDR:boolean){
    this.allowed=allowHDR
    this.range.addEventListener?.('change',this.onScreen)
    this.wide.addEventListener?.('change',this.onScreen)
    this.choose()
  }
  get active(){return !!this.live&&this.enabled}
  get description(){
    return this.active?(this.gamut==='display-p3'?'HDR · Display P3':'HDR'):
      this.gamut==='display-p3'?'Display P3':'sRGB'
  }
  setAutomatic(value:boolean){
    if(this.enabled===value)return
    this.enabled=value
    this.choose()
  }
  private choose(){
    this.release()
    const gl=this.renderer.getContext()
    let next:PredefinedColorSpace='srgb'
    if(this.enabled&&this.wide.matches&&'drawingBufferColorSpace' in gl){
      try{
        this.renderer.outputColorSpace=DisplayP3ColorSpace
        if(gl.drawingBufferColorSpace===DisplayP3ColorSpace)next=DisplayP3ColorSpace
      }catch{/* Fall back to the browser's standard canvas. */}
    }
    if(next==='srgb'&&this.renderer.outputColorSpace!==SRGBColorSpace)this.renderer.outputColorSpace=SRGBColorSpace
    this.gamut=next
    if(!this.enabled){this.failed=false;return}
    if(this.allowed&&!this.failed&&this.range.matches&&navigator.gpu)void this.configure(this.generation)
  }
  private async configure(ticket:number){
    let gpu:GPUDevice|undefined
    let ctx:GPUCanvasContext|null=null
    try{
      const adapter=await navigator.gpu.requestAdapter({powerPreference:'high-performance'})
      if(!adapter||ticket!==this.generation||adapter.info?.isFallbackAdapter)return
      gpu=await adapter.requestDevice()
      if(ticket!==this.generation)return
      const screen=document.createElement('canvas')
      screen.setAttribute('aria-hidden','true')
      screen.id='extended-picture'
      screen.style.cssText='pointer-events:none;position:absolute;inset:0;display:none;width:100%;height:100%'
      screen.width=this.source.width
      screen.height=this.source.height
      ctx=screen.getContext('webgpu')
      if(!ctx)return
      const format='rgba16float'
      gpu.pushErrorScope('validation')
      ctx.configure({device:gpu,format,alphaMode:'opaque',colorSpace:this.gamut,toneMapping:{mode:'extended'}})
      const properties=ctx.getConfiguration?.()
      if(properties?.toneMapping?.mode!=='extended'||properties.format!==format||properties.colorSpace!==this.gamut)return
      const module=gpu.createShaderModule({label:'Highwire display response',code:displayWGSL})
      const pipe=await gpu.createRenderPipelineAsync({
        layout:'auto',vertex:{module,entryPoint:'vertex'},fragment:{module,entryPoint:'display',targets:[{format}]}
      })
      const validation=await gpu.popErrorScope()
      if(validation||ticket!==this.generation)return
      this.live={gpu,ctx,pipe,screen}
      this.source.after(screen)
      const lost=()=>{
        if(ticket===this.generation){this.failed=true;this.release()}
      }
      gpu.addEventListener('uncapturederror',lost)
      void gpu.lost.then(lost)
    }catch{
      if(ticket===this.generation)this.failed=true
    }finally{
      if(!this.live||this.live.gpu!==gpu){
        ctx?.unconfigure()
        gpu?.destroy()
      }
    }
  }
  /** Called immediately after drawing the logarithmic frame, before the
   * default WebGL framebuffer can be discarded by the window compositor. */
  present(encoded:boolean) {
    const l=this.live
    if(!l)return !encoded
    if(!encoded){l.screen.style.display='none';return true}
    const {source}=this
    const {gpu,screen,pipe,ctx}=l
    try{
      const width=source.width,height=source.height
      if(!l.input||screen.width!==width||screen.height!==height){
        screen.width=width;screen.height=height
        l.input?.destroy()
        l.input=gpu.createTexture({
          size:{width,height},format:'rgba8unorm',
          usage:GPUTextureUsage.COPY_DST|GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.RENDER_ATTACHMENT
        })
        l.textures=gpu.createBindGroup({layout:pipe.getBindGroupLayout(0),entries:[{binding:0,resource:l.input.createView()}]})
      }
      gpu.queue.copyExternalImageToTexture({source},{texture:l.input,colorSpace:this.gamut},{width,height})
      const cmd=gpu.createCommandEncoder()
      const pass=cmd.beginRenderPass({colorAttachments:[{
        view:ctx.getCurrentTexture().createView(),loadOp:'clear',clearValue:[0,0,0,1],storeOp:'store'
      }]})
      pass.setPipeline(pipe)
      pass.setBindGroup(0,l.textures!)
      pass.draw(3)
      pass.end()
      gpu.queue.submit([cmd.finish()])
      if(screen.style.display!=='block')screen.style.display='block'
      return true
    }catch{
      this.failed=true
      this.release()
      return false
    }
  }
  private release(){
    const l=this.live
    this.generation++
    this.live=undefined
    if(l){
      l.screen.remove()
      l.input?.destroy()
      l.ctx.unconfigure()
      l.gpu.destroy()
    }
  }
  dispose(){
    this.range.removeEventListener?.('change',this.onScreen)
    this.wide.removeEventListener?.('change',this.onScreen)
    this.release()
  }
}
