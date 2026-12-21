import { texture, textureNames } from './textures'

const worker=self as unknown as {
  postMessage(data:unknown,transfer:Transferable[]):void
}
for(const name of textureNames) {
  const rendered=texture(name)
  worker.postMessage({name,...rendered},[rendered.data.buffer])
}
