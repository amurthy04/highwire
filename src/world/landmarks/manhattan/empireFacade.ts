import type { Site } from '../batch'
import { edges, pale, stone, wallVolume, type Face, type P, type Works } from './works'
import { EMPIRE, type Tier } from './profiles'

const tiers=EMPIRE.parts.slice(0,8)
const faceDepth=.06

/** Use one continuous plane for each bank of windows. Separate collision
 * boxes at each jamb would catch a lateral wall run at every bay. Mitre
 * the corners of the profile, including the returns in the recessed bays. */
export function facadeContacts(site:Site,fifth:Face){
  for(const {p,lo,hi} of tiers){
    const ring=edges(p).flatMap(({f,w,a})=>{
      const [x,,z]=f.pt(-w*.5+a*faceDepth,0,faceDepth)
      return [x,z]
    })
    site.poly(ring,lo,hi)
  }
  // The Fifth Avenue portal has a recessed door bank, a projecting
  // transom, two fluted piers and a brass-lettered stone lintel.
  const portal=(u:number,w:number,d:number,lo:number,hi:number)=>
    wallVolume(site,fifth,u,d*.5,w,d,lo,hi)
  portal(0,11.94,.607,-.17,17.76)
  portal(0,12.07,.9535,3.619,4.1875)
  for(const side of [-1,1])portal(side*6.84,1.83,.8835,.04,19.75)
  portal(0,12.63,.865,17.7535,19.341)
}

/** The relief follows the floor and bay rhythm of the mapped glass.
 * Broad chamfers and two thin flutes keep the limestone readable with
 * both the window sills and the stone inside a gloved hand's reach. */
export function limestone(g:Works,close:boolean){
  for(const tier of tiers)for(const {f,w} of edges(tier.p)){
    if(w<2.1)continue
    const {lo,hi}=tier
    const bays=Math.max(1,Math.round(w/tier.bay)),pitch=w/bays
    for(let i=0;i<=bays;i++){
      const end=i===0||i===bays
      const primary=end||i%2===0
      const width=pitch*(end?.125:primary?.344:.17)
      const u=(i-.5*bays)*pitch+(i===0?.55:i===bays?-.55:0)*width
      if(close){
        if(end)continue
        for(const side of [-1,1]){
          f.panel(g.metal,u+side*pitch*.185,lo,.063,hi-lo,.019,0x887c6b)
          if(primary)f.panel(g.stone,u+side*pitch*.122,lo,.097,hi-lo-.12,faceDepth,pale)
        }
      }else pier(g,tier,f,u,width,primary)
    }
    if(!close)continue
    const count=Math.max(1,Math.round((hi-lo)/tier.floor)),step=(hi-lo)/count
    for(let j=0;j<count;j++){
      const y=lo+step*(j+.031)
      g.stone.face(f.pt(-w*.5,y,.036),f.pt(w*.5,y,.036),
        f.pt(w*.5,y+.032,-.005),pale,f.pt(-w*.5,y+.032,-.005))
      f.panel(g.stone,0,y-.066,w,.066,.036,0xa69e92)
    }
  }
}

function pier(g:Works,tier:Tier,f:Face,u:number,width:number,primary:boolean){
  const depth=primary?faceDepth-.006:.032
  const half=width*.5,bevel=primary?.045:.026
  const upper=tier.hi-.09
  const high=([x,,z]:P):P=>[x,upper,z]
  f.panel(g.stone,u,tier.lo,width-2*bevel,upper-tier.lo,depth,stone)
  for(const side of [-1,1]){
    const x=u+side*half,inner=x-side*bevel
    const a=f.pt(x,tier.lo,-.01),b=f.pt(x,tier.lo,depth*.43),c=f.pt(inner,tier.lo,depth)
    if(side<0){
      g.stone.face(a,high(a),high(b),0x9f968a,b)
      g.stone.face(b,high(b),high(c),pale,c)
    }else{
      g.stone.face(c,high(c),high(b),pale,b)
      g.stone.face(b,high(b),high(a),0x9f968a,a)
    }
  }
}
