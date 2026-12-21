/** Check real WebGPU texture presentation numerically. This forces device
 * detection on a software adapter. It cannot test an actual panel's peak. */
import assert from 'node:assert/strict'
import {chromium} from 'playwright'
const b=await chromium.launch({executablePath:process.env.CHROME||'/usr/bin/chromium',headless:true,args:['--disable-dev-shm-usage','--no-sandbox','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--enable-unsafe-webgpu','--use-gl=angle',...(process.env.VULKAN?['--use-angle=vulkan','--use-vulkan=swiftshader','--enable-features=Vulkan,VulkanFromANGLE,UseSkiaRenderer']:['--use-angle=swiftshader']),'--enable-webgl']})
const p=await b.newPage()
const errors=[]
p.on('console',m=>{if(['error','warning'].includes(m.type()))console.log(m.text().slice(0,850));errors.push(m.text().slice(0,240))})
try{
 await p.route('**/favicon.ico',r=>r.fulfill({status:204}))
 await p.goto((process.env.URL||'http://127.0.0.1:3312')+'/credits.txt')
 const data=await p.evaluate(async({wide,offscreen})=>{
  const {WideDisplay}=await import('/src/engine/display.ts')
  const c=document.createElement('canvas')
  document.body.append(c)
  c.width=c.height=2
  const gl=c.getContext('webgl2',{alpha:false,antialias:false,preserveDrawingBuffer:false})
  const renderer={getContext:()=>gl,set outputColorSpace(x){gl.drawingBufferColorSpace=x},get outputColorSpace(){return gl.drawingBufferColorSpace}}
  const fallback=new WideDisplay(renderer,c,false)
  const initial=fallback.description
  fallback.dispose()
  const alternate=matchMedia('(max-width: 1px)')
  const media={matches:true,addEventListener(){},removeEventListener(){}}
  window.matchMedia=q=>q.includes("p3")&&!wide?alternate:media
  if(!navigator.gpu)throw Error('No test adapter')
  const request=navigator.gpu.requestAdapter.bind(navigator.gpu)
  const ad=await request()
  if(!ad)throw Error('Cannot exercise WebGPU')
  if(offscreen==null)offscreen=ad.info?.isFallbackAdapter||/swiftshader|llvmpipe/i.test(ad.info?.description||'')
  const gpu=await ad.requestDevice()
  const faults=[];void gpu.lost.then(d=>{if(d.reason!=='destroyed')console.warn('lost',d.reason,d.message)})
  gpu.onuncapturederror=e=>{faults.push(e.error.message);console.error(e.error.message)}
  // Change *only* the capability gate in this isolated page. The texture
  // format, copy, transfer shader, render and numeric readback are native.
  navigator.gpu.requestAdapter=async()=>({info:{isFallbackAdapter:false},requestDevice:async()=>gpu})
  const configure=GPUCanvasContext.prototype.configure
  GPUCanvasContext.prototype.configure=function(desc){
    return configure.call(this,{...desc,usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_SRC})
  }
  // Headless Dawn sometimes cannot create a half-float native swapchain.
  // This additional path uses the same GPU shader, command encoder, manager
  // and uploads but substitutes a readback-capable GPUTexture for the output.
  if(offscreen){
    let image
    GPUCanvasContext.prototype.getCurrentTexture=function(){
      const {canvas}=this
      if(!image||image.width!==canvas.width||image.height!==canvas.height){
        image?.destroy()
        image=gpu.createTexture({format:'rgba16float',size:{width:canvas.width,height:canvas.height},usage:GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.COPY_SRC})
      }
      return image
    }
  }
  const display=new WideDisplay(renderer,c,true)
  for(let i=0;i<1200&&!display.active&&!display.failed;i++)await new Promise(requestAnimationFrame)
  if(!display.active)throw Error('HDR presentation inactive '+display.description)
  const description=display.description
  const half=x=>x===0?0:((x&32768)?-1:1)*(1+(x&1023)/1024)*2**(((x>>10)&31)-15)
  const render=async(w,h)=>{
    c.width=w;c.height=h
    const values=[.018,.185,1.04,3.4]
    gl.enable(gl.SCISSOR_TEST)
    for(let j=0;j<h;j++)for(let i=0;i<w;i++){
      const level=values[(j%2)*2+(i%2)]
      const code=Math.log2(1+64*level)/8
      gl.clearColor(code,code,code,1);gl.scissor(i,h-1-j,1,1);gl.clear(gl.COLOR_BUFFER_BIT)
    }
    gl.disable(gl.SCISSOR_TEST)
    if(!display.present(true))throw Error('GPU presentation failed')
    const buffer=gpu.createBuffer({size:h*256,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ})
    const cmd=gpu.createCommandEncoder()
    cmd.copyTextureToBuffer({texture:display.live.ctx.getCurrentTexture()},{buffer,bytesPerRow:256},[w,h])
    gpu.queue.submit([cmd.finish()])
    await buffer.mapAsync(GPUMapMode.READ)
    const data=new Uint16Array(buffer.getMappedRange())
    const out=[0,4,128,132].map((offset,i)=>[values[i],half(data[offset])])
    buffer.unmap();buffer.destroy()
    return out
  }
  const levels=await render(2,2),resized=await render(9,5)
  display.present(false)
  const inactive=display.live.screen.style.display
  display.setAutomatic(false)
  const after=display.description
  display.dispose()
  return {offscreen,initial,description,levels,resized,inactive,after,overlay:!!document.getElementById('extended-picture'),faults}
 },{wide:process.env.P3!=='0',offscreen:process.env.OFFSCREEN==null?null:process.env.OFFSCREEN==='1'})
 console.log('PRESENTATION',JSON.stringify(data))
 assert.deepEqual(data.faults,[])
 for(const [target,v] of [...data.levels,...data.resized])assert.ok(Math.abs(target-v)<target*.034+.0002,JSON.stringify({target,v}))
 assert.equal(data.overlay,false);assert.equal(data.after,'sRGB')
 assert.equal(data.inactive,'none');assert.ok(data.description.includes('HDR'))
 assert.ok(!errors.some(e=>e.includes('validation error')),JSON.stringify(errors))
}finally{await b.close()}
