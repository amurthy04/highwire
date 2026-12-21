// From work/game: PORT=0 RUN=crossing OUT=../crossing-qa W=1280 H=720 node tools/quality/bench.mjs
// One legal starting travel, then Playwright key events. The inspect clock is
// fixed (60 Hz, or set CROSS_HZ=30). Every tick draws a full frame. Screenshot
// gaps are outside the frame-time samples, but never skip simulation steps.
export default async function({p,log,shot,settle}){
 const hz=Number(process.env.CROSS_HZ??60), frames=[], controls=[]
 if(hz!==30&&hz!==60)throw Error('CROSS_HZ must be 30 or 60')
 const start=await p.evaluate(async()=>{
   const g=window.highwire
   await g.travel({x:-1665,z:-939,name:'Hudson River',area:'Manhattan',street:true,dx:-1,dz:0})
   if(g.busy||g.paused)throw Error('Shoreline travel failed')
   return g.loadNumber
 })
 await settle()
 const capture=async(n,stopAt)=>p.evaluate(async({n,stopAt,hz,start,offset})=>{
   const g=window.highwire,m=g.motion,s=g.world.spatial
   const {unproject}=await import('/src/geo/types.ts')
   const {inBounds}=await import('/src/game/places.ts')
   const rows=[]
   function sample(i,rafMS,submitMS){
     const {x,y,z}=m.pos, {lon,lat}=unproject(x,z)
     const r=g.film.renderer.info
     const state=inBounds(m.pos,0)?'NJ':inBounds(m.pos,1)?'NY':'outside'
     const tile=g.world.tileAt(x,z)
     return {i,seconds:i/hz,x,y,z,lon,lat,state,water:s.water(x,z),grounded:m.grounded,
       mode:m.mode,speed:m.vel.length(),floor:s.floor(x,z),lines:m.anchors.length,
       detail:tile?[tile.tx,tile.tz]:null,ahead:!!g.world.tileAt(x-180,z),pending:g.world.pending,
       warnings:g.world.warnings,draws:r.render.calls,triangles:r.render.triangles,rafMS,submitMS}
   }
   if(!n)return [sample(0,null,null)]
   let prev
   for(let j=0;j<n;j++){
     if(g.busy||g.paused||g.stop||g.loadNumber!==start)throw Error('Interrupted route at '+(offset+j))
     const now=await window.benchFrame()
     const t=performance.now()
     g.tick(1/hz)
     rows.push(sample(offset+j,prev==null?null:now-prev,performance.now()-t))
     prev=now
     if(m.pos.x<=stopAt)break
   }
   return rows
 },{n,stopAt,hz,start,offset:frames.length})
 frames.push(...await capture(0))
 const initial=frames[0]
 if(initial.state!=='NY'||initial.water||!initial.grounded)throw Error('Invalid NY shore '+JSON.stringify(initial))
 await shot('hudson-ny')
 const shift=async down=>{
   await p.keyboard[down?'down':'up']('ShiftLeft')
   controls.push({afterFrame:frames.length-1,key:'ShiftLeft',down})
 }
 await shift(true)
 try{
   for(const [name,x] of [['depart',-1810],['midriver',-2600],['approach',-3400],['shore',-3513]]){
     const max=hz*50-frames.length
     frames.push(...await capture(max,x))
     await shot('hudson-'+name)
     if(frames.at(-1).x>x)break
   }
 }finally{await shift(false)}
 frames.push(...await capture(4*hz))
 await shot('hudson-nj')
 const stats=values=>{
   const a=values.filter(v=>v!=null).sort((a,b)=>a-b)
   const percentile=q=>a[Math.ceil(q*a.length)-1]
   return {n:a.length,mean:a.reduce((s,v)=>s+v,0)/a.length,p50:percentile(.5),p95:percentile(.95),p99:percentile(.99),max:a.at(-1)}
 }
 const end=frames.at(-1), wet=frames.filter(f=>f.water)
 const count=fn=>frames.filter(fn).length
 const phases=frames.filter((f,i)=>!i||['state','mode','water','grounded'].some(k=>f[k]!==frames[i-1][k]))
 const step=stats(frames.slice(1).map((f,i)=>Math.hypot(f.x-frames[i].x,f.y-frames[i].y,f.z-frames[i].z)))
 const raf=stats(frames.map(f=>f.rafMS))
 const result={seconds:end.seconds,distM:Math.hypot(end.x-initial.x,end.z-initial.z),stepM:step,
   wetSeconds:wet.length/hz,wetSpanM:wet.length?wet[0].x-wet.at(-1).x:0,
   waterEntries:count((f,i)=>i&&f.water&&!frames[i-1].water),
   stateChanges:count((f,i)=>i&&f.state!==frames[i-1].state),
   glideSeconds:count(f=>f.mode==='glide')/hz,groundedInWater:count(f=>f.grounded&&f.water),
   renderHz:1000/raf.mean,rafMS:raf,submitMS:stats(frames.map(f=>f.submitMS)),
   over33ms:count(f=>f.rafMS>33.5),over50ms:count(f=>f.rafMS>50.5),over100ms:count(f=>f.rafMS>100.5),
   warnings:end.warnings,missingDetail:count(f=>!f.detail),missing180mAhead:count(f=>!f.ahead),
   outside:count(f=>f.state==='outside'),maxPending:Math.max(...frames.map(f=>f.pending)),
   simHz:hz,controls,initial,end,phases,worst:[...frames].sort((a,b)=>b.rafMS-a.rafMS).slice(0,8)}
 log('crossing',result)
 log('trace',frames)
 if(end.state!=='NJ'||!end.grounded||end.water||result.wetSpanM<1750||step.max>90/hz||
   result.missingDetail||result.missing180mAhead||result.outside||result.warnings||
   result.groundedInWater||result.waterEntries!==1||result.stateChanges!==1)
   throw Error('Hudson route failed. Inspect crossing.json')
}
