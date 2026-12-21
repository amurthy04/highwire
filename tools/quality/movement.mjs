/** Check controls at the actual canvas, including a load spanning key events. */
import assert from 'node:assert/strict'
export default async function verify(page){
 const load=async()=>{
   await page.keyboard.press('Home')
   await page.waitForFunction(()=>window.highwire.busy)
 }
 const ready=()=>page.waitForFunction(()=>!window.highwire.busy,null,{timeout:60000})
 const read=()=>page.evaluate(()=>{
   const {input}=window.highwire
   const {horizontal,vertical,swing,trick,glide,strike,boost,jump,yaw,pitch}=input.read(1/60)
   return {horizontal,vertical,swing,trick,glide,strike,boost,jump,yaw,pitch}
 })
 // A click may fire at rest. Moving the pointer with the same button
 // held must orbit from the very first frame of the Home perch.
 const drag=async()=>{
   await page.mouse.move(446,237)
   await page.mouse.down()
   await page.mouse.move(690,237,{steps:10})
   const result=await page.evaluate(()=>{
     const g=window.highwire,old=g.motion.pos.clone(),yaw=g.chase.yaw
     for(let k=0;k<8;k++)g.tick(1/60,false)
     return {mode:g.motion.mode,distance:g.motion.pos.distanceTo(old),turn:g.chase.yaw-yaw}
   })
   await page.mouse.up()
   assert.equal(result.mode,'perch')
   assert.ok(result.distance<.001&&Math.abs(result.turn)>.5,'drag from Home '+JSON.stringify(result))
 }
 await drag()
 await page.keyboard.down('w')
 await load()
 await page.keyboard.down('Shift')
 await page.keyboard.press('t')
 await page.keyboard.down('f')
 await page.keyboard.press('r')
 await ready()
 const arrival=await read()
 assert.equal(arrival.vertical,1)
 assert.ok(arrival.swing&&!arrival.strike&&!arrival.trick&&!arrival.boost)
 await page.keyboard.up('w');await page.keyboard.up('f')
 await page.mouse.move(130,130)
 await read()
 await page.mouse.move(220,171,{steps:6})
 const glance=await read()
 assert.ok(glance.yaw>.1&&glance.pitch<-.05)
 assert.equal(glance.vertical,0)
 await page.keyboard.up('Shift')
 await page.mouse.move(120,256,{steps:5})
 const rested=await read()
 assert.ok(!rested.swing&&rested.yaw===0&&rested.pitch===0)
 await page.keyboard.down('d')
 await load()
 await page.keyboard.up('d')
 await ready()
 const canceled=await read()
 assert.equal(canceled.horizontal,0)
 await drag()
 await page.mouse.click(414,226)
 assert.equal((await read()).swing,true)
 assert.equal((await read()).swing,false)
 await page.keyboard.down('Shift')
 await page.keyboard.press('t')
 const press=await read()
 assert.ok(press.trick)
 assert.equal((await read()).trick,false)
 await page.keyboard.up('Shift')
 console.log('Movement inputs passed',{arrival,glance,canceled})
}
