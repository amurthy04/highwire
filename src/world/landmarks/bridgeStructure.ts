import { Color } from 'three'
import { BRIDGES, spanGrade, anchorStation, promenadeLift, lowerDeckDepth, approachBents, suspensionAnchorage, type Span } from '../../bridges'
import { Details, Site } from './batch'

type Pt=readonly [number,number,number]
const SIDES=[-1,1] as const
const ashlar=0x958879,cream=0xc2b8a3,graphite=0x414952, concrete=0xaaa393
const stoneDark=0x837364, plated=0xb6bec1, tarmac=0x545760
const white=0xffe2a4,red=0xff2718,green=0x48ffb0
const tint=new Color()
const shade=(color:number,factor:number)=>tint.setHex(color).multiplyScalar(factor).getHex()

/** A sloped slab. The top and both faces share endpoints with neighbouring
 * segments, leaving the traffic lanes and the spaces under the deck open. */
function slab(g:Details,a:number,b:number,h:number,k:number,z:number,width:number,depth:number,color:number){
  const l=z-width*.5,r=z+width*.5
  const A:Pt=[a,h,l],B:Pt=[b,k,l],C:Pt=[b,k,r],D:Pt=[a,h,r]
  const E:Pt=[a,h-depth,l],F:Pt=[b,k-depth,l],G:Pt=[b,k-depth,r],H:Pt=[a,h-depth,r]
  g.face(A,D,C,color,B)
  g.face(E,F,G,shade(color,.52),H)
  g.face(A,B,F,color,E);g.face(D,H,G,color,C)
  g.face(A,E,H,color,D);g.face(B,C,G,color,F)
}

/** Fine suspenders are intersecting steel ribbons. Their profile survives
 * a lengthwise view without four sealed cylinder meshes at each station. */
function line(g:Details,a:Pt,b:Pt,d:number,color:number){
  const h=d*.5,dx=b[0]-a[0],dy=b[1]-a[1]
  const len=Math.hypot(dx,dy)
  if(len<1e-5)return
  const u=h*dy/len,v=-h*dx/len
  g.face([a[0]-u,a[1]-v,a[2]],[a[0]+u,a[1]+v,a[2]],
    [b[0]+u,b[1]+v,b[2]],color,[b[0]-u,b[1]-v,b[2]])
  g.face([a[0],a[1],a[2]-h],[a[0],a[1],a[2]+h],
    [b[0],b[1],b[2]+h],color,[b[0],b[1],b[2]-h])
}

/** Local X is the surveyed longitudinal axis, Z is the transverse axis.
 * All lengths in metres. No draw calls or scene nodes per truss member. */
class Empty extends Details {
  override box() {}
  override beam() {}
  override face() {}
  override cylinder() {}
}

/** Distant silhouette shares the full structure's section definitions.
 * Sub-pixel railings, flanges and studs never enter the coarse buffer. */
class Skyline extends Details {
  override box(x:number,y:number,z:number,w:number,h:number,d:number,c:number,turn=0){
    if(Math.max(w,h,d)<2.08 || Math.min(w,h,d)<.48)return
    super.box(x,y,z,w,h,d,c,turn)
  }
  override beam(a:Pt,b:Pt,w:number,c:number){
    if(w<.39)return
    if(w>=1.25)super.beam(a,b,w,c)
    else line(this,a,b,Math.max(.94,w),c)
  }
}

/** The view-facing width is applied in the cable shader. Store the tangent
 * and a signed diameter on each side of a segment, keeping its end points
 * exactly in the same local coordinates as the steel attachment hardware. */
class Wire extends Details {
  add(a:Pt,b:Pt,d:number,color:number){
    const x=b[0]-a[0],y=b[1]-a[1],z=b[2]-a[2]
    const len=Math.hypot(x,y,z)
    if(len<.002)return
    tint.setHex(color)
    const start=this.size
    for(const p of [a,b])for(const side of SIDES){
      this.p.push(p[0],p[1],p[2])
      this.n.push(x/len,y/len,z/len,side*d/.4)
      this.c.push(tint.r,tint.g,tint.b)
    }
    this.ix.push(start,start+1,start+2,start+1,start+3,start+2)
  }
}

class Crossing {
  readonly wire=new Wire()
  readonly site:Site
  readonly steel:Details
  readonly stone:Details
  readonly fine:Details
  readonly road:Details
  readonly signals:Details
  readonly amber:Details
  readonly flags:Details
  readonly span:number
  readonly end:number
  readonly width:number
  readonly color:number
  readonly dark:number
  readonly edge:number
  readonly brooklyn:boolean
  readonly washington:boolean
  readonly narrows:boolean
  readonly manhattan:boolean
  readonly williamsburg:boolean
  readonly bear:boolean
  readonly twin:boolean
  readonly bottom:number
  readonly anchor:number
  constructor(readonly b:Span,readonly coarse:boolean,readonly ends?:[number,number]){
    const empty=new Empty()
    this.steel=coarse?new Skyline():new Details()
    this.stone=coarse?this.steel:new Details()
    this.road=coarse?this.steel:new Details()
    this.fine=coarse?empty:new Details()
    this.signals=coarse?empty:new Details()
    this.amber=coarse?empty:new Details()
    this.flags=coarse?empty:new Details()
    const id=BRIDGES.findIndex(s=>s.name===b.name)
    this.site=new Site(b.x,0,b.z,Math.atan2(b.uz,b.ux),-3200000-Math.max(0,id)*10000)
    this.site.root.name=b.name
    this.span=b.main/2;this.end=b.length/2;this.width=b.width/2
    this.brooklyn=b.kind==='stone'
    this.washington=b.name.startsWith('George')
    this.narrows=b.name.startsWith('Verrazzano')
    this.manhattan=b.name.startsWith('Manhattan')
    this.williamsburg=b.name.startsWith('Williamsburg')
    this.bear=b.name.startsWith('Bear')
    const lower=lowerDeckDepth(b)
    this.twin=lower>0
    this.bottom=lower||(this.bear?2.25:3.1)
    this.color=this.brooklyn?0x73594c:b.color
    this.dark=shade(this.color,.47)
    this.edge=shade(this.color,1.44)
    this.anchor=anchorStation(b)
  }
  grade(u:number){return spanGrade(this.b,u,this.ends)}

