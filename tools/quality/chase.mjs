import assert from 'node:assert/strict'
export default async function({p,out,log,shot}){
 const mode=process.env.PILOT||'timed'
 await p.exposeFunction('saveHUD',name=>p.screenshot({path:out+'/'+name+'.png'}))
 await p.keyboard.press('y')
 await p.waitForFunction(()=>window.highwire.world.street.pursuit&&!window.highwire.busy,null,{timeout:20000})
 const results=await p.evaluate(async mode=>{
   const g=window.highwire,m=g.motion,street=g.world.street,van=street.pursuit
   const events=[],trace=[],held=new Set()
   const press=(code,on)=>{
     if(on===held.has(code))return
     if(on)held.add(code);else held.delete(code)
     g.canvas.dispatchEvent(new KeyboardEvent(on?'keydown':'keyup',{code,bubbles:true,cancelable:true}))
     events.push([i,code,on])
   }
   let i=0
   const before=g.book.xp
   window.pics={}
   let last=-1,ended=0
   for(i=0;i<1650&&street.pursuit;i++){
     if(mode!=='fail'||i%9===0)await window.benchFrame()
     const underway=van.phase==='chase'
     press('ShiftLeft',mode!=='fail'&&i>=34&&underway)
     press('KeyW',mode!=='fail'&&i>=34&&underway)
     press('KeyB',mode==='hold'&&i>100&&underway||mode==='timed'&&underway&&van.inReach&&van.ready&&van.window<.59)
     g.tick(1/60,mode!=='fail'||i%24===0)
     if(last!==van.catches||i%10===0)trace.push([i,m.mode,van.phase,van.catches,Math.round(van.range*100)/100,van.ready,van.perfect,van.speed])
     if(i===70||i===177||last!==van.catches&&van.catches>0||van.phase==='saved'&&!ended)window.pics['chase-'+i]=g.canvas.toDataURL()
     if(mode!=='fail'&&(i===177||i===445||last!==van.catches&&van.catches>0))await window.saveHUD('hud-'+i)
     last=van.catches
     if(van.phase==='lost'||van.phase==='saved'){if(++ended>=64)break}
   }
   return {mode,phase:van.phase,catches:van.catches,perfect:van.perfect,ticks:i,gain:g.book.xp-before,events,trace}
 },mode)
 log('pursuit',results)
 const {writeFileSync}=await import('node:fs')
 for(const [key,url] of Object.entries(await p.evaluate(()=>window.pics)))writeFileSync(out+'/'+key+'.png',Buffer.from(url.split(',')[1],'base64'))
 await shot('finish')
 assert.equal(results.phase,mode==='fail'?'lost':'saved')
 if(mode!=='fail')assert.ok(results.catches===3&&results.gain>=100)
}
