"""Make a cartographic ground fallback from the game's actual vector surveys.

This is a procedural land-cover illustration, never labelled as photography.
Use the same venv as tools/geo/build.py. Each output is a 1024px RGB WebP.
Published NAIP always takes precedence in Ground, and is never overwritten.
"""
from __future__ import annotations
import argparse, functools, gzip, math, sys, time
from pathlib import Path
from collections import defaultdict
import numpy as np
import cv2
from imagery import ROOT, OUT, TIERS, tiles

sys.path.insert(0,str(ROOT/'tools/geo'))
from wire import region_index,read_cells

GEO=ROOT/'public/geo'
ELEVATION=ROOT/'public/elevation'
DIM=1024
SHIFT=4
AA=cv2.LINE_AA
cv2.setNumThreads(1)
PREFIX={'metro':'local','state':'cover'}


@functools.lru_cache(maxsize=4)
def height_map(x,z):
    source=ELEVATION/f'{x}_{z}.ewt'
    if not source.exists(): return np.zeros((289,289),np.float32)
    raw=source.read_bytes()
    if raw[:2]==b'\x1f\x8b': raw=gzip.decompress(raw)
    grid=np.frombuffer(raw,dtype='<i2').reshape((289,289))
    return np.cumsum(grid,axis=1,dtype=np.int16).astype(np.float32)*.125


