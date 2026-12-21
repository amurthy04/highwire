import assert from 'node:assert/strict'

// Run with node tools/play.mjs tools/check-shutter.mjs. Pan across fine
// vertical bars behind a red card held at the normal and extended chase
// distances. The central grey strip isolates the silhouette from the bars.
export default async function checkShutter(page){
 const results=await page.evaluate(async()=>{
   const T=await import('/@id/three')
   const {Cinema}=await import('/src/engine/cinema.ts')
   const w=512,h=384,scene=new T.Scene(),camera=new T.PerspectiveCamera(60,w/h,.112,6500)
   const grid=new T.Mesh(new T.PlaneGeometry(320,160),new T.ShaderMaterial({
     vertexShader:'void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
     fragmentShader:`void main(){
       float gray=abs(gl_FragCoord.x-256.)<32. ? .09 : mix(.03,.29,step(3.,mod(gl_FragCoord.x,6.)));
       gl_FragColor=vec4(vec3(gray),1.);
     }`
   }))
   grid.position.z=-80
   const subject=new T.Mesh(new T.PlaneGeometry(1,4),new T.MeshBasicMaterial({color:0xcf0010}))
   scene.add(camera,grid)
   camera.add(subject)
   const reports=[]
   for(const preset of ['medium','high','cinematic']){
     const film=new Cinema(document.createElement('canvas'),preset==='medium'?'medium':'high',preset==='cinematic',scene)
     film.display.setAutomatic(false)
     film.sun=new T.DirectionalLight()
     film.resize(w,h)
     film.liveLens=false
     const gl=film.renderer.getContext()
     const read=()=>{
       const row=new Uint8Array(w*4)
       gl.readPixels(0,h/2,w,1,gl.RGBA,gl.UNSIGNED_BYTE,row)
       return row
     }
     // Repeat only the final pass so jitter, history and lighting match.
     const closedShutter=()=>{
       film.resolve.uniforms.shutter.value=0
       film.blit(film.resolve,null)
       return read()
     }
     for(const z of [4.9,13])for(const antialias of [true,false]){
       subject.position.z=-z
       // A 16-pixel silhouette at either distance.
       subject.scale.setScalar(32*z/(camera.projectionMatrix.elements[5]*h))
       film.antialias=antialias
       film.reset()
       camera.rotation.y=z>8?-.16:.16
       film.draw(scene,camera,1/60)
       camera.rotation.y=0
       film.draw(scene,camera,1/60)
       const open=read(),closed=closedShutter()
       let spill=0,loss=0,moving=0,still=0
       for(let x=64;x<w-64;x++){
         const i=x*4,d=Math.abs(x+.5-w/2)
         if(d<24){
           if(d>=8)spill=Math.max(spill,open[i]-open[i+1])
           else loss=Math.max(loss,(closed[i]-closed[i+1])-(open[i]-open[i+1]))
         }else if(d>52){
           moving+=Math.abs(open[i]-open[i-4])
           still+=Math.abs(closed[i]-closed[i-4])
         }
       }
       const red=closed[w*2]-closed[w*2+1]
       if(antialias&&z===4.9){
         // A long exposure makes even a subpixel jitter error visible.
         film.blurFactor=2
         film.draw(scene,camera,1/60)
         const fixed=read(),reference=closedShutter()
         film.blurFactor=1
         if(fixed.some((v,i)=>Math.abs(v-reference[i])>1))throw Error(preset+' blurred a static view')
       }
       reports.push({preset,z,antialias,red,spill,loss,contrast:moving/still,error:gl.getError()})
     }
     film.dispose()
   }
   return reports
 })
 console.table(results)
 for(const r of results){
   assert.equal(r.error,0)
   assert.ok(r.red>160,'The solid foreground must be visible')
   assert.ok(r.spill<8&&r.loss<8,'Reject foreground and background samples across the silhouette')
   assert.ok(r.contrast<.56,'The city should retain camera blur')
 }
}
