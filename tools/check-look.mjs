import assert from 'node:assert/strict'

// Use real mouse events and keyboard input with the packaged browser harness.
export default async function look(page){
 const step=frames=>page.evaluate(frames=>{
   const g=window.highwire
   for(let k=0;k<frames;k++)g.tick(1/60,false)
   return {mode:g.motion.mode,yaw:g.chase.yaw,lines:g.motion.anchors.length,swing:g.motion.swingHeld}
 },frames)
 await page.keyboard.down('r')
 await step(56)
 await page.keyboard.up('r')
 const rising=await step(41)
 assert.ok(!rising.swing&&rising.lines===0)
 await page.mouse.move(460,235)
 await page.mouse.down()
 await step(1)
 await page.mouse.move(370,310,{steps:10})
 const dragged=await step(8)
 await page.mouse.up()
 const coast=await step(4)
 assert.ok(Math.abs(dragged.yaw-rising.yaw)>.22)
 assert.ok(!dragged.swing&&!dragged.lines&&!coast.swing&&!coast.lines)
 await page.mouse.down()
 const held=await step(3)
 assert.equal(held.swing,true)
 await page.mouse.move(440,276,{steps:10})
 assert.equal((await step(6)).swing,true)
 await page.mouse.up()
 assert.equal((await step(1)).swing,false)
 await page.keyboard.down('Shift')
 assert.equal((await step(1)).swing,true)
 await page.keyboard.up('Shift')
 assert.equal((await step(1)).swing,false)
 console.log('Airborne free look, hold, release and direct keyboard cast verified',rising,dragged)
}