  /** Each sloping collision patch uses the same four rim samples as its
   * visible surface. A high base preserves clearance for swings underneath. */
  rim(x0:number,x1:number,y0:number,y1:number,z:number,width:number,thickness:number){
    if(x0>x1){const x=x0,y=y0;x0=x1;x1=x;y0=y1;y1=y}
    const a=z-width*.5,b=z+width*.5
    this.site.poly([x0,a,x1,a,x1,b,x0,b],
      Math.min(y0,y1)-thickness,Math.max(y0,y1),[y0,y1,y1,y0])
  }

  pier(u:number,v:number,w:number,d:number,low:number,top:number,color:number,stone=true){
    if(top-low<=.01)return
    const g=stone?this.stone:this.steel
    g.box(u,(low+top)/2,v,d,top-low,w,color)
    this.site.prism(u-d/2,u+d/2,v-w/2,v+w/2,low,top)
  }

  deck(){
    const {span,end,width,road,steel,fine,b}=this
    const bottom=this.bottom
    const trussHeight=this.williamsburg?6.2:this.brooklyn?2.14:0
    const xs=[-end,-this.anchor,-span,0,span,this.anchor,end]
    if(this.brooklyn)xs.splice(2,0,41-this.anchor)
    if(this.brooklyn)xs.splice(xs.length-2,0,this.anchor-41)
    const posts:number[]=[]
    for(let q=1;q<xs.length;q++){
      const low=xs[q-1],high=xs[q]
      const step=this.brooklyn?11.6:this.bear?10.8:14.6
      const count=Math.ceil((high-low)/step)
      for(let j=0;j<count;j++)posts.push(low+(high-low)*j/count)
    }
    posts.push(end)
    for(let i=1;i<posts.length;i++){
      const x=posts[i-1],u=posts[i],h=this.grade(x),k=this.grade(u)
      const approach=Math.abs((u+x)*.5)>this.anchor
      const lower=this.twin&&!approach
      const depth=lower?bottom:approach?1.78:Math.min(bottom,3.17)
      slab(road,x,u,h-.081,k-.081,0,b.width,this.coarse?depth:1.16,this.coarse?this.color:tarmac)
      // Divide steep approaches at ~1 m of rise so the horizontal
      // underside approximation is conservative by at most one metre.
      const n=Math.max(1,Math.ceil(Math.abs(h-k)))
      for(let j=0;j<n;j++) {
        const x0=x+(u-x)*j/n,x1=x+(u-x)*(j+1)/n
        this.rim(x0,x1,this.grade(x0),this.grade(x1),0,b.width,lower?1.35:depth)
      }
      if(lower){
        if(!this.coarse)slab(road,x,u,h-depth+1.1,k-depth+1.1,0,b.width-1.3,1.1,0x434853)
        this.rim(x,u,h-depth+1.1,k-depth+1.1,0,b.width-1.3,1.15)
      }
      if(this.brooklyn&&!approach){
        const a=h+promenadeLift(b,x),c=k+promenadeLift(b,u)
        const depth=Math.max(a-h,c-k)+.088
        this.rim(x,u,a,c,0,3.78,depth)
        if(!this.coarse){
          slab(road,x,u,a,c,0,3.78,depth,0x927150)
          for(const s of SIDES){
            steel.beam([x,a+1.16,s*1.84],[u,c+1.16,s*1.84],.097,this.edge)
            fine.beam([x,a+.59,s*1.84],[u,c+.59,s*1.84],.069,this.color)
            for(let m=0;m<6;m++){
              const t=m/6
              fine.box(x+(u-x)*t,a+.557+(c-a)*t,s*1.84,.061,1.16,.061,this.color)
            }
          }
        }
      }
      if(this.coarse)continue
      for(const s of SIDES){
        const edge=width*s,side=(width-.36)*s
        const truss=approach?0:trussHeight
        const trussZ=this.williamsburg&&!approach?7.36*s:edge
        const low=lower?depth-.52:depth-.20
        const high=truss||-.54
        // Steel fascia, bottom chord and Warren diagonals.
        slab(steel,x,u,h+.19,k+.19,edge,.44,1.37,this.color)
        steel.beam([x,h-low,side],[u,k-low,side],lower?.82:.47,this.dark)
        steel.beam([x,h+high,trussZ],[u,k+high,trussZ],truss?.41:.35,this.edge)
        const h0=h-low,k0=k-low,h1=h+high,k1=k+high
        const sx=(x+u)*.5,sy=(h1+k1)*.5
        steel.beam([x,h0,trussZ],[sx,sy,trussZ],lower?.39:.24,this.color)
        steel.beam([sx,sy,trussZ],[u,k0,trussZ],lower?.39:.24,this.color)
        steel.beam([x,h0,trussZ],[x,h1,trussZ],lower?.48:.31,this.edge)
        if(lower||truss){
          fine.beam([x,h1,trussZ],[sx,(h0+k0)*.5,trussZ],.146,this.dark)
          fine.beam([sx,(h0+k0)*.5,trussZ],[u,k1,trussZ],.146,this.dark)
        }
        if(this.williamsburg&&!approach) {
          steel.beam([x,h+1.48,8.05*s],[u,k+1.48,8.05*s],.18,0xc54749)
        }
        // Parapets, galvanized rails and maintenance catwalk hardware.
        const guard=side+.17*s
        steel.beam([x,h+1.23,guard],[u,k+1.23,guard],.15,plated)
        fine.beam([x,h+.69,guard],[u,k+.69,guard],.103,this.color)
        for(let j=0;j<6;j++){
          const t=j/6
          const px=x+(u-x)*t,py=h+(k-h)*t
          line(fine,[px,py,guard],[px,py+1.25,guard],.109,this.dark)
        }
        fine.beam([x,h-depth+.22,side],[u,k-depth+.22,-side],.214,this.dark)
        fine.beam([x,h-1.71,side*.5],[u,k-1.71,side*.5],.72,this.color)
      }
      steel.box(x,h-depth+.27,0,.64,.68,b.width-.21,this.color)
      if(i%3===1)this.lamp(x,h,i%6===1?-1:1)
    }
    // Portal bents on viaducts carry the anchor spans onto land. Keep the
    // middle clear above streets and riverbanks below the grade line.
    for(const bent of approachBents(b,this.ends)){
      const {u,h}=bent
      this.stone.box(u,h-.53,0,5.1,1.92,b.width-1.05,concrete)
      this.site.prism(u-2.55,u+2.55,-width+.52,width-.52,h-1.49,h+.43)
      for(const side of SIDES){
        const v=side*bent.offset
        this.pier(u,v,bent.width,bent.depth,-2,bent.top,0x988f82)
        this.stone.box(u,h-1.97,v,5,1.28,5.52,concrete)
        this.stone.box(u,.22,v,6.9,3.62,6.82,ashlar)
        if(h>6){
          this.stone.beam([u,h-5.49,v],[u,h-1.18,v*.51],1.49,concrete)
          this.stone.beam([u,h-5.49,v],[u,h-1.18,v*1.33],1.49,concrete)
        }
      }
    }
  }

