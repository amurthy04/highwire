import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {gzipSync} from 'node:zlib'
const regions=JSON.parse(readFileSync('tools/irradiance/regions.json','utf8'))
const folder=process.argv[2]||'work/regional'
mkdirSync(folder,{recursive:true})
for(const id of Object.keys(regions)){
  execFileSync(process.execPath,['--import','tsx','tools/irradiance/survey.ts',folder,id],{stdio:'inherit'})
  writeFileSync(folder+'/'+id+'.bin.gz',gzipSync(readFileSync(folder+'/'+id+'.bin'),{level:4}))
}
