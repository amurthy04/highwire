/** Exercise the production worker, real AudioContext and live device toggle
 * without creating a WebGL scene. Run from the game root. */
import assert from 'node:assert/strict'
import {existsSync} from 'node:fs'
import {chromium} from 'playwright'
import {createServer} from 'vite'

const server=await createServer({
  configFile:false,cacheDir:'work/audio-cache/vite-live',
  server:{host:'127.0.0.1',port:3445,watch:null},logLevel:'warn',
  optimizeDeps:{include:['three']},
})
let browser
try {
  await server.listen()
  browser=await chromium.launch({
    executablePath:process.env.CHROMIUM||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),
    args:['--no-sandbox','--disable-gpu','--autoplay-policy=user-gesture-required'],
  })
  const page=await browser.newPage()
  const errors=[],workers=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('worker',w=>workers.push(w.url()))
  await page.route('**/live-audio',route=>route.fulfill({
    contentType:'text/html',
    body:'<button>Play</button>',
  }))
  await page.goto(server.resolvedUrls.local[0]+'live-audio')
  await page.evaluate(async()=>{
    const {Mixer}=await import('/src/audio/mixer.ts')
    const {DEFAULT_SOUND}=await import('/src/audio/types.ts')
    const {textureNames}=await import('/src/audio/textures.ts')
    const {Motion}=await import('/src/motion/index.ts')
    const {north,avenue}=await import('/tests/motion/fixtures.ts')
    const {PerspectiveCamera}=await import('/node_modules/three/build/three.module.js')
    const world=avenue()
    const motion=new Motion(world)
    motion.teleport(north.clone().set(0,0,0),north)
    const frame={motion,camera:new PerspectiveCamera(),ground:0,water:false,world}
    document.querySelector('button').onclick=()=>{
      const ctx=new AudioContext({sampleRate:48000})
      const mixer=new Mixer(ctx,DEFAULT_SOUND)
      void ctx.resume()
      const levels=ctx.createAnalyser()
      mixer.master.connect(levels)
      const meter=new Float32Array(levels.fftSize)
      const peak=()=>{
        levels.getFloatTimeDomainData(meter)
        return Math.max(...meter)
      }
      const options={at:{x:4,y:1,z:-6},seed:36,range:15,gain:.6,rate:1,hz:6500}
      const live=window.live={ctx,mixer,peak,on:true,settings:DEFAULT_SOUND,expected:textureNames.length}
      const update=()=>{
        if(live.on)mixer.track('probe','diesel',options)
        mixer.update(frame,1,0)
      }
      live.interval=setInterval(update,35)
    }
  })
  await page.locator('button').click()
  await page.waitForFunction(()=>window.live?.mixer.layers.bank.size===window.live?.expected&&window.live.peak()>.01)
  const info=await page.evaluate(()=>{
    const {mixer,peak,ctx}=window.live
    return {
      level:peak(),sampleRate:ctx.sampleRate,
      layers:mixer.layers.bank.size,
      bytes:[...mixer.layers.bank.values()].reduce((n,clip)=>n+clip.data.length*4,0),
      initially:[...mixer.spatial][0].panningModel,
    }
  })
  assert.equal(info.initially,'HRTF')
  assert.ok(info.level<1&&info.layers>=11)
  assert.ok(workers.some(url=>url.includes('textureWorker.ts')))
  for(const headphones of [false,true]){
    await page.evaluate(headphones=>{
      const {mixer,settings}=window.live
      mixer.settings({...settings,headphones})
    },headphones)
    await page.waitForFunction(headphones=>{
      const {mixer,peak}=window.live
      return [...mixer.spatial].every(p=>p.panningModel===(headphones?'HRTF':'equalpower'))&&mixer.tracking.size===1&&peak()>.002
    },headphones)
  }
  await page.evaluate(()=>{window.live.on=false})
  await page.waitForFunction(()=>!window.live.mixer.tracking.size&&window.live.peak()<.0001)
  await page.evaluate(async()=>{
    const {ctx,mixer,interval}=window.live
    clearInterval(interval)
    mixer.dispose()
    await ctx.close()
  })
  assert.deepEqual(errors,[])
  console.log({worker:true,headphoneSwitch:true,retired:true,...info})
} finally {await browser?.close();await server.close()}
