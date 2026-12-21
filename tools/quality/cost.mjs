// Record slow WebGL calls and first use of materials on a new view.
export default async function({p,log}){
 const data=await p.evaluate(async()=>{
  const g=window.highwire,r=g.film.renderer,gl=r.getContext()
  let frame=-1,material='',seen=new Set(),slow=[],first=[],counts=[],last
  const orig=r.renderBufferDirect
  r.renderBufferDirect=function(c,s,geo,mat,obj,...rest){
   material=mat.name||obj.name||mat.type+'-'+mat.id
   if(!seen.has(material)){first.push([frame,material]);seen.add(material)}
   return orig.call(this,c,s,geo,mat,obj,...rest)
  }
  for(const k of ['texImage2D','texSubImage2D','texSubImage3D','generateMipmap','getProgramParameter','bindVertexArray','getUniformLocation','getShaderParameter','drawBuffers','useProgram','drawElements','drawArrays','drawElementsInstanced','drawArraysInstanced','bufferData','bufferSubData','getParameter','getError','clear','bindTexture','createTexture','createBuffer','linkProgram','checkFramebufferStatus']){
   const f=gl[k].bind(gl)
   gl[k]=(...args)=>{const t=performance.now(),ret=f(...args),ms=performance.now()-t;if(ms>4)slow.push([frame,material,k,ms]);return ret}
  }
  last=await window.benchFrame()
  for(;frame<335;frame++){
   const now=await window.benchFrame()
   if(frame===0||frame===140)g.input.k.add('ShiftLeft')
   if(frame===0)g.input.k.add('KeyW')
   if(frame===112)g.input.k.delete('ShiftLeft')
   const t=performance.now();g.tick(1/60)
   if(performance.now()-t>10||now-last>27)counts.push([frame,g.motion.mode,Math.round(now-last),Math.round(performance.now()-t)])
   last=now
  }
  return {slow,counts,first:first.filter(x=>x[0]>=0)}
 })
 log('cost',data)
}
