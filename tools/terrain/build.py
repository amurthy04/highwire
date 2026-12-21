"""Prepare metric terrain from AWS Mapzen Skadi / public USGS DEM data.
Run from project root using Python >=3.10 with numpy and shapely >=2.
Grid edges have an apron so roads and owned buildings can cross tile edges.
"""
import gzip, json, math, os, sys, time, urllib.request
from functools import lru_cache
from pathlib import Path
import numpy as np
from shapely.geometry import Polygon, box
from shapely.ops import unary_union

CACHE = Path('work/terrain')
OUT = Path('public/elevation')
CACHE.mkdir(exist_ok=True, parents=True)
OUT.mkdir(exist_ok=True, parents=True)
S = 64
WIDTH = 256
PAD = 16
SIZE = WIDTH*S
def region(src):
    points = []
    for line in Path('tools/terrain/'+src+'.poly').read_text().splitlines()[2:]:
        if 'END' in line: break
        x,y = map(float,line.split())
        points.append(((x+73.9857)*84400, (40.7484-y)*111111))
    return Polygon(points).buffer(0)
extent = unary_union([region('new-york'), region('new-jersey')]).buffer(6500)
@lru_cache(maxsize=7)
def source(lon, lat):
    key = f'N{lat}W{-lon:03d}'
    f = CACHE/(key+'.hgt.gz')
    if not f.exists():
        url='https://s3.amazonaws.com/elevation-tiles-prod/skadi/'+key[:3]+'/'+f.name
        for attempt in range(4):
            try:
                with urllib.request.urlopen(url,timeout=60) as r:
                    blob=r.read()
                    assert len(gzip.decompress(blob))==25934402
                    f.write_bytes(blob)
                    break
            except Exception as e:
                if attempt==3: raise
                time.sleep(1+attempt*2)
        print(f'Fetched {key}', flush=True)
    data=np.frombuffer(gzip.decompress(f.read_bytes()),dtype='>i2').reshape((3601,3601))
    return np.clip(data.astype(np.float32),0,1700)

def grid(tx,tz):
    base=np.arange(-PAD,WIDTH+PAD+1)*S
    lon=(tx*SIZE+base)/84400.-73.9857
    lat=40.7484-(tz*SIZE+base)/111111.
    h=np.zeros((len(base),len(base)),dtype=np.float32)
    for lo in range(math.floor(lon.min()), math.floor(lon.max())+1):
        for la in range(math.floor(lat.min()), math.floor(lat.max())+1):
            ix=np.where(np.floor(lon)==lo)[0]
            iz=np.where(np.floor(lat)==la)[0]
            x=(lon[ix]-lo)*3600
            y=(la+1-lat[iz])*3600
            data=source(lo,la)
            def sample(dx,dz):
                xx=np.clip(x+dx,0,3599.9999)
                yy=np.clip(y+dz,0,3599.9999)
                a=xx.astype(np.int32)
                b=yy.astype(np.int32)[:,None]
                u=xx-a
                v=yy[:,None]-b
                return (1-v)*((1-u)*data[b,a]+u*data[b,a+1])+v*((1-u)*data[b+1,a]+u*data[b+1,a+1])
            patch=sample(0,0)*.40
            for dx,dz in ((-.86,-.66),(.86,-.66),(-.86,.66),(.86,.66)):
                patch+=sample(dx,dz)*.15
            h[iz[:,None],ix]=patch
    return np.rint(h*8).astype('<i2')
def key(x,z):
    return f'{x}_{z}'
def run():
    cells=[]
    x0,z0,x1,z1=extent.bounds
    for tz in range(math.floor(z0/SIZE),math.floor(z1/SIZE)+1):
        for tx in range(math.floor(x0/SIZE),math.floor(x1/SIZE)+1):
            if box(tx*SIZE,tz*SIZE,(tx+1)*SIZE,(tz+1)*SIZE).intersects(extent):
                cells.append((tx,tz))
    cells.sort(key=lambda p: ((p[0]+.5)**2+(p[1]+.5)**2 > 48,p[1],p[0]))
    index=[key(x,z) for x,z in cells]
    (OUT/'index.json').write_text(json.dumps(index,separators=(',',':')))
    print(f'{len(index)} tiles',flush=True)
    for i,(x,z) in enumerate(cells):
        dest=OUT/(key(x,z)+'.ewt')
        if dest.exists(): continue
        field=grid(x,z)
        field[:,1:] = field[:,1:]-field[:,:-1]
        dest.write_bytes(gzip.compress(field.tobytes(),5,mtime=0))
        if i%100==0: print(f'{i+1} / {len(index)}',flush=True)
if __name__=='__main__':
    run()
