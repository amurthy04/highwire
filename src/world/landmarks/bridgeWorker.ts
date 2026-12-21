import type { Span } from '../../bridges'
import { detailData } from './bridgeStructure'

interface Request { id:number; span:Span; ends:[number,number] }

/** Assemble near-field trusses off the render thread. Transfer ownership of
 * the packed arrays directly to Three rather than cloning the geometry. */
self.onmessage=(event:MessageEvent<Request>)=>{
  const {id,span,ends}=event.data
  try {
    const data=detailData(span,ends)
    const transfer=Object.values(data).flatMap(g=>[g.p.buffer,g.n.buffer,g.c.buffer,g.ix.buffer])
    self.postMessage({id,data},{transfer})
  } catch(error) {
    self.postMessage({id,error:error instanceof Error?error.message:String(error)})
  }
}
