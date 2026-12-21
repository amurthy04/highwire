/** Convert one keyboard-only take in the interactive pilot fixture into
 * timestamped DOM input for tools/record-replay.mjs. Separate menu choices
 * (map location, etc.) from the flight before converting it. */
export function recipe(text){
  const keys=[],held=new Set()
  let tick=0
  for(const instruction of text.trim().split(/[;\n]/g)){
    if(!instruction.trim())continue
    const [op,spec='-']=instruction.trim().split(/\s+/)
    if(op==='tap'){keys.push([tick,spec,2]);tick+=2;continue}
    if(!(Number(op)>0&&Number(op)<=10))throw new Error('Not a flight input: '+instruction)
    const want=new Set(spec==='-'?[]:spec.split('+'))
    for(const key of held)if(!want.has(key)){keys.push([tick,key,0]);held.delete(key)}
    for(const key of want)if(!held.has(key)){keys.push([tick,key,1]);held.add(key)}
    tick+=Math.max(1,Math.round(Number(op)*60))
  }
  return {keys,ticks:tick}
}
if(process.argv[1]?.endsWith('quality/route.mjs'))console.log(JSON.stringify(recipe(process.argv.slice(2).join(' '))))
