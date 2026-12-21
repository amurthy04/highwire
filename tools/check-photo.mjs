import {mkdir,readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
export default async function testPhoto(p,shot){
 const dir='work/captures',prefix=process.env.PFX||'lens'
 const errs=[]
 p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>{if(m.type()==='error')errs.push(m.text().slice(0,400))})
 await mkdir(dir,{recursive:true})
 const rig=process.env.VIEW?await import('./photo-study.mjs'):null
 if(rig)await rig.approach(p)
 await p.keyboard.press('p')
 await p.waitForSelector('#camera-controls')
 const select=p.locator('[data-setting=still]')
 const command=async mode=>{
  await select.selectOption(mode)
  await p.locator('[data-act=capture]').click({timeout:90000})
 }
 const data=()=>p.evaluate(()=>{const g=window.highwire,c=g.chase.lens;return {p:g.motion.pos.toArray(),c:c.position.toArray(),f:c.fov,w:g.canvas.width,h:g.canvas.height,mode:g.photoMode,photo:g.photo}})
 const step=()=>p.evaluate(()=>{const g=window.highwire;g.tick(1/60,true);return [g.still?.index,g.pendingCapture,g.canvas.width,g.canvas.height]})
 if(rig)await rig.profile(p,process.env.VIEW.startsWith('{')?JSON.parse(process.env.VIEW):rig.samples[Number(process.env.VIEW)])
 else await p.locator('[data-setting=lens]').fill(process.env.LENS||'44')
 await step()
 const initial=await data();console.log('CAMERA',initial)
 const cancel=async()=>{
   await command('lens')
   assert.equal((await step())[0],1)
   await p.keyboard.press('Escape')
   const state=await data()
   assert.equal(state.photo,false)
   assert.equal(await p.evaluate(()=>window.highwire.pendingCapture),false)
 }
 for(const mode of (process.env.EXPORT||'instant,lens').split(',')){
   const saved=p.waitForEvent('download',{timeout:5400000})
   await command(mode)
   const count=mode==='instant'?1:mode==='lens'?16:32
   for(let i=0;i<count;i++){
    const state=await step()
    assert.equal(state[1],i!==count-1)
    if(i%4===0)console.log('EXPOSURE',mode,i+1,count,state)
   }
   const photo=await saved
   const output=dir+'/'+prefix+'-'+mode+'.png'
   await photo.saveAs(output)
   const raw=await readFile(output)
   assert.equal(raw.subarray(1,4).toString('ascii'),'PNG')
   const dims=[raw.readUInt32BE(16),raw.readUInt32BE(20)]
   if(mode!=='print')assert.deepEqual(dims,[initial.w,initial.h])
   else assert.ok(Math.max(...dims)>=2878)
   const end=await data()
   assert.deepEqual(end.p,initial.p)
   assert.deepEqual(end.c,initial.c)
   assert.deepEqual([end.w,end.h],[initial.w,initial.h])
   console.log('SAVED',mode,dims,raw.length)
 }
 await cancel()
 assert.deepEqual(errs,[])
 console.log('PASSED PNG capture, stable subject, lens recovery, cancellation')
}
