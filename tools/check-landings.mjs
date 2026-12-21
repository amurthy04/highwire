// Give each stop the same approach and save evidence from the moving game's actual camera.
import {writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
export default async function checkStops(page,shot){
 const list=(process.env.PICKS||'8,9,10,11,0,1,2,7,14,24,33,41,6').split(',').map(Number)
 const pageErrors=[]
 const result=[]
 const prefix=process.env.PFX||'stops'
 page.on('pageerror',e=>pageErrors.push(e.message))
 await page.evaluate(async()=>{
   const {PICKS}=await import('/src/game/places.ts')
   const {landing,directionFor}=await import('/src/game/patrol.ts')
   const {baseOf}=await import('/src/motion/roof.ts')
   const {raycast,touches,roofAt}=await import('/src/motion/geometry.ts')
   window.stops={PICKS,landing,directionFor,baseOf,raycast,touches,roofAt}
   const game=window.highwire
   game.patrol.free()
 })
 for(const index of list) {
   const status=await page.evaluate(async([index,streetView])=>{
     const {PICKS,landing,directionFor,baseOf,raycast,touches,roofAt}=window.stops
     const g=window.highwire
     const p=PICKS[index]
     if(!p)throw Error('No site '+index)
     await g.travel({...p,street:streetView})
     if(g.busy||!g.ready)throw Error('Failed to load '+p.name)
     const world=g.world.spatial
     const m=g.motion
     const camera=g.chase.lens
     const inside=(v,height=1.88,r=.28)=>world.query(v.x,v.z,r+.01)
       .filter(b=>baseOf(b)<v.y+height && roofAt(b,v.x,v.z,r)>v.y+.05).length
     const landingTest=(street)=>{
       const {base,perch,forward}=landing(world,{...p,street},directionFor(p,null),undefined,g.world.street.walkCells?.())
       const surfaceHeight=base.y-world.floor(base.x,base.z)
       const xz=Math.hypot(base.x-p.x,base.z-p.z)
       return {inside:inside(base),perch,offset:+xz.toFixed(1),height:+surfaceHeight.toFixed(2),wet:world.water(base.x,base.z)&&surfaceHeight<.45}
     }
     const focus=m.pos.clone();focus.y+=m.mode==='perch'?.8:1.13
     const at=camera.position
     const blocked=!!raycast(world,focus,at,.14)
     const out={
       index,name:p.name,cameraBlocked:blocked,cameraInside:inside(at,.15,.12),cameraDist:+focus.distanceTo(at).toFixed(2),
       initial:landingTest(false),street:landingTest(true)
     }
     return out
   },[index,process.env.STREET==="1"])
   result.push(status);console.log('STOP',JSON.stringify(status))
   await writeFile('work/'+prefix+'.json',JSON.stringify({result,pageErrors},null,2))
   if(process.env.SNAPS!=='no')await shot(prefix+'-'+index)
 }
 const fail=result.filter(e=>e.initial.inside||e.street.inside||e.street.wet||e.street.perch||e.cameraBlocked||e.cameraInside||e.cameraDist<1)
 assert.deepEqual(pageErrors,[])
 assert.deepEqual(fail.map(x=>x.name),[],'Some arrivals are inside solid geometry or their cameras are occluded')
}