def topography(tx,tz,mpp):
    side=DIM*mpp//64
    grid=height_map(tx*side//256,tz*side//256)
    x=16+(tx*side)%256
    z=16+(tz*side)%256
    h=grid[z-1:z+side+1,x-1:x+side+1]
    dz,dx=np.gradient(h,64)
    res=[]
    for field in [h[1:-1,1:-1],dx[1:-1,1:-1],dz[1:-1,1:-1]]:
        res.append(cv2.resize(field,(DIM,DIM),interpolation=cv2.INTER_CUBIC))
    return res


def noise(tx,tz,n,salt):
    # Lattice values are hashed by world position. Both sides of each
    # patch use the same border values, even after a partial rebuild.
    x=np.arange(tx*n-2,(tx+1)*n+2,dtype=np.int64).astype(np.uint32)
    y=np.arange(tz*n-2,(tz+1)*n+2,dtype=np.int64).astype(np.uint32)
    h=(x[None,:]*31457+y[:,None]*34211+salt)
    h=(h^(h>>16))*np.uint32(0x7feb352d)
    h=(h^(h>>15))*np.uint32(0x846ca68b)
    h=h^(h>>16)
    v=h.astype(np.float32)/np.float32(2147483648.)-1.
    pad=2*DIM//n
    result=cv2.resize(v,(DIM+pad*2,)*2,interpolation=cv2.INTER_CUBIC)
    return result[pad:pad+DIM,pad:pad+DIM]


def fill(image,points,holes,color,smooth=False):
    rings=[points] if holes is None else np.split(points,holes)
    cv2.fillPoly(image,rings,color,lineType=AA if smooth else cv2.LINE_8,shift=SHIFT)


def paint(flags,tx,tz,mpp):
    span=DIM*mpp
    x0,z0=tx*span,tz*span
    origin=np.array([x0,z0],np.float64)
    level=span//4096
    def local(a):
        return np.rint((a-origin)*((1<<SHIFT)/mpp)).astype(np.int32)

    def skip(x,z,size):
        return x+size<x0 or z+size<z0 or x>=x0+span or z>=z0+span

    classes=np.zeros((DIM,DIM),np.uint8)
    roads=defaultdict(list)
    roofs=[]
    cover=defaultdict(list)
    for gx in range(x0//4096,(x0+span-1)//4096+1):
        for gz in range(z0//4096,(z0+span-1)//4096+1):
            flag=flags.get((gx,gz),0)
            if flag&4:
                pts=local(np.array([[gx,gz],[gx+1,gz+1]])*4096)
                cv2.rectangle(classes,tuple(pts[0]),tuple(pts[1]),7,-1,shift=SHIFT)
                continue
            if not flag: continue
            # The detailed survey includes secondary roads and small footprints.
            lod='d' if flag&1 else 's'
            for tile in read_cells(GEO,gx,gz,lod,skip=skip):
                for kind,pts,holes in tile.areas:
                    cover[kind or 7].append((local(pts),holes))
                for bits,w,pts in tile.roads:
                    kind=bits&15
                    if bits&64 or kind==7 and level:continue
                    width=round(max(.80,w/mpp))
                    roads[kind,width].append(local(pts))
                for b in tile.buildings:
                    if b.base>2 or b.spec&0x4000: continue
                    roofs.append((local(b.points),b.holes,b.height,b.uid))
    for key in [3,1,2,4,5,6,7]:
        for pts,holes in cover[key]:
            fill(classes,pts,holes,key)
    # A small distance field separates the urban verge from undeveloped cover.
    paved=np.zeros_like(classes)
    for (kind,width),segments in roads.items():
        if kind in [6,7,8]:continue
        cv2.polylines(paved,segments,False,192,max(1,width),lineType=AA,shift=SHIFT)
    for pts,holes,_,_ in roofs: fill(paved,pts,holes,255)
    blur=cv2.resize(paved,(256,256),interpolation=cv2.INTER_AREA)
    near=cv2.GaussianBlur(blur,(0,0),max(1.08,28./(mpp*4)))
    density=cv2.resize(near,(DIM,DIM)).astype(np.float32)*(1./91.)
    density=np.clip(density,0,1)
    broad=noise(tx,tz,8,2071)
    mid=noise(tx,tz,32,6317)
    patch=noise(tx,tz,128,7831)
    texture=noise(tx,tz,512,5149)
    fine=noise(tx,tz,1024,913)
    h,dx,dz=topography(tx,tz,mpp)
    slope=np.hypot(dx,dz)
    brightness=np.clip((.78*dx-.45*dz)*84.,-27.,22.)
    crowns=texture*12.+fine*9.+patch*13.
    timber=np.clip(.29+slope*2.08+h*.00067+.44*broad+.40*mid+.34*patch,0,1)
    timber[classes==2]=1
    timber[classes==1]*=.31
    timber[(classes>2)]=0
    timber*=1-.79*density
    grass=broad*14+mid*9+patch*6+texture*5+fine*5+brightness
    shade=timber*(crowns-27.)
    rgb=np.empty((DIM,DIM,3),np.float32)
    rgb[:,:,0]=108+grass+shade*1.24
    rgb[:,:,1]=119+grass*.87+shade
    rgb[:,:,2]=76+grass*.74+shade*.63
    # These are site-based synthetic materials with a subdued spring palette.
    colors={3:[137,132,89],4:[184,170,135],5:[129,121,113],6:[103,103,104],7:[43,62,68]}
    for key,color in colors.items():
        keep=classes==key
        if keep.any():
            modifier=(grass[keep]*.68+fine[keep]*7.)[:,None]
            rgb[keep]=np.array(color,np.float32)+modifier
    hard=np.minimum(1,density*.99)[...,None]
    hard[classes==7]=0
    cement=np.array([131,124,113],np.float32)+(patch*9+texture*12+fine*14)[...,None]
    rgb=rgb*(1-hard)+cement*hard
    image=np.clip(rgb,22,230).astype(np.uint8)
    if mpp==2:
        # Street-side soft shade on full-detail patches, placed by building roofs.
        shadow=np.zeros((DIM,DIM),np.uint8)
        for pts,holes,height,uid in roofs:
            offset=np.array([.44,-.26])*min(height,18)*((1<<SHIFT)/mpp)
            fill(shadow,pts+np.rint(offset).astype(np.int32),holes,97,True)
        shadow=cv2.GaussianBlur(shadow,(5,5),1).astype(np.float32)/255.
        image=(image*(1-shadow[...,None])).astype(np.uint8)
    for (kind,width),segments in sorted(roads.items(),reverse=True):
        ink=(114,112,102) if kind in [7,8] else (123,122,118) if level else (101,101,100)
        if level and kind>=4:ink=(113,112,102)
        if not level and kind<=5:
            cv2.polylines(image,segments,False,(152,147,135),width+2,lineType=AA,shift=SHIFT)
        cv2.polylines(image,segments,False,ink,width,lineType=AA,shift=SHIFT)
    for pts,holes,height,uid in roofs:
        v=82+(uid*773%79)
        if height>18: v+=19
        fill(image,pts,holes,(v+5,v+1,v-4),True)
    return image


def file_name(tier,x,z):
    return OUT/PREFIX[tier]/f'{x}_{z}.webp'


def manifest():
    lines=['// Generated by tools/street/cover.py. Synthetic survey-based land cover.']
    for tier,name in PREFIX.items():
        keys=sorted(p.stem for p in (OUT/name).glob('*.webp'))
        lines.append(f"export const {name}Tiles = new Set('{' '.join(keys)}'.split(' ').filter(Boolean))")
    (ROOT/'src/street/coverTiles.ts').write_text('\n'.join(lines)+'\n')


def run(args):
    flags=region_index(GEO)
    start=time.monotonic()
    count=0
    for tier,mpp in TIERS:
        if args.tier and tier!=args.tier:continue
        work=tiles(tier,mpp) if args.sample is None else [tuple(args.sample)]
        total=0
        for i,(x,z) in enumerate(work):
            if (OUT/tier/f'{x}_{z}.webp').is_file(): continue
            dst=file_name(tier,x,z)
            if args.force or not dst.is_file():
                dst.parent.mkdir(parents=True,exist_ok=True)
                image=paint(flags,x,z,mpp)
                ok=cv2.imwrite(str(dst),cv2.cvtColor(image,cv2.COLOR_RGB2BGR),[cv2.IMWRITE_WEBP_QUALITY,68 if tier=='metro' else 53])
                if not ok: raise RuntimeError(str(dst))
                count+=1
            total+=dst.stat().st_size
            if count<4 or count%8==0 or i==len(work)-1:
                print(tier,i+1,'/',len(work),x,z,'%.1f MB'%(total/1e6),'%.0f s'%(time.monotonic()-start),flush=True)
            if args.limit and count>=args.limit:
                manifest()
                return
        manifest()


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--tier',choices=PREFIX)
    p.add_argument('--sample',type=int,nargs=2)
    p.add_argument('--limit',type=int)
    p.add_argument('--force',action='store_true')
    run(p.parse_args())
