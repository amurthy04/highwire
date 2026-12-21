/**
 * Rebuild with: npx tsx tools/street/arborMaps.ts
 * Needs curl and ImageMagick's convert with WebP. Output is self-contained.
 *
 * Poly Haven CC0 inputs (https://polyhaven.com/license):
 *   https://polyhaven.com/a/bark_brown_02   Rob Tuytel
 *   https://polyhaven.com/a/bark_platanus   Dimitrios Savva
 *   https://polyhaven.com/a/tree_bark_03    Rob Tuytel
 *   https://polyhaven.com/a/pine_bark       Dimitrios Savva
 *   https://polyhaven.com/a/tree_small_02   Rico Cilliers
 *   https://polyhaven.com/a/fir_tree_01     Rob Tuytel, Rico Cilliers
 * Only material channels are used. The tree skeletons, geometry, shoot
 * branching and projected impostors are generated locally. Habits are
 * representative. There is no per-stem survey of species or maturity.
 */
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {existsSync,mkdirSync,readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {arborGeometry,ARBOR_COUNT} from '../../src/street/arbor'
import {clamp,mix,rng} from '../../src/street/math'

const root=fileURLToPath(new URL('../../',import.meta.url))
const cache=root+'work/arboreal/'
const output=root+'public/street/'
mkdirSync(cache,{recursive:true})
const byte=(x:number)=>Math.round(clamp(x,0,255))
type RGB=[number,number,number]

function channel(category:string,name:string,key:string,md5:string,side=1024){
  const file=name+'_'+key+'_1k.jpg'
  const source='https://dl.polyhaven.org/file/ph-assets/'+category+'/jpg/1k/'+name+'/'+file
  const path=cache+file
  if(!existsSync(path))execFileSync('curl',['-fsSL','--retry','3',source,'-o',path])
  // Upstream publishes per-file MD5 values for reproducibility.
  if(createHash('md5').update(readFileSync(path)).digest('hex')!==md5)throw Error('Unexpected file: '+source)
  return execFileSync('convert',[path,'-resize',side+'x'+side+'!','-depth','8','RGB:-'],{maxBuffer:4*1024*1024})
}

function write(name:string,rgba:Buffer,width:number,height:number,quality=84){
  execFileSync('convert',['-size',width+'x'+height,'-depth','8','RGBA:-','-quality',String(quality),
    '-define','webp:method=5',output+name+'.webp'],{input:rgba})
}

function barkMaps(){
  const sources:[string,string,string,number][]=[
    ['bark_brown_02','6669cca520594bdca19f94084984ab72','1cad3fe0349a44df2d4d1c2859c79920',1.03],
    ['bark_platanus','2824272c2b693b7784bc2515d0728a8a','850c131308d165e0ed3daa617a9a057f',1.07],
    ['tree_bark_03','7f09750a7529c52977f79dae90f1d713','1cd06150599a6202807f71f34ce8fe41',.68],
    ['pine_bark','7bb38cccfc647aeaf2f5b6488c815e75','7b971070fc986e517b5d2795cec0f4e0',.96],
  ]
  const result=Buffer.alloc(1024*2048*4)
  for(const [i,[name,d,n,exposure]] of sources.entries())for(const normal of [false,true]) {
    // Wrapped gutters survive minification across the seam in a trunk ring.
    const tex=channel('Textures',name,normal?'nor_gl':'diff',normal?n:d,496)
    for(let j=0;j<512;j++)for(let k=0;k<512;k++){
      const dst=4*((j+512*(i>>1)+(normal?1024:0))*1024+k+i%2*512)
      const src=3*((j+488)%496*496+(k+488)%496)
      for(let c=0;c<3;c++)result[dst+c]=byte(tex[src+c]*(normal?1:exposure))
      result[dst+3]=255
    }
  }
  write('cambium',result,1024,2048,82)
}

const tile=512, atlas=tile*2
const sprigs=Buffer.alloc(atlas*atlas*4)
// Each sample is [petiole x/y, tip x/y, width], in 600ths of the source.
type Crop=[number,number,number,number,number]
const broad:Crop[]=[
  [407,134,333,97,46],[418,172,495,103,56],[414,212,340,180,50],
  [424,249,508,216,48],[418,281,336,281,49],[421,323,496,306,46],
  [415,348,344,338,42],[242,278,145,261,60],[249,341,156,350,64],
]
const needles:Crop[]=[[184,187,174,27,156],[482,221,505,25,175],[469,496,499,274,198]]

function growSprigs(fir:boolean){
  const asset=fir?'fir_tree_01':'tree_small_02'
  const diffuse=channel('Models',asset,fir?'twig_diff':'leaves_diff',
    fir?'d267b1117a5d6dbbbd620bd997fb498e':'315cbc2cebfb399e649ccd39112c109a')
  const alpha=channel('Models',asset,fir?'twig_alpha':'leaves_alpha',
    fir?'9a681881886a9889f662bcfc2db42a97':'d36f9fbfa91af8dc1bca0cbafee70070')
  const samples=fir?needles:broad
  for(const style of fir?[3]:[0,1,2]){
    const rand=rng(143237+style*171)
    const canvas=Buffer.alloc(atlas*atlas*4)
    const background:RGB=fir?[91,112,68]:[117,144,77]
    // A near-transparent green margin prevents black fringes after WebP
    // compression and mip generation on devices without alpha-to-coverage.
    for(let i=0;i<canvas.length;i+=4){
      canvas[i]=background[0];canvas[i+1]=background[1];canvas[i+2]=background[2];canvas[i+3]=1
    }
    function line(ax:number,ay:number,bx:number,by:number,radius:number){
      const dx=bx-ax,dy=by-ay
      const n=Math.ceil(Math.hypot(dx,dy))
      for(let q=0;q<=n;q++){
        const x=Math.round(ax+dx*q/n),y=Math.round(ay+dy*q/n)
        const r=Math.round(radius*(1-.36*q/n))
        for(let j=-r;j<=r;j++)for(let i=-r;i<=r;i++) {
          if(x+i<4||x+i>=atlas-4||y+j<4||y+j>=atlas-4)continue
          const p=4*((y+j)*atlas+x+i)
          canvas[p]=93;canvas[p+1]=80;canvas[p+2]=51;canvas[p+3]=255
        }
      }
    }
    function leaf(x:number,y:number,angle:number,length:number,brightness:number){
      const [u,v,m,n,span]=samples[Math.floor(rand()*samples.length)]
      const dx=m-u,dy=n-v
      const width=length*span/Math.hypot(dx,dy)*(fir?.88+rand()*.28:.42+rand()*.76)
      const co=Math.cos(angle),si=Math.sin(angle),skew=rand()<.5?1:-1
      const cx=x+length*co*.5,cy=y+length*si*.5
      const r=.51*Math.hypot(width,length)
      const x0=Math.max(6,Math.floor(cx-r)),x1=Math.min(atlas-6,cx+r)
      const y0=Math.max(6,Math.floor(cy-r)),y1=Math.min(atlas-6,cy+r)
      const hue=.92+.18*rand()
      for(let j=y0;j<=y1;j++)for(let i=x0;i<=x1;i++){
        const s=((i-x)*co+(j-y)*si)/length
        const t=(-(i-x)*si+(j-y)*co)/width*skew
        if(s<0||s>=1||Math.abs(t)>.5)continue
        const ox=Math.floor((u+s*dx-t*dy*span/Math.hypot(dx,dy))*1024/600)
        const oy=Math.floor((v+s*dy+t*dx*span/Math.hypot(dx,dy))*1024/600)
        if(ox<0||oy<0||ox>=1024||oy>=1024)continue
        const src=(oy*1024+ox)*3
        if(alpha[src]<108)continue
        const shade=brightness*(.86+.20*s+.12*t)
        const dst=4*(j*atlas+i)
        canvas[dst]=byte((diffuse[src]*.98+33)*shade*hue)
        canvas[dst+1]=byte((diffuse[src+1]+34)*shade)
        canvas[dst+2]=byte((diffuse[src+2]*.87+22)*shade)
        canvas[dst+3]=255
      }
    }

    const tips:number[][]=[]
    const knot=(h:number)=>512+25*Math.sin(5*h+style)*h
    for(let j=0;j<16;j++){
      const t=j/16,e=t+.0625
      line(knot(t),997-838*t,knot(e),997-838*e,6.8-5.6*t)
    }
    for(let j=0;j<(fir?21:13);j++){
      const level=j/(fir?21:13)
      const ox=knot(level*.86),oy=961-level*704
      const side=j%2?1:-1
      const reach=(305+70*Math.sin(level*4.2))*(.80+rand()*.27)
      const tx=ox+side*reach*(1-level*level*.54)
      const ty=oy-(fir?98:145)-rand()*101
      const mx=mix(ox,tx,.46)+side*(rand()-.5)*53,my=mix(oy,ty,.43)+40
      line(ox,oy,mx,my,3.7-level*1.32)
      line(mx,my,tx,ty,2.1)
      for(let k=0;k<(fir?4:5);k++){
        const f=(k+rand()*.7)/5
        const ax=f<.5?mix(ox,mx,f*2):mix(mx,tx,(f-.5)*2)
        const ay=f<.5?mix(oy,my,f*2):mix(my,ty,(f-.5)*2)
        const angle=Math.atan2(ty-oy,tx-ox)+(k%2?1:-1)*(.36+rand()*.69)
        const len=85+rand()*97
        const bx=ax+len*Math.cos(angle),by=ay+len*Math.sin(angle)
        if(bx<78||bx>946||by<74||by>913)continue
        line(ax,ay,bx,by,1.41)
        tips.push([ax,ay,bx,by,.75+.29*rand()+.14*level])
      }
    }
    for(const [ax,ay,bx,by,gain] of tips){
      const angle=Math.atan2(by-ay,bx-ax)
      const count=fir?3:10
      for(let i=0;i<count;i++){
        const t=(i+.94)/count
        const x=mix(ax,bx,t),y=mix(ay,by,t)
        const theta=angle+(i===count-1?0:(i%2?1:-1)*(.54+.83*rand()))
        const size=(fir?125:style===0?62:style===1?54:68)*(.71+.51*rand())
        const cx=x+Math.cos(theta)*size,cy=y+Math.sin(theta)*size
        if(cx<32||cx>992||cy<22||cy>974)continue
        leaf(x,y,theta,size,(gain+.17*t)*(.85+.42*rand()))
      }
    }
    // The apical shoot and its partners follow the leader up to its tip.
    for(let j=0;j<19;j++){
      const h=(j+1)/19
      const theta=-Math.PI*.5+(j===18?0:(j%2?1:-1)*(.22+rand()*1.05))
      leaf(knot(h),997-838*h,theta,(fir?169:89)*(.80+.24*rand()),.92+.33*rand())
    }
    for(let v=0;v<tile;v++)for(let u=0;u<tile;u++){
      const p=((v+(style>>1)*tile)*atlas+u+style%2*tile)*4
      const q=(2*v*atlas+2*u)*4
      for(let k=0;k<4;k++){
        const i=q+k
        sprigs[p+k]=byte((canvas[i]+canvas[i+4]+canvas[i+atlas*4]+canvas[i+atlas*4+4])*.25)
      }
    }
  }
}

// Bake the actual near geometry into distant albedo, retaining the same
// trunk, boughs, canopy gaps and silhouette in every elevation sample.
// No light direction is baked in. The runtime uses the active sun and sky.
function distant(){
  const cell=128, supersample=4, size=cell*supersample
  const width=cell*16
  const views=Buffer.alloc(width*cell*ARBOR_COUNT*4)
  for(let style=0;style<ARBOR_COUNT;style++){
    const g=arborGeometry(style,false),idx=g.index!.array
    const {position,normal,uv,sprout,color}=g.attributes
    for(let n=0;n<16;n++){
      const frame=n%4
      const yaw=Math.floor(n/4)*Math.PI*.5,s=Math.sin(yaw),c=Math.cos(yaw)
      const angle=frame*Math.PI/6,co=Math.cos(angle),si=Math.sin(angle)
      const depth=new Float32Array(size*size).fill(-Infinity)
      const pixels=Buffer.alloc(size*size*4)
      const pts=[]
      for(let i=0;i<position.count;i++){
        const x=position.getX(i),y=position.getY(i)-5,z=position.getZ(i)
        const a=x*c-z*s,b=x*s+z*c
        pts.push([(a/12+.5)*size,(.5-(y*co-b*si)/12)*size,y*si+b*co])
      }
      for(let t=0;t<idx.length;t+=3){
        const ia=idx[t],ib=idx[t+1],ic=idx[t+2]
        const [ax,ay,az]=pts[ia],[bx,by,bz]=pts[ib],[cx,cy,cz]=pts[ic]
        const x0=Math.max(0,Math.floor(Math.min(ax,bx,cx))),x1=Math.min(size-1,Math.max(ax,bx,cx))
        const y0=Math.max(0,Math.floor(Math.min(ay,by,cy))),y1=Math.min(size-1,Math.max(ay,by,cy))
        const area=(bx-ax)*(cy-ay)-(by-ay)*(cx-ax)
        const woody=sprout.getW(ia)<0
        if(Math.abs(area)<.01)continue
        for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
          const i=y*size+x
          const b=((x-ax)*(cy-ay)-(y-ay)*(cx-ax))/area
          const d=((y-ay)*(bx-ax)-(x-ax)*(by-ay))/area
          const a=1-b-d
          if(a<0||b<0||d<0)continue
          const z=a*az+b*bz+d*cz
          if(z<depth[i]||style===4&&y>.9167*size)continue
          const u=Math.floor(atlas*(a*uv.getX(ia)+b*uv.getX(ib)+d*uv.getX(ic)))
          const v=Math.floor(atlas*(a*uv.getY(ia)+b*uv.getY(ib)+d*uv.getY(ic)))
          const k=4*(v*atlas+u)
          if(!woody&&sprigs[k+3]<82)continue
          if(woody&&a*position.getY(ia)+b*position.getY(ib)+d*position.getY(ic)<-.035)continue
          const up=a*normal.getY(ia)+b*normal.getY(ib)+d*normal.getY(ic)
          const ao=Math.sqrt(a*color.getX(ia)+b*color.getX(ib)+d*color.getX(ic))
          const gain=ao*(.97+.092*up+.021*z)
          depth[i]=z
          for(let ch=0;ch<3;ch++)pixels[i*4+ch]=byte((woody?[105,94,80][ch]:sprigs[k+ch])*gain)
          pixels[i*4+3]=255
        }
      }
      for(let j=0;j<cell;j++)for(let i=0;i<cell;i++){
        const p=4*((style*cell+j)*width+n*cell+i)
        let count=0,r=0,g=0,b=0
        for(let y=0;y<supersample;y++)for(let x=0;x<supersample;x++){
          const q=4*((j*supersample+y)*size+i*supersample+x)
          if(!pixels[q+3])continue
          r+=pixels[q];g+=pixels[q+1];b+=pixels[q+2];count++
        }
        views[p]=count?byte(r/count):105;views[p+1]=count?byte(g/count):132
        views[p+2]=count?byte(b/count):71;views[p+3]=1+byte(count*254/(supersample*supersample))
      }
    }
    g.dispose()
  }
  write('arbors',views,width,cell*ARBOR_COUNT,86)
}

if(!process.argv.includes('--leaves'))barkMaps()
growSprigs(false)
growSprigs(true)
write('sprigs',sprigs,atlas,atlas,85)
distant()
