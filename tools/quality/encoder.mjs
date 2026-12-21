import {spawn} from 'node:child_process'
import {Readable} from 'node:stream'
import {pipeline} from 'node:stream/promises'
import {once} from 'node:events'

/** Feed each original browser frame to an encoder in order. The renderer
 * is allowed to run slower than playback, using an exact simulation clock.
 * Only occasional review images remain beside the temporary video track. */
export function encoder(dir,fps,jpeg,buffered=false) {
 // fMP4 carries presentation timestamps through a nonseekable pipe. On
 // small workspaces keep the temporary track in RAM until audio is ready.
 const fragments=[]
 let total=0
 const output=buffered?['-movflags','+empty_moov+frag_keyframe+default_base_moof+negative_cts_offsets','-f','mp4','pipe:1']:[dir+'/video.mp4']
 const child=spawn('ffmpeg',['-v','error','-y','-f','image2pipe','-framerate',String(fps),
   '-vcodec',jpeg?'mjpeg':'png','-i','pipe:0','-an','-filter:v',
   'scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p',
   '-c:v','libx264','-preset','medium','-threads','2','-crf','16',
   '-colorspace','bt709','-color_trc','bt709','-color_primaries','bt709',...output],
   {stdio:['pipe',buffered?'pipe':'ignore','inherit']})
 let error,finished=false
 const failure=reason=>{error??=reason}
 if(buffered)child.stdout.on('data',chunk=>{
   if(error)return
   total+=chunk.length
   if(total>384*1024**2){
     failure(new Error('In-memory recording exceeded 384 MiB'))
     child.kill()
   }else fragments.push(chunk)
 })
 child.once('error',failure)
 child.stdin.on('error',failure)
 const done=new Promise(resolve=>child.once('close',(code,signal)=>{
   if(code!==0)failure(new Error('Capture encoder exited '+(signal||code)))
   finished=true
   resolve()
 }))
 return {
   async write(bytes){
     if(error)throw error
     if(finished)throw Error('Encoder closed early')
     await new Promise((resolve,reject)=>child.stdin.write(bytes,e=>e?reject(e):resolve()))
   },
   async finish(){
     child.stdin.end()
     await done
     if(error)throw error
   },
   async mux(pcm,path){
     if(!buffered||!finished||error||!total)throw error||Error('Buffered capture is not ready')
     const mux=spawn('ffmpeg',['-loglevel','error','-n','-i','pipe:0','-f','s16le','-ar','44100','-ac','2','-i','pipe:3',
       '-map','0:v:0','-map','1:a:0','-c:v','copy','-c:a','aac','-b:a','224k','-movflags','+faststart',path],
       {stdio:['pipe','ignore','inherit','pipe']})
     try{
       const [[code,signal]]=await Promise.all([
         once(mux,'close'),
         pipeline(Readable.from(fragments),mux.stdin),
         pipeline(Readable.from([pcm]),mux.stdio[3]),
       ])
       if(code!==0)throw Error('Capture mux exited '+(signal||code))
     }catch(e){mux.kill();throw e}
   },
   abort(){
     if(!finished){child.stdin.destroy();child.kill()}
   },
 }
}