  lamp(x:number,h:number,s:number) {
    const v=(this.width-.48)*s
    const top=h+(this.brooklyn?6.35:9.32)
    this.fine.beam([x,h,v],[x,top-.51,v],.165,graphite,5)
    this.fine.beam([x,top-.59,v],[x,top,v-s*1.6],.129,plated)
    this.fine.box(x,top,v-s*2.12,.59,.21,1.26,graphite)
    this.amber.box(x,top-.126,v-s*2.12,.55,.076,1.11,white)
    this.fine.box(x,h+.5,v,.38,1,.38,graphite)
  }

  /** Central parabolic suspension and side spans that descend to the two
   * land anchorages. Divide the cable at the actual hanger stations so a
   * clamp, its rod and its supporting cable intersect without visible gaps. */
  suspension(){
    const {span,anchor,width,b,steel,fine}=this
    const main=this.washington||this.narrows
    const cable=this.brooklyn?0x846652:this.williamsburg?0x535e68:this.edge
    const gauge=main?.938:this.bear?.425:this.brooklyn?.493:.684
    const pitch=main?16.4:this.brooklyn?6.95:this.bear?8.25:11.7
    const saddle=b.peak-(this.brooklyn?1.74:this.williamsburg?3.28:1.48)
    const floor=b.deck+(this.brooklyn?3.69:this.williamsburg?7.52:main?6.77:5.7)
    const outer=this.brooklyn?width+.29:this.williamsburg?width-.74:width+.47
    const cables=this.brooklyn?[outer,2.05]:main?[outer,outer+2.18]:
      this.manhattan?[outer,outer+1.58]:[outer]
    for(const side of SIDES)for(const sign of SIDES){
      const outerV=outer*side
      const at=sign*span
      const pier=suspensionAnchorage(b,sign,this.ends)
      const {u:land,end,h:endY}=pier
      this.pier(land,side*pier.offset,pier.width,pier.depth,-2,pier.top,this.brooklyn?ashlar:concrete)
      this.stone.box(land,endY+1.11,side*pier.offset,main?21.1:14.1,1.37,
        main?8.37:5.88,this.brooklyn?cream:0xaea99f)
      const spanRows:[number,number,(t:number)=>number][]=[
        [0,span,t=>floor+(saddle-floor)*t*t],
        [span,anchor,t=>saddle+(endY-saddle)*(t+.61*t*(1-t))]
      ]
      for(const [start,finish,getHeight] of spanRows){
        const n=Math.ceil((finish-start)/pitch)
        for(let i=0;i<n;i++){
          const x=sign*(start+(finish-start)*i/n)
          const u=sign*(start+(finish-start)*(i+1)/n)
          const high=getHeight(i/n),next=getHeight((i+1)/n)
          const low=this.grade(x)+(this.williamsburg?1.08:this.brooklyn?2.07:.40)
          for(const [j,offset] of cables.entries()){
            const v=side*offset
            steel.beam([x,high,v],[u,next,v],gauge,cable,6)
            const inner=this.brooklyn&&j===1
            if(!this.coarse&&(i>0||(start===0&&sign>0))&&high>low){
              this.wire.add([x,high,v],[x,low,v],main?.146:.094,cable)
              fine.box(x,high,v,gauge*.84,gauge*1.16,gauge*1.24,this.dark)
              if(!inner&&(main||this.williamsburg)){
                this.wire.add([x+.33,high,v],[x+.33,low,v],.104,cable)
                fine.box(x,low-.1,v,.93,1.4,.82,this.color)
              }
              if(!j&&i%3===0)this.amber.box(x,high+gauge*.51,v,.39,.38,.39,white)
            }
            if(!j||inner){
              // Narrow stepped undersides approximate the inclined strand
              // without putting an invisible wall under the cable.
              const count=Math.max(1,Math.ceil(Math.abs(high-next)/1.65))
              for(let k=0;k<count;k++){
                const x0=x+(u-x)*k/count,x1=x+(u-x)*(k+1)/count
                const h0=high+(next-high)*k/count+gauge*.46
                const h1=high+(next-high)*(k+1)/count+gauge*.46
                this.rim(x0,x1,h0,h1,v,gauge*.97,gauge*.96)
              }
            }
          }
        }
      }
      if(!this.coarse&&this.brooklyn){
        // Distinctive radiating wire stays in both directions on each tower.
        for(const v of [outerV,side*2.05]){
          for(const dir of SIDES)for(let i=1;i<=18;i++){
            const x=at+dir*(25+i*8.33)
            const y=this.grade(x)+2.22
            const top=saddle-1.45-(18-i)*.184
            this.wire.add([at+dir*5.88,top,v],[x,y,v],.136,0x9b795e)
          }
        }
      }
      if(this.brooklyn){
        this.pier(land,side*2.26,.88,9.33,end-.46,endY+.58,ashlar)
        this.stone.box(land,endY+.74,side*2.26,10.37,.61,1.05,cream)
      }
    }
  }

