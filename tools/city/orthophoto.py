#!/usr/bin/env python3
"""Prepare true orthophotography for streamed, dynamically lit roof surfaces.

Attribution, source and changes: public/city/orthos/CREDITS.txt.
Dependencies: Python 3.10+, Pillow and NumPy. Run from the repository root.

  python3 tools/city/orthophoto.py --plan --preset pilot
  python3 tools/city/orthophoto.py --fetch --preset pilot --catalog
  python3 tools/city/orthophoto.py --region 256 -512 768 0 --plan
  ./node_modules/.bin/tsx tools/city/roof-selection.ts
  python3 tools/city/orthophoto.py --plan --preset nyc
  python3 tools/city/orthophoto.py --fetch --catalog --preset nyc --max-mib 172 --stream-source --stage work/rooftop/stage

No requests are made without --fetch. Raw source tiles stay out of the build.
--stream-source reuses existing local imagery but saves new source JPEGs
in a bounded memory cache. Only the encoded output is added to disk.
--stage writes new pages and regenerated metadata to a separate directory.
Existing public pages are included in staging metadata without duplication.
--catalog indexes all previously finished output pages and regenerates the
facade colour lookup used in place of a texture sampler.
"""
from __future__ import annotations
import argparse
from collections import OrderedDict
import hashlib
from io import BytesIO
from pathlib import Path
import json
from math import asinh, ceil, pi, radians, tan, floor
from time import monotonic, sleep
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError
from PIL import Image, ImageFilter
from sources import ROOT, CACHE, OUT

SERVICE='https://tiles.arcgis.com/tiles/yG5s3afENB5iO9fj/arcgis/rest/services/NYC_Orthos_2024/MapServer'
ORIGIN=CACHE.parent/'survey2024'
PUBLIC=OUT/'orthos'
DEST=PUBLIC
MODULES=ROOT/'src/city/rooftops'
PAGE=256         # core width in Highwire metres
SIZE=1024        # stored pixels including both gutters
GUTTER=32        # shared border for oblique trilinear and anisotropic lookup
BLEED=72         # additional input for local colour estimation, then cropped
PIXELS=(SIZE-2*GUTTER)/PAGE
RATE=.59
NEXT=0
STREAM=False
MEMORY:OrderedDict[Path,bytes]=OrderedDict()
FETCHED=0
STAGE=ORIGIN.parent/'roof-pages'
TARGETS=Path(__file__).with_name('roof-pages.json')
class Uncovered(Exception):
    """The required source imagery does not completely cover this page."""
# Half-open ranges in projected 256 m cells. Use only within NYC OTI coverage.
PRESETS={
    'pilot': (0,-3,4,1),
    'midtown': (-4,-6,5,2),
    'fifth': (-2,-5,4,4),
    'columbia': (6,-28,10,-24),
    'village': (-6,5,-2,9),
    'financial': (-11,13,-7,17),
    'brooklyn': (-3,13,1,17),
    'harlem': (10,-36,14,-32),
}

def selection(presets=None,regions=None):
    cells=set()
    targets={}
    for preset in presets or ([] if regions else ['pilot']):
        if preset=='nyc':
            for group in json.loads(TARGETS.read_text()).values():
                for x,z,zoom in group:targets[(x,z)]=zoom
            continue
        x0,z0,x1,z1=PRESETS[preset]
        cells.update((x,z) for z in range(z0,z1) for x in range(x0,x1))
    for x0,z0,x1,z1 in regions or []:
        if not x0<x1 or not z0<z1:raise ValueError('Expected minX minZ maxX maxZ')
        cells.update((x,z) for z in range(floor(z0/PAGE),ceil(z1/PAGE))
                     for x in range(floor(x0/PAGE),ceil(x1/PAGE)))
    # Prioritise the initial perch, then the rest of the selected neighbourhood.
    for cell in sorted(cells,key=lambda p:((p[0]-1.61)**2+(p[1]+1.92)**2,p)):
        targets[cell]=19
    return [(x,z,zoom) for (x,z),zoom in targets.items()]

def xyz(x,z,zoom):
    # Invert src/geo/types.ts, then project WGS84 into the service's
    # EPSG:3857 Web Mercator pyramid. Rows increase to the south.
    lon=x/84400-73.9857
    lat=40.7484-z/111111
    return ((lon+180)/360*2**zoom,(1-asinh(tan(radians(lat)))/pi)*.5*2**zoom)

def bounds(tx,tz,zoom):
    pad=(GUTTER+BLEED)/PIXELS
    a=xyz(tx*PAGE-pad,tz*PAGE-pad,zoom)
    b=xyz((tx+1)*PAGE+pad,(tz+1)*PAGE+pad,zoom)
    return (*a,*b)

