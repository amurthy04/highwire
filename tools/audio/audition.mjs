/** Audio-only verification for machines without a real-time GPU.
 * node tools/audio/audition.mjs [label] [--probe] [--speakers]
 * AIR_ROOT=../another-build/src/audio swaps only the mixer for a comparison. */
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {existsSync} from 'node:fs'
import {resolve} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import assert from 'node:assert/strict'
const name=process.argv[2]||'spatial'
if(!/^[\w-]+$/.test(name))throw new TypeError('Expected a simple output name')
const original=process.env.AIR_ROOT
const mode={headphones:!process.argv.includes('--speakers'),probe:process.argv.includes('--probe'),rate:Number(process.env.RATE||44100)}
const out='work/audio-cache/'+name
await mkdir('work/audio-cache',{recursive:true})
const plugins=original?[{name:'old-mixer',setup(b){b.onResolve({filter:/^\.\.\/\.\.\/src\/audio\//},args=>({path:resolve(original,args.path.split('/').pop()+'.ts')}))}}]:[]
const program=await build({entryPoints:['tests/audio/audition.ts'],write:false,bundle:true,format:'iife',
  nodePaths:[resolve('node_modules')],globalName:'AudioQA',plugins,define:{'import.meta.env':'{}'},logLevel:'silent'})
const browser=await chromium.launch({
  executablePath:process.env.CHROMIUM || (existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),
  args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'],
})
try{
 const page=await browser.newPage()
 const faults=[]
 page.on('pageerror',e=>faults.push(e.message))
 page.on('console',m=>{if(process.env.VERBOSE||m.type()==='error'||m.type()==='warning')console.error(m.text().slice(0,360))})
 await page.addScriptTag({content:program.outputFiles[0].text})
 const banks={}
 if(!mode.probe)for(const k of ['action','world','music'])banks[k]=(await readFile('public/audio/'+k+'.mp3')).toString('base64')
 const watchdog=setTimeout(()=>{void page.close()},90000)
 const {pcm,...report}=await page.evaluate(async args=>window.AudioQA.audition(args),{...mode,banks}).finally(()=>clearTimeout(watchdog))
 assert.deepEqual(faults,[])
 assert.equal(report.nonfinite,0)
 assert.ok(report.peak<.995&&report.peak>.01)
 if(mode.probe&&!original){
   const [left,right,front,rear,above,far,near]=report.stats
   assert.ok(left.dbL>left.dbR+6&&right.dbR>right.dbL+6,'lateral level contrast')
   assert.ok(Math.abs((far.firstL-near.firstL)-40000/343)<1,'speed-of-sound propagation')
   assert.ok(Number.isFinite(above.dbL)&&above.dbL>-80,'overhead response')
   assert.equal(report.hrtfNodes,mode.headphones?7:0,'headphone mode selection')
   if(mode.headphones){
     assert.ok(left.onsetLagUs>300&&left.onsetLagUs<1200&&right.onsetLagUs< -300,'head shadow timing')
     assert.ok(Math.abs(front.dbL-rear.dbL)>.5,'front-back response')
   }else assert.ok(Math.abs(left.onsetLagUs)<80,'speaker path')
 }else if(!mode.probe){
   assert.ok(report.stats.at(-1).dbL< -96&&report.stats.at(-1).dbR< -96,'mute')
 }
 const data=Buffer.from(pcm,'base64')
 assert.equal(data.length,report.frames*4)
 const header=Buffer.alloc(44)
 header.write('RIFF')
 header.writeUInt32LE(data.length+36,4)
 header.write('WAVEfmt ',8)
 header.writeUInt32LE(16,16)
 header.writeUInt16LE(1,20)
 header.writeUInt16LE(2,22)
 header.writeUInt32LE(mode.rate,24)
 header.writeUInt32LE(mode.rate*4,28)
 header.writeUInt16LE(4,32)
 header.writeUInt16LE(16,34)
 header.write('data',36)
 header.writeUInt32LE(data.length,40)
 await writeFile(out+'.wav',Buffer.concat([header,data]))
 await writeFile(out+'.json',JSON.stringify(report,null,2)+'\n')
 console.log(JSON.stringify(report,null,2))
} finally{await browser.close()}