  /** Two ogival openings cut through each Brooklyn tower. The soffit,
   * stepped archivolt and jambs are geometric surfaces, not painted arches. */
  pointed(x:number,opening:number,half:number,spring:number,tip:number,ceiling:number,depth:number){
    const {stone,fine,site}=this
    for(const s of SIDES) {
      const n=13
      const at=(t:number)=>{
        const along=t*t
        return {z:opening+s*half*(1-along),y:spring+(tip-spring)*Math.sqrt(along*(1.12-.12*along))}
      }
      for(let i=0;i<n;i++){
        const a=at(i/n),b=at((i+1)/n)
        const c=i%2?0xb09b82:0xbaa58c
        stone.face([x-depth,a.y,a.z],[x+depth,a.y,a.z],[x+depth,b.y,b.z],stoneDark,[x-depth,b.y,b.z])
        for(const d of SIDES){
          const u=x+depth*d
          stone.face([u,a.y,a.z],[u,b.y,b.z],[u,ceiling,b.z],0xb39d82,[u,ceiling,a.z])
          // A dressed course of voussoirs projects proud of the arch.
          stone.beam([u,a.y+.27,a.z+s*.33],[u,b.y+.27,b.z+s*.33],.79,c)
          fine.beam([u+.22*d,a.y+.72,a.z+s*.7],[u+.22*d,b.y+.72,b.z+s*.7],.18,cream)
          fine.beam([u+.19*d,a.y+.13,a.z+s*.13],[u+.19*d,b.y+.13,b.z+s*.13],.17,stoneDark)
        }
        site.prism(x-depth,x+depth,Math.min(a.z,b.z),Math.max(a.z,b.z),Math.min(a.y,b.y),ceiling)
      }
    }
  }