def request(x,y,zoom):
    global NEXT,FETCHED
    path=ORIGIN/f'{zoom}_{x}_{y}.jpg'
    if path in MEMORY:
        MEMORY.move_to_end(path)
        with Image.open(BytesIO(MEMORY[path])) as image:
            return image.convert('RGB')
    if path.exists():
        with Image.open(path) as image:
            if image.size!=(256,256):raise ValueError('Bad local tile '+str(path))
            return image.convert('RGB')
    url=f'{SERVICE}/tile/{zoom}/{y}/{x}'
    req=Request(url,headers={'User-Agent':'Highwire-Game/1.0'})
    for step in range(3):
        sleep(max(0,NEXT-monotonic()))
        NEXT=monotonic()+RATE
        try:
            with urlopen(req,timeout=45) as r:data=r.read()
            im=Image.open(BytesIO(data))
            if im.size!=(256,256) or im.format!='JPEG':
                raise Uncovered('Unexpected or uncovered aerial imagery '+url)
            im.load()
            FETCHED+=1
            if STREAM:
                MEMORY[path]=data
                if len(MEMORY)>1024:MEMORY.popitem(last=False)
            else:
                tmp=path.with_suffix('.part')
                tmp.write_bytes(data)
                tmp.replace(path)
            return im
        except HTTPError as e:
            if e.code==429:NEXT=monotonic()+max(30,int(e.headers.get('Retry-After','60')))
            elif e.code in (500,502,503,504):NEXT=monotonic()+5*(step+1)
            elif e.code==404:
                if zoom<=16:raise Uncovered(url) from e
                parent=request(x//2,y//2,zoom-1)
                u=(x%2)*128;v=(y%2)*128
                return parent.crop((u,v,u+128,v+128)).resize((256,256),Image.Resampling.BICUBIC)
            else:raise
        except (TimeoutError,URLError):NEXT=monotonic()+4*(step+1)
    raise RuntimeError('Service temporarily unavailable: '+url)

def reflectance(image):
    """Reduce baked cast shadows and blue skylight, retaining vents, seams
    and membrane colours. This is a colour estimate, not measured albedo."""
    import numpy as np
    rgb=np.asarray(image,dtype='f')*(1/255)
    luma=rgb@np.array([.262,.652,.086],dtype='f')
    y=Image.fromarray(np.clip(luma*255+.5,0,255).astype(np.uint8))
    near=np.asarray(y.filter(ImageFilter.GaussianBlur(PIXELS*1.2)),dtype='f')/255
    far=np.asarray(y.filter(ImageFilter.GaussianBlur(PIXELS*5.5)),dtype='f')/255
    shadow=np.clip((.47-far)*3.46,0,1)
    warm=np.clip((.46-luma)*4,0,1)
    intensity=.31+.38*far+(.59+shadow*.06)*(near-far)+(.83+shadow*.19)*(luma-near)
    chroma=(rgb-luma[...,None])*(.56-.19*warm[...,None])
    albedo=intensity[...,None]+chroma+warm[...,None]*np.array([.014,.003,-.014])
    return Image.fromarray((np.clip(albedo,.106,.813)*255+.5).astype(np.uint8))

def bake(tx,tz,zoom,fetch,rebuild=False,remaining=None):
    u,v,a,b=bounds(tx,tz,zoom)
    x0,y0,x1,y1=map(floor,(u,v,a,b))
    needed={(x,y,zoom) for y in range(y0,y1+1) for x in range(x0,x1+1)}
    dst=DEST/f'{tx}_{tz}.webp'
    if not fetch or (dst.exists() and not rebuild):return needed
    mosaic=Image.new('RGB',((x1-x0+1)*256,(y1-y0+1)*256))
    for x,y,_ in sorted(needed):
        im=request(x,y,zoom)
        mosaic.paste(im,((x-x0)*256,(y-y0)*256))
    # The Mercator scale varies by <0.005% across this 312 m patch.
    # Interpolate the two projected edge coordinates to subpixel accuracy.
    side=SIZE+2*BLEED
    patch=mosaic.resize((side,side),Image.Resampling.LANCZOS,
                        box=((u-x0)*256,(v-y0)*256,(a-x0)*256,(b-y0)*256))
    tile=reflectance(patch).crop((BLEED,BLEED,SIZE+BLEED,SIZE+BLEED))
    if zoom<19:tile=tile.resize((SIZE//2,SIZE//2),Image.Resampling.LANCZOS)
    tmp=STAGE/(dst.stem+'.partial')
    tile.save(tmp,'WEBP',quality=88,method=5)
    with Image.open(tmp) as check:
        check.load()
        if check.size!=tile.size or check.mode!='RGB':raise ValueError('Bad encoded image '+str(tmp))
    if remaining is not None and tmp.stat().st_size>remaining:
        raise OverflowError('Completed disk budget')
    tmp.replace(dst)
    return needed

def atomic(path,data):
    if path.exists() and path.read_text()==data:return
    tmp=STAGE/(path.name+'.part')
    tmp.write_text(data)
    tmp.replace(path)

def source_pages():
    pages={p.name:p for p in PUBLIC.glob('*.webp')}
    if DEST!=PUBLIC:
        pages.update({p.name:p for p in DEST.glob('*.webp')})
    return pages

def catalog():
    data={}
    pixels={}
    sizes={}
    groups=json.loads(TARGETS.read_text())
    zones={f'{x}_{z}':name for name,rows in groups.items() for x,z,_ in rows}
    counts={}
    for _,path in sorted(source_pages().items()):
        tx,tz=map(int,path.stem.split('_'))
        with Image.open(path) as image:
            if image.size not in [(SIZE,SIZE),(SIZE//2,SIZE//2)] or image.format!='WEBP':
                raise ValueError('Unexpected raster: '+str(path))
            if image.width!=SIZE:pixels[path.stem]=image.width
        group=zones.get(path.stem,'additional')
        counts[group]=counts.get(group,0)+1
        sizes[path.stem]=path.stat().st_size
        data[path.stem]=hashlib.sha256(path.read_bytes()).hexdigest()
    atomic(DEST/'manifest.json',json.dumps({
        'source':SERVICE,'attribution':'CREDITS.txt','coreMetres':PAGE,
        'gutterFraction':GUTTER/SIZE,'defaultPagePixels':SIZE,
        'pagePixelsOverride':pixels,'districtCounts':counts,
        'totalBytes':sum(sizes.values()),'gridAreaKm2':round(len(data)*PAGE**2/1e6,5),
        'sha256':data},indent=2)+'\n')
    atomic(MODULES/'photos.json',json.dumps(sorted(data),separators=(',',':'))+'\n')
    with Image.open(OUT/'means.png') as image:
        assert image.size==(8,16)
        colours=list(image.convert('RGBA').tobytes())
    atomic(MODULES/'averages.json',json.dumps(colours,separators=(',',':'))+'\n')

def main():
    global STREAM,DEST,MODULES
    p=argparse.ArgumentParser(description=__doc__)
    group=p.add_mutually_exclusive_group()
    group.add_argument('--plan',action='store_true',help='report requests and estimated disk usage only')
    group.add_argument('--fetch',action='store_true',help='request missing tiles and bake WebP pages')
    p.add_argument('--catalog',action='store_true')
    p.add_argument('--stream-source',action='store_true',help='cache new source JPEGs in memory only')
    p.add_argument('--stage',type=Path,help='redirect new pages and metadata together to a separate directory')
    p.add_argument('--rebuild',action='store_true',help='regenerate existing pages')
    p.add_argument('--preset',action='append',choices=[*PRESETS,'nyc'])
    p.add_argument('--region',nargs=4,type=float,action='append',metavar=('X0','Z0','X1','Z1'))
    p.add_argument('--limit',type=int)
    p.add_argument('--zoom',type=int,choices=(17,18,19,20),help='override automatic regional zoom')
    p.add_argument('--max-mib',type=float,default=172,help='upper bound including prior pages')
    p.add_argument('--checkpoint',type=int,default=0,help='publish every N completed pages as well')
    args=p.parse_args()
    STREAM=args.stream_source
    if args.stage:
        DEST=MODULES=args.stage.resolve()
        if DEST==PUBLIC:p.error('--stage must be a separate directory')
    if args.plan and args.catalog:p.error('--plan does not write files')
    selected=selection(args.preset,args.region)[:args.limit]
    if args.fetch or args.catalog:
        ORIGIN.mkdir(parents=True,exist_ok=True)
        DEST.mkdir(parents=True,exist_ok=True)
        STAGE.mkdir(parents=True,exist_ok=True)
    tiles=set()
    existing=source_pages()
    total=sum(path.stat().st_size for path in existing.values())
    limit=int(args.max_mib*1048576)-256*1024
    estimate=0
    completed=0
    skipped=[]
    consecutive=0
    try:
        for i,(x,z,level) in enumerate(selected):
            zoom=args.zoom or level
            estimate+=.22 if zoom>=19 else .07
            path=DEST/f'{x}_{z}.webp'
            previous=existing[path.name].stat().st_size if path.name in existing else 0
            fetch=args.fetch and (args.rebuild or not previous)
            try:
                tiles.update(bake(x,z,zoom,fetch,args.rebuild,limit-total+previous))
            except Uncovered as e:
                print('No complete imagery for',x,z,e,flush=True)
                skipped.append((x,z))
                consecutive+=1
                if consecutive>=3:raise
                continue
            except OverflowError:
                print('Stopped before the requested file budget',flush=True)
                break
            consecutive=0
            if args.fetch:
                if fetch:total+=path.stat().st_size-previous
                if not previous or args.rebuild:
                    completed+=1
                    if args.catalog and args.checkpoint and completed%args.checkpoint==0:catalog()
                print(i+1,len(selected),(x,z),zoom,len(tiles),round(total/1048576,3),'MiB',flush=True)
    finally:
        if args.catalog:catalog()
    missing=sum(not (ORIGIN/f'{z}_{x}_{y}.jpg').exists() for x,y,z in tiles)
    print(len(selected),'target pages,',len(tiles),'unique source tiles,',missing,'not in disk cache')
    print(f'{len(selected)*PAGE**2/1e6:.2f} km² requested, approximately {estimate:.1f} MiB in build')
    if args.fetch:print('Retrieved',FETCHED,'source tiles. Wrote',completed,'complete pages. Skipped',skipped)

if __name__=='__main__':main()
