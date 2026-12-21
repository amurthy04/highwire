import assert from 'node:assert/strict'

// node tools/play.mjs tools/check-silk-light.mjs
// A taut strand crosses a cloud and a dark facade in the same exposure.
// Change its subpixel phase along the length, as in an actual chase view.
export default async function checkSilkLight(page){
 const rows=await page.evaluate(async()=>{
   const T=await import('/@id/three')
   const {Strands}=await import('/src/engine/strands.ts')
   const {Cinema}=await import('/src/engine/cinema.ts')
   const game=window.highwire,sky=game.sky,before=sky.weather
   const w=320,h=768,scene=new T.Scene(),camera=new T.PerspectiveCamera(60,w/h,.112,6500)
   // Stay outside the streamed city light field so the fixture is repeatable.
   camera.position.set(0,450,4)
   const start=new T.Vector3(.2,447,0),point=new T.Vector3(-.2,453,0)
   const line={side:1,point,age:1,flight:.1,tension:1,length:point.distanceTo(start)}
   const web=new Strands(scene)
   web.update(1/60,{mode:'swing',pos:start,vel:new T.Vector3(),anchors:[line]},
     {wrist:(_,out)=>out.copy(start)},h)
   const key=sky.key.clone(),hemi=sky.hemi.clone()
   key.castShadow=true
   key.shadow.mapSize.set(256,256)
   Object.assign(key.shadow.camera,{left:-5,right:5,top:5,bottom:-5})
   key.shadow.camera.updateProjectionMatrix()
   key.target.position.set(0,450,0)
   key.position.set(0,450,400)
   // This blocker sits behind the lens and casts a real shadow on the silk.
   const blocker=new T.Mesh(new T.BoxGeometry(4,10,1),new T.MeshBasicMaterial())
   blocker.position.set(0,450,7)
   blocker.castShadow=true
   scene.add(key,key.target,hemi,blocker)
   const back=new T.Mesh(new T.PlaneGeometry(80,80),new T.MeshBasicMaterial({color:0x383838}))
   const cloud=new T.Mesh(back.geometry,new T.MeshBasicMaterial({color:0xd2deee}))
   back.position.set(0,450,-20)
   cloud.position.set(0,490,-19)
   scene.add(back,cloud)
   const film=new Cinema(document.createElement('canvas'),'high',false,scene)
   film.resize(w,h)
   const gl=film.renderer.getContext(),pixels=new Uint8Array(w*h*4)
   const luminance=i=>.2126*pixels[i]+.7152*pixels[i+1]+.0722*pixels[i+2]
   const median=a=>a.sort((a,b)=>a-b)[a.length>>1]
   function measure(){
     film.reset()
     film.draw(scene,camera,1/60)
     gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
     const upper=[],lower=[],width=[]
     for(let y=48;y<h-48;y++){
       if(Math.abs(y-h/2)<24)continue
       const row=(w*y+w/2)*4,bg=(luminance(row-88*4)+luminance(row+88*4))*.5
       let contrast=0,count=0
       for(let x=-64;x<=64;x++){
         const d=Math.abs(luminance(row+x*4)-bg)
         contrast=Math.max(contrast,d)
         if(d>20)count++
       }
       width.push(count)
       const samples=y>h/2?upper:lower
       samples.push(contrast)
     }
     return {sky:median(upper),wall:median(lower),width:median(width),error:gl.getError()}
   }
   const reports=[]
   for(const weather of ['sunset','afternoon','night']){
     sky.set(weather,true)
     hemi.copy(sky.hemi)
     key.color.copy(sky.key.color)
     key.intensity=sky.key.intensity
     blocker.visible=true
     cloud.material.color.setHex(weather==='night'?0x253757:0xd2deee)
     back.material.color.setHex(weather==='night'?0x111620:0x383838)
     const shade=measure()
     blocker.visible=false
     reports.push({weather,...shade,litWall:measure().wall})
   }
   sky.set(before,true)
   web.dispose()
   key.shadow.dispose()
   blocker.geometry.dispose()
   blocker.material.dispose()
   cloud.geometry.dispose()
   cloud.material.dispose()
   back.material.dispose()
   film.dispose()
   return reports
 })
 console.table(rows)
 for(const r of rows){
   assert.equal(r.error,0)
   assert.ok(r.sky>36&&r.wall>50,'Silk must be legible in shadow against both backdrops')
   assert.ok(r.width>=1&&r.width<=4,'The load-bearing strand should stay thin')
   assert.ok(r.litWall>r.wall+12,'Sunlight should increase reflected light')
 }
}