  brooklynTower(x:number){
    const {stone,steel,fine,site,b,signals}=this
    const h=this.grade(x),peak=b.peak
    const upper=peak-6.2
    const col=0xb0997f
    this.pier(x,0,35.82,17.08,-3,h-.63,col)
    stone.box(x,2.02,0,19.22,5.94,39.37,stoneDark)
    stone.box(x,5.89,0,18.52,1.91,37.21,ashlar)
    stone.box(x,h-1.37,0,18.15,1.72,36.93,cream)
    stone.box(x,h-4.14,0,17.45,.78,36.21,ashlar)
    // Rough faces and the dressed corner stones sit in different planes.
    for(const dir of SIDES){
      for(const s of SIDES){
        stone.box(x+8.41*dir,h*.5,16.08*s,1.34,h-3.03,3.97,0xb9a48a)
        stone.box(x+6.08*dir,h*.5,18.03*s,3.96,h-3.06,.99,0xb29b80)
      }
      for(let j=-1;j<=1;j++)stone.box(x+dir*8.53,h*.5,j*9.4,.87,h-5.7,2.41,0xb59d7d)
    }
    const spring=h+17.8
    for(const s of SIDES) {
      this.pier(x,s*15.08,4.16,13.92,h-.76,upper,col)
      // Centre promenade continues beneath the raised centre lintel.
      this.pier(x,s*2.27,1.66,13.92,h-.76,h+6.5,col)
      this.pointed(x,s*8.05,4.95,spring,peak-9.28,upper,6.96)
      for(const d of SIDES){
        const f=x+6.96*d
        for(const v of [3.04,13.09]) {
          stone.box(f,h+8.58,s*v,.73,18.52,.81,0xc0ae96)
          fine.box(f+.31*d,h+8.58,s*v,.26,18.54,.29,0x8b755f)
          stone.box(f,spring,s*v,1.04,.69,1.54,cream)
          stone.box(f,h+1.44,s*v,1.26,2.9,1.32,0xa89378)
        }
        stone.box(f,h+(upper-h)*.5,s*16.41,1.47,upper-h,1.68,0xbba68d)
        stone.box(f,h+6.23,s*1.52,.91,1.09,.48,stoneDark)
      }
    }
    this.pier(x,0,6.2,13.92,h+6.5,upper,col)
    this.pier(x,0,34.44,14.14,upper,peak-.63,col)
    this.pier(x,0,35.04,14.92,peak-.63,peak,cream)
    for(const d of SIDES){
      const f=x+d*7.07
      stone.box(f,upper+.73,0,.97,1.73,34.96,cream)
      stone.box(f,upper+1.68,0,1.09,.31,35.9,stoneDark)
      stone.box(f,peak-1.22,0,.84,1.08,35.41,0xbda88e)
      stone.box(f,peak-.61,0,1.56,.57,35.63,cream)
      for(let j=-15;j<=15;j++){
        fine.box(f+.42*d,peak-1.26,j*1.07,.41,.78,.63,0xac947a)
      }
      // Recessed rectangular commemorative tablet above the two arches.
      fine.box(f+d*.07,upper+3.13,0,.25,1.62,6.57,stoneDark)
      fine.box(f+d*.24,upper+3.13,0,.17,1.27,6.12,0x9b886e)
      for(let j=-3;j<=3;j++)fine.box(f+d*.36,upper+3.13,j*.70,.084,.57,.38,0x6a5946)
    }
    for(const v of [-14.76,-2.22,2.22,14.76]){
      stone.box(x,peak+.61,v,10.81,1.22,3.44,0xb8a489)
      stone.box(x,peak+1.26,v,11.45,.31,3.94,cream)
      site.prism(x-5.72,x+5.72,v-1.97,v+1.97,peak,peak+1.42)
    }
    for(const s of SIDES){
      for(let j=-4;j<=4;j++)fine.box(x+j*1.54,peak+.49,s*16.69,.09,1,.09,graphite)
      fine.box(x,peak+.97,s*16.69,13.34,.071,.071,graphite)
      signals.box(x,peak+1.85,14.48*s,.63,.56,.63,red)
      steel.box(x,peak+1.58,14.48*s,.75,.36,.75,graphite)
    }
    this.flag(x,peak+1.34,0)
  }

  /** An articulated strip mesh lets the wind move the flag while its
   * hoist stays fixed to the mast. The canton and stripes share the warp. */
  flag(x:number,h:number,v:number){
    const f=this.flags
    this.steel.cylinder(x,h+4.7,v,.099,10.8,plated,8)
    this.signals.box(x,h+10.12,v,.32,.34,.32,red)
    const n=16
    const point=(i:number,j:number):Pt=>[x+i*.338,h+9.72-j*.224,v]
    for(let j=0;j<13;j++)for(let i=0;i<n;i++){
      const c=i<7&&j<7?0x253958:j%2===0?0xbc3444:0xf0ede2
      f.face(point(i,j),point(i+1,j),point(i+1,j+1),c,point(i,j+1))
    }
    for(let j=0;j<9;j++){
      const count=j%2?5:6
      for(let i=0;i<count;i++){
        const px=x+.21+i*.39+(j%2)*.18
        const py=h+9.58-j*.158
        f.face([px-.039,py,v+.005],[px,py+.046,v+.005],[px+.038,py,v+.005],
          0xf7f8f2,[px,py-.041,v+.005])
      }
    }
  }

