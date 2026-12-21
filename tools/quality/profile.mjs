export default async function({p,log,N,shot}){
 const results=await p.evaluate(async n=>{
  const g=window.highwire,gl=g.film.renderer.getContext()
  const ext=gl.getExtension('EXT_disjoint_timer_query_webgl2')
  const times=[],cpu=[],gpu=[],mem=[],draws=[],pending=[],steps=[],work=[],queue=[]
  const measure=()=>{if(!ext)return
    const bad=gl.getParameter(ext.GPU_DISJOINT_EXT)
    while(queue.length&&(bad||gl.getQueryParameter(queue[0],gl.QUERY_RESULT_AVAILABLE))){
      const q=queue.shift()
      if(!bad)gpu.push(gl.getQueryParameter(q,gl.QUERY_RESULT)/1e6)
      gl.deleteQuery(q)
    }}
  let prev=await window.benchFrame()
  for(let i=0;i<n;i++){
    const now=await window.benchFrame()
    times.push(now-prev);prev=now
    measure()
    const q=ext&&gl.createQuery()
    if(q)gl.beginQuery(ext.TIME_ELAPSED_EXT,q)
    if(i===0||i===140)g.input.k.add('ShiftLeft')
    if(i===0)g.input.k.add('KeyW')
    if(i===112)g.input.k.delete('ShiftLeft')
    const start=performance.now()
    g.tick(1/60,false)
    work.push(performance.now()-start)
    g.draw(1/60)
    cpu.push(performance.now()-start)
    if(q){gl.endQuery(ext.TIME_ELAPSED_EXT);queue.push(q)}
    if(i%5===0){
     const r=g.film.renderer.info
     draws.push([r.render.calls,r.render.triangles]);pending.push(g.world.pending)
     mem.push(performance.memory?.usedJSHeapSize);steps.push([i,g.motion.mode,...g.motion.pos.toArray()])
    }
   }
   for(let i=0;i<12&&queue.length;i++){await window.benchFrame();measure()}
   const stats=a=>{if(!a.length)return null;let b=[...a].sort((x,y)=>x-y);const q=p=>b[Math.min(b.length-1,Math.ceil(b.length*p)-1)];return {count:a.length,mean:a.reduce((s,t)=>s+t,0)/a.length,p50:q(.5),p95:q(.95),p99:q(.99),max:b.at(-1)}}
   const raf=stats(times)
   return {fps:1000/raf.mean,raf,cpu:stats(cpu),simulation:stats(work),gpu:stats(gpu),peakJSBytes:Math.max(...mem),over33ms:times.filter(v=>v>33.5).length,draws,pending,steps,times,work,submit:cpu,gpuSamples:gpu}
 },N)
 log('timings',results)
 await shot('swing')
}
