/** node_modules/.bin/tsx tests/audio/browser.ts [--quick] [--mobile] */
import { createServer } from 'vite'
import { chromium } from 'playwright'
import { existsSync } from 'node:fs'
import { writeFile, mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
import type {} from './probe'

function wav(pcm:Buffer,rate:number) {
  const header=Buffer.alloc(44)
  header.write('RIFF',0)
  header.writeUInt32LE(pcm.length+36,4)
  header.write('WAVEfmt ',8)
  header.writeUInt32LE(16,16)
  header.writeUInt16LE(1,20)
  header.writeUInt16LE(2,22)
  header.writeUInt32LE(rate,24)
  header.writeUInt32LE(rate*4,28)
  header.writeUInt16LE(4,32)
  header.writeUInt16LE(16,34)
  header.write('data',36)
  header.writeUInt32LE(pcm.length,40)
  return Buffer.concat([header,pcm])
}

const quick=process.argv.includes('--quick')
const mobile=process.argv.includes('--mobile')
const dir='work/audio-cache'
await mkdir(dir,{recursive:true})
const server=await createServer({
  configFile:false,cacheDir:dir+'/vite',optimizeDeps:{include:['three']},
  server:{host:'127.0.0.1',port:3127,watch:null},
  logLevel:'warn',
})
await server.listen()
let browser
try {
  browser=await chromium.launch({
    executablePath:process.env.CHROMIUM || (existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),
    args:['--autoplay-policy=user-gesture-required'],
  })
  const page=await browser.newPage({hasTouch:mobile,isMobile:mobile})
  const faults:string[]=[]
  const requests:string[]=[]
  page.on('pageerror',e=>faults.push(e.message))
  page.on('request',r=>{if(r.url().endsWith('.mp3'))requests.push(r.url())})
  await page.route('**/listen*',route=>route.fulfill({
    contentType:'text/html',
    body:'<button disabled>Start</button><script type="module" src="/tests/audio/probe.ts"></script>',
  }))
  await page.goto(server.resolvedUrls!.local[0]+'listen'+(quick?'?quick':''))
  await page.locator('button').click({timeout:10000})
  await page.waitForFunction(()=>!!window.report||!!window.fault,undefined,{timeout:60000})
  const error=await page.evaluate(()=>window.fault)
  assert.equal(error,undefined)
  const {pcm:raw,...info}=await page.evaluate(()=>window.report!)
  const pcm=Buffer.from(raw,'base64')
  const path=dir+'/'+(quick?'quick':'demo')+(mobile?'-mobile':'')+'.wav'
  await writeFile(path,wav(pcm,info.rate))
  let peak=0,power=0,tail=0
  for(let i=0;i<pcm.length;i+=2) {
    const x=pcm.readInt16LE(i)/32768
    peak=Math.max(peak,Math.abs(x))
    power+=x*x
    if(i>=pcm.length-info.rate)tail=Math.max(tail,Math.abs(x))
  }
  const rms=Math.sqrt(power*2/pcm.length)
  console.log({path,...info,peak,rms,tail,seconds:pcm.length/(4*info.rate)})
  assert.deepEqual(faults,[])
  assert.equal(requests.length,3)
  assert.equal(info.cues,86)
  assert.ok(info.disposed&&info.muted<1e-6&&tail<0.0001)
  assert.ok(peak>0.08&&peak<1&&rms>0.009)
  assert.ok(info.voices>=1&&info.voices<=36)
  assert.ok(info.loops.includes('traffic')&&info.loops.includes('percussion'))
  if(!quick) {
    for(const name of ['fray','spool','coil','threat','rush','river','rain'])assert.ok(info.loops.includes(name))
    for(const name of ['attach','release','charge','burst','evade','land'])assert.ok(info.events.includes(name))
  }
} finally {
  await browser?.close()
  await server.close()
}