  /** Open-web steel portal. Only the lateral ribs and horizontal transoms
   * are solid for collision, leaving room to thread the tower openings. */
  steelTower(x:number){
    const {b,width,washington,narrows,bear,williamsburg,manhattan}=this
    const {steel,fine,stone,dark,edge,color,site,signals}=this
    const y=this.grade(x),top=b.peak,huge=washington||narrows
    const lattice=washington||williamsburg
    const depth=washington?6.24:narrows?5.16:bear?2.24:4.02
    const ring=washington?7.41:narrows?5.84:bear?3.13:manhattan?4.28:5.22
    const center=width+ring*.47
    const base=huge?7.41:4.86
    const levels=huge?13:bear?7:9
    const web=huge?1.34:bear?.67:.92
    const floor=y-this.bottom
    const towerHeight=top-y
    const foot=huge?21.5:14.38
    for(const s of SIDES){
      const v=center*s
      this.pier(x,v,ring+5.94,foot,-3,base,ashlar)
      stone.box(x,base-.37,v,foot+1.08,1.03,ring+6.92,concrete)
      stone.box(x,base+.62,v,foot-2.7,1.32,ring+2.64,0x807a73)
      site.prism(x-depth-.29,x+depth+.29,v-ring*.5,v+ring*.5,base,top)
      if(!lattice){
        steel.box(x,(base+top)*.5,v,depth*2-.48,top-base,ring-.34,color)
        for(const d of SIDES){
          const f=x+depth*d
          // Flange returns and narrow recessed vertical plates.
          for(const k of SIDES){
            steel.box(f,(base+top)*.5,v+k*(ring*.5-.34),.84,top-base,.81,edge)
            fine.box(f+.42*d,(base+top)*.5,v+k*ring*.284,.19,top-base,.22,dark)
          }
          for(let j=-2;j<=2;j++){
            fine.box(x+j*.34*depth,(base+top)*.5,v+s*ring*.5,.22,top-base,.25,edge)
          }
          if(manhattan||bear){
            for(let j=0;j<levels;j++){
              const low=base+j*(top-base)/levels
              const high=base+(j+1)*(top-base)/levels
              steel.beam([f,low,v-ring*.42],[f,high,v+ring*.42],.29,dark)
              steel.beam([f,low,v+ring*.42],[f,high,v-ring*.42],.29,dark)
            }
          }
        }
      }else{
        // Four corner columns, laced with bracing on every face. In
        // particular the GWB towers retain their exposed steel skeleton.
        const q=ring*.44
        for(const d of SIDES)for(const r of SIDES){
          const f=x+depth*d,z=v+q*r
          steel.box(f,(base+top)*.5,z,web,top-base,web,edge)
          fine.box(f+d*web*.52,(base+top)*.5,z,.18,top-base,web*1.19,color)
          fine.box(f,(base+top)*.5,z+r*web*.54,web*1.18,top-base,.16,dark)
        }
        for(let j=0;j<levels;j++){
          const low=base+j*(top-base)/levels
          const high=base+(j+1)*(top-base)/levels
          steel.box(x,low,v,depth*2+web,.72,ring+web*.42,color)
          for(const d of SIDES){
            const f=x+depth*d,z=v+q*d
            steel.beam([f,low,v-q],[f,high,v+q],web*.59,color)
            steel.beam([f,low,v+q],[f,high,v-q],web*.59,edge)
            steel.beam([x-depth,low,z],[x+depth,high,z],web*.58,edge)
            steel.beam([x-depth,high,z],[x+depth,low,z],web*.58,color)
            fine.box(f,(low+high)*.5,v,web*.81,1.46,1.72,dark)
            fine.box(x,(low+high)*.5,z,1.47,1.4,web*.82,dark)
          }
        }
      }
      // Saddle, equipment housings and aircraft warning lights.
      steel.box(x,top-.63,v,2*depth+1.39,1.29,ring+1.19,edge)
      steel.box(x,top+.32,v,2*depth+.59,.79,ring+.68,dark)
      steel.box(x,top+1.09,v,2*depth-.32,1.18,ring-.11,color)
      site.prism(x-depth,x+depth,v-ring*.5,v+ring*.5,top,top+1.68)
      for(const d of SIDES){
        fine.cylinder(x+d*(depth-.36),top+2.16,v,.111,1.23,dark,6)
        signals.box(x+d*(depth-.36),top+2.86,v,.63,.56,.63,red)
      }
      if(manhattan||williamsburg) {
        const u=top+1.73
        steel.box(x,u+.83,v,depth*1.62,1.87,ring-.43,edge)
        steel.box(x,u+1.66,v,depth*1.83,.42,ring+.35,dark)
        steel.box(x,u+2.21,v,depth*1.37,1.07,ring*.78,color)
        for(const d of SIDES)for(const j of SIDES){
          const f=x+depth*.82*d,z=v+ring*.43*j
          fine.cylinder(f,u+1.74,z,.16,3.53,edge,6)
          fine.cylinder(f,u+3.54,z,.29,.42,0xafa286,7)
        }
      }
      const low=y-(this.twin?this.bottom:2.52)
      if(low>8) {
        steel.box(x,low-1.44,v,depth*2+1.25,3.02,ring+1.21,color)
        fine.box(x,low-1.44,v,depth*2+1.51,.43,ring+1.48,edge)
      }
    }
    const portal=(h:number,t:number)=>{
      steel.box(x,h-t*.5,0,2*depth-.57,t,center*2,shade(color,.83))
      for(const s of SIDES){
        const f=x+depth*s
        steel.box(f,h,0,.92,.61,center*2,edge)
        steel.box(f,h-t,0,.92,.61,center*2,dark)
        const count=huge?17:13
        for(let j=0;j<count;j++){
          const v=center*(2*j/count-1)
          const z=center*(2*(j+1)/count-1)
          fine.beam([f,h-t,v],[f,h,z],.27,edge)
          fine.beam([f,h-t,z],[f,h,v],.23,color)
          fine.box(f,h-t*.5,z,.59,t,.24,edge)
        }
      }
      site.prism(x-depth,x+depth,-center,center,h-t-.27,h+.32)
    }
    if(floor>8)portal(floor,huge?4.25:2.76)
    const bridgehead=y+towerHeight*(huge?.463:.537)
    if(narrows){
      // Verrazzano's two clear rectangular portals and streamlined piers.
      portal(bridgehead,5.6)
      portal(top-.65,6.34)
    }else if(washington){
      portal(bridgehead,4.71)
      portal(top-2.43,4.7)
      this.archRib(x,depth,center,bridgehead-16.4,bridgehead-5.22,1.66)
      this.archRib(x,depth,center,top-24.71,top-7.12,1.62)
      this.archRib(x,depth,center,floor-19.25,floor-4.76,1.72)
      for(const s of SIDES){
        const f=x+depth*s
        for(let j=0;j<7;j++){
          const v=center*(2*j/7-1),z=center*(2*(j+1)/7-1)
          steel.beam([f,bridgehead,v],[f,bridgehead+6.63,z],1.07,color)
          steel.beam([f,bridgehead,z],[f,bridgehead+6.63,v],1.07,color)
        }
        steel.box(f,bridgehead+6.5,0,.77,1,2*center,edge)
      }
    }else if(manhattan||williamsburg){
      portal(bridgehead,2.85)
      portal(top-.7,2.34)
      this.archRib(x,depth,center,bridgehead-12.28,bridgehead-3.24,1.44)
      this.archRib(x,depth,center,top-14.37,top-3.41,1.05)
      for(const d of SIDES){
        const f=x+d*depth
        const centerY=bridgehead+(top-bridgehead)*.34
        steel.beam([f,bridgehead,-center],[f,centerY,0],.82,edge)
        steel.beam([f,bridgehead,center],[f,centerY,0],.82,edge)
        steel.box(f,centerY,0,.67,.76,2*center,color)
        steel.box(f,top-2.07,0,1.12,3.14,5.38,edge)
        fine.box(f+d*.59,top-2.1,0,.25,2.46,4.77,dark)
        for(let i=-2;i<=2;i++)fine.box(f+d*.82,top-2.1,i*.8,.19,1.42,.31,plated)
      }
    }else{
      portal(top-.66,2.47)
      // Early suspension bridges used X bracing above a clear portal.
      const layers=bear?3:4
      const start=y+9.1
      for(let j=0;j<layers;j++){
        const a=start+(top-start-3)*j/layers
        const c=start+(top-start-3)*(j+1)/layers
        for(const d of SIDES){
          const f=x+d*depth
          steel.beam([f,a,-center],[f,c,center],.66,color)
          steel.beam([f,a,center],[f,c,-center],.66,color)
          steel.box(f,a,0,.75,.57,center*2,edge)
          fine.box(f,(a+c)/2,0,.69,1.14,1.68,dark)
        }
      }
      portal(start,.91)
    }
  }

