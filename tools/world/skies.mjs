// Transcode CC0 sky probes for efficient WebGL sampling. Only the upper
// hemisphere is stored. Values are encoded with a log radiance transfer curve.
import { FloatType } from 'three'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
const sources=[['kloppenheim_06',1.1,'horizon'],['sunflowers',1.6,'summer'],['table_mountain_1',3.6,'storm']]
for(const [id,gain,file] of sources){
 const path='work/sky/'+id+'-4k.hdr'
 try{readFileSync(path)}catch {
   execFileSync('curl',['-fLsS','--retry','2','https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/4k/'+id+'_puresky_4k.hdr','-o',path])
 }
 const l=new HDRLoader().setDataType(FloatType)
 const {data,width,height}=l.parse(new Uint8Array(readFileSync(path)).buffer)
 const pixels=Buffer.alloc(width*height*3/2)
 for(let i=0;i<data.length/2;i+=4){
   for(let j=0;j<3;j++){
    const value=data[i+j]*gain
    pixels[i/4*3+j]=Math.round(Math.min(1,Math.log2(1+16*value)/8)*255)
   }
 }
 execFileSync('ffmpeg',['-hide_banner','-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s',width+'x'+height/2,'-i','pipe:0','-q:v','94','-compression_level','5','public/world/'+file+'.webp'],{input:pixels})
}

// A small, filtered urban probe supplies indirect light to metals and fabric.
import { gzipSync } from 'node:zlib'
import { writeFileSync } from 'node:fs'
import { DataUtils } from 'three'
const {data,width,height}=new HDRLoader().setDataType(FloatType).parse(new Uint8Array(readFileSync('work/city/sources/canary_wharf.hdr')).buffer)
const res=512
const out=new Uint16Array(res*res*2)
const s=width/res
for(let y=0;y<res/2;y++)for(let x=0;x<res;x++){
 const p=(y*res+x)*4
 for(let j=0;j<3;j++){
   let v=0
   for(let dy=0;dy<s;dy++)for(let dx=0;dx<s;dx++)v+=Math.min(12,data[4*((y*s+dy)*width+x*s+dx) + j])
   out[p+j]=DataUtils.toHalfFloat(Math.sqrt(v/(s*s))*.85+.07)
 }
 out[p+3]=DataUtils.toHalfFloat(1)
}
writeFileSync('public/world/canary.ibl',gzipSync(out))
