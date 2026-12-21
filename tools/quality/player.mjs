/** Input-only player for visual playtests on software-rendered build hosts.
 * Run under tools/play.mjs in a terminal with a unique PFX. The operator
 * only sees the ordinary game view and plays through real browser events.
 * The simulation clock advances on demand to let each tester look around
 * without the game running away during a screenshot or an input decision.
 * Never set actor, camera, target or world state through this harness. */
import {createInterface} from 'node:readline'
import {appendFileSync,mkdirSync} from 'node:fs'
export default async function play(page) {
 const dir='work/pilots/'+(process.env.PFX||'one').replace(/[^a-z0-9_-]/ig,'')
 mkdirSync(dir,{recursive:true})
 const input=createInterface({input:process.stdin,terminal:false})
 const held=new Set()
 let serial=0
 const frame=async(n=1)=>{
   await page.evaluate(ticks=>{
     for(let i=0;i<ticks;i++)window.highwire.tick(1/60,i===ticks-1)
   },n)
   const path=dir+'/'+String(serial++).padStart(3,'0')+'.jpg'
   await page.screenshot({path,type:'jpeg',quality:95,timeout:120000})
   console.log(path)
 }
 const keys=async spec=>{
   const want=new Set(spec==='-'||!spec?[]:spec.split('+'))
   for(const key of held)if(!want.has(key)){await page.keyboard.up(key);held.delete(key)}
   for(const key of want)if(!held.has(key)){await page.keyboard.down(key);held.add(key)}
 }
 const act=async(line)=>{
   const [op,arg='-',option,x2,y2]=line.trim().split(/\s+/)
   if(op==='tap')await page.keyboard.press(arg)
   else if(op==='click')await page.mouse.click(+arg,+option)
   else if(op==='point')await page.mouse.move(+arg,+option,{steps:5})
   else if(op==='drag'){
     await page.mouse.move(+arg,+option)
     await page.mouse.down()
     await page.mouse.move(+x2,+y2,{steps:10})
     await frame(8)
     await page.mouse.up()
   }else if(op==='look') {
     await page.mouse.wheel(+arg,+option)
   }else if(op==='see'){await frame();return}
   else {
     if(!Number.isFinite(+op)||+op<=0)throw Error('Use seconds then keys, e.g. 1.5 Shift+w')
     await keys(arg)
     let time=Math.min(600,Math.max(1,Math.round(+op*60)))
     const every=Math.max(1,Math.round(60*(+option||.4)))
     while(time>0){
       const ticks=Math.min(every,time)
       await frame(ticks)
       time-=ticks
     }
     return
   }
   await frame(2)
 }
 await frame()
 console.log('Ready. Enter seconds keys interval, tap key, click x y, drag x y x2 y2, see or quit.')
 for await (const command of input) {
    if(command.trim()==='quit')break
    try {
      appendFileSync(dir+'/route.txt',command+'\n')
      for(const group of command.split(';'))if(group.trim())await act(group)
    } catch(e){console.log('Input error',String(e).slice(0,160))}
    console.log('Ready')
 }
 await keys('-')
 input.close()
}