  archRib(x:number,d:number,w:number,low:number,high:number,r:number){
    const {steel,fine,site,edge,color}=this
    for(const s of SIDES){
      for(let i=0;i<14;i++){
        const a=i*Math.PI/14,b=(i+1)*Math.PI/14
        const z=w*Math.cos(a),v=w*Math.cos(b)
        const y=low+(high-low)*Math.sin(a),h=low+(high-low)*Math.sin(b)
        steel.beam([x+d*s,y,z],[x+d*s,h,v],r,color)
        fine.beam([x+d*s,y+r*.74,z],[x+d*s,h+r*.74,v],r*.14,edge)
        if(i%2===1)steel.beam([x+d*s,y,z],[x+d*s,high,z],r*.55,color)
        if(s>0){
          steel.box(x,y,z,2*d,.38,.48,color)
          site.prism(x-d,x+d,v,z,Math.min(y,h)-.5*r,high+.47*r)
        }
      }
    }
  }

  bowstring(){
    // Bayonne's high, open steel arch. The deck passes between the arch
    // ribs, then rises clear of their springings above the Kill Van Kull.
    const {steel,fine,signals,site,width,span,color,dark,edge,b}=this
    const panels=44
    const foot=5.1
    const height=(t:number)=>b.peak-(b.peak-foot-10.31)*t*t
    const lower=(t:number)=>height(t)-8.2-2.11*Math.abs(t)
    const v=width+.89
    for(const s of SIDES){
      this.pier(s*span,0,b.width+9.7,14.9,-3.6,foot,concrete)
      this.stone.box(s*span,foot+.29,0,16.72,1.41,b.width+10.8,ashlar)
    }
    for(let j=0;j<panels;j++){
      const a=2*j/panels-1,c=2*(j+1)/panels-1
      const x=a*span,u=c*span
      const ha=height(a),hb=height(c),la=lower(a),lb=lower(c)
      const min=Math.min(la,lb),y=this.grade(x)
      for(const s of SIDES){
        const z=v*s
        steel.beam([x,ha,z],[u,hb,z],1.16,edge)
        steel.beam([x,la,z],[u,lb,z],1.43,color)
        steel.beam([x,la,z],[x,ha,z],.66,color)
        steel.beam([x,j%2?ha:la,z],[u,j%2?lb:hb,z],1.04,color)
        fine.beam([x,j%2?la:ha,z],[u,j%2?hb:lb,z],.31,dark)
        fine.box(x,ha,z,1.69,1.43,1.48,dark)
        fine.box(x,la,z,1.8,1.66,1.64,dark)
        this.rim(x,u,ha+.58,hb+.58,z,1.16,ha-la)
        if(y<la-1) {
          steel.beam([x,la,z],[x,y,width*s],.29,color)
          fine.beam([x+.49,la,z],[x+.49,y,width*s],.17,edge)
        }else if(y>ha+1){
          this.pier(x,z,1.11,1.31,ha,y,edge,false)
        }
      }
      if(min>y+6.3||Math.max(ha,hb)<y-3.3){
        steel.box(x,ha,0,1.3,1.26,v*2,color)
        fine.beam([x,ha,-v],[u,hb,v],.47,dark)
        fine.beam([x,ha,v],[u,hb,-v],.47,dark)
        site.prism(x-.65,x+.65,-v,v,ha-.63,ha+.63)
      }
      if(j%4===0)for(const s of SIDES)this.amber.box(x,ha+.91,s*v,.54,.49,.54,white)
    }
    for(const s of SIDES)signals.box(0,b.peak+1.24,s*v,.76,.74,.76,red)
  }

  queensboro(){
    const {b,width,steel,fine,stone,site,color,edge,dark,signals}=this
    // The two navigation spans straddle Roosevelt Island. Their west and
    // east centres were selected from water polygons in the detail tiles.
    const towers=[-466.1,-105.3,85.95,386.55]
    const crown=[b.peak-7.44,b.peak-3.11,b.peak-3.11,b.peak-7.93]
    const zs=width-.23
    const profile=[
      [-698,this.grade(-698)+2.89],[towers[0],crown[0]],[-285.7,this.grade(-285.7)+8.05],
      [towers[1],crown[1]],[0,b.deck+18.45],[towers[2],crown[2]],
      [236.25,this.grade(236.25)+7.25],[towers[3],crown[3]],[653,this.grade(653)+2.34]
    ]
    for(let i=0;i<towers.length;i++){
      const x=towers[i],h=this.grade(x),top=crown[i]
      this.pier(x,0,b.width+4.2,12.2,-2,h-6.78,ashlar)
      stone.box(x,h-7.21,0,13.79,1.76,b.width+5.14,cream)
      for(const side of SIDES){
        const v=side*zs
        this.pier(x,v,3.06,6.4,h-6.96,top+2,color,false)
        for(const s of SIDES){
          const f=x+s*3.27
          steel.box(f,(top+h)*.5,v,1.19,top-h+4.41,3.76,edge)
          steel.box(f,top+2.48,v,2.62,1.07,4.24,dark)
          for(const t of SIDES){
            fine.cylinder(f,top+4.13,v+t*1.66,.23,3.51,0x734a35,6)
            fine.cylinder(f,top+5.94,v+t*1.66,.37,.54,0xb18752,6)
          }
        }
        signals.box(x,top+4.93,v,.58,.63,.58,red)
      }
      for(const d of SIDES){
        const f=x+3.48*d
        for(const s of SIDES)steel.beam([f,h+7.5,s*zs],[f,top-5,-s*zs],1.16,edge)
        steel.box(f,top-3.46,0,.89,1.42,2*zs,edge)
      }
      steel.box(x,top-1.43,0,7.64,2.04,zs*2,color)
      site.prism(x-3.82,x+3.82,-zs,zs,top-2.45,top-.41)
      this.archRib(x,3.51,zs,h+6.64,h+16.56,1.04)
    }
    for(let i=1;i<profile.length;i++){
      const [start,y0]=profile[i-1],[end,y1]=profile[i]
      const n=Math.ceil((end-start)/14.71)
      for(let j=0;j<n;j++){
        const x=start+(end-start)*j/n,u=start+(end-start)*(j+1)/n
        const h=this.grade(x),k=this.grade(u)
        const ht=y0+(y1-y0)*j/n,kt=y0+(y1-y0)*(j+1)/n
        for(const side of SIDES){
          const v=zs*side
          steel.beam([x,ht,v],[u,kt,v],1.28,edge)
          steel.beam([x,h-5.73,v],[x,ht,v],.89,color)
          const a=j%2?h-4.78:ht,c=j%2?kt:k-4.78
          steel.beam([x,a,v],[u,c,v],1.06,color)
          fine.beam([x,j%2?ht:h-4.78,v],[u,j%2?k-4.78:kt,v],.54,dark)
          fine.box(x,ht,v,1.66,1.52,1.67,dark)
          fine.box(x,h,v,1.37,1.62,1.84,edge)
          const lift=.47*(ht-h)
          steel.beam([x,h+lift,v],[u,k+.47*(kt-k),v],.53,color)
          this.rim(x,u,ht+.64,kt+.64,v,1.18,1.26)
          site.prism(x-.5,x+.5,v-.49,v+.49,h-5.78,ht)
        }
        if(Math.min(ht,kt)>Math.max(h,k)+6.52){
          steel.box(x,ht,0,1.21,1.21,zs*2,color)
          fine.beam([x,ht,-zs],[u,kt,zs],.48,color)
          fine.beam([x,ht,zs],[u,kt,-zs],.48,edge)
          site.prism(x-.58,x+.58,-zs,zs,ht-.62,ht+.62)
        }
      }
    }
  }

  build(){
    this.deck()
    if(this.b.kind==='arch')this.bowstring()
    else if(this.b.kind==='cantilever')this.queensboro()
    else{
      this.suspension()
      for(const s of SIDES){
        if(this.brooklyn)this.brooklynTower(this.span*s)
        else this.steelTower(this.span*s)
      }
    }
    // Navigation lights indicate the clear river channel below the deck.
    for(const s of SIDES){
      const z=s*(this.width+.22),h=this.grade(0)-this.bottom
      this.steel.box(0,h+.49,z,2.91,1.36,.44,graphite)
      this.signals.box(0,h+.57,z+s*.26,1.2,.64,.33,green)
      for(const d of SIDES){
        const u=d*(this.span-14.51)
        this.signals.box(u,this.grade(u)-this.bottom+.61,z,.82,.68,.57,red)
      }
    }
    return this
  }
}

export interface PackedBridgeMesh {
  p:Float32Array
  n:Int8Array
  c:Uint8Array
  ix:Uint16Array|Uint32Array
}

function pack(batch:Details):PackedBridgeMesh {
  const p=new Float32Array(batch.p)
  const n=new Int8Array(batch.n.length)
  const c=new Uint8Array(batch.c.length)
  for(let i=0;i<n.length;i++) {
    n[i]=Math.round(batch.n[i]*127)
  }
  for(let i=0;i<c.length;i++)c[i]=Math.round(Math.min(1,batch.c[i])*255)
  const ix=batch.size>=65535?new Uint32Array(batch.ix):new Uint16Array(batch.ix)
  return {p,n,c,ix}
}

export function skyline(b:Span) {
  const m=new Crossing(b,true).build()
  return {site:m.site,surface:pack(m.steel)}
}

export function detailData(b:Span,ends?:[number,number]){
  const m=new Crossing(b,false,ends).build()
  return {
    road:pack(m.road),steel:pack(m.steel),stone:pack(m.stone),
    wire:pack(m.wire),fine:pack(m.fine),amber:pack(m.amber),signals:pack(m.signals),flags:pack(m.flags)
  }
}

export type BridgeAssembly=ReturnType<typeof detailData>
