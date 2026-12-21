#!/usr/bin/env python3
"""Validate a CUDA or CPU directional-irradiance bake and publish game textures.

Only the uncompressed .raw from the local bake or compute job is needed.
The mobile variant downsamples premultiplied values, preserving validity at
masonry boundaries. Full quality retains the original spatial grid.
"""
from __future__ import annotations

import argparse
import gzip
import hashlib
import json
from pathlib import Path
import struct
import numpy as np

ROOT=Path(__file__).resolve().parents[2]
DEST=ROOT/'public'/'city'
HEADER=96


def inspect(source):
    data=source.read_bytes()
    if data[:8]!=b'HWGIRAW1':raise ValueError('Unexpected input header')
    n,l,d,r,b,g=struct.unpack_from('<6I',data,8)
    if n not in (256,512) or l!=32 or b not in (0,1) or g!=3:
        raise ValueError('Unexpected resolution or backend')
    if len(data)!=HEADER+12*n*n*l:raise ValueError('Unexpected length')
    origin=struct.unpack_from('<3f',data,32)
    height=struct.unpack_from('<3f',data,44)
    sun=struct.unpack_from('<3f',data,56)
    features=struct.unpack_from('<I',data,68)[0]
    volume=np.frombuffer(data[HEADER:],dtype='u1').reshape(g,l,n,n,4)
    if not np.all(np.isin(volume[0,...,3],(0,255))):raise ValueError('Coverage out of range')
    levels=[]
    for j in range(l):
        valid=volume[0,j,...,3]>0
        coverage=float(valid.mean())
        y=height[0]+j*(height[1]+j*height[2])
        sky=volume[0,j,:,:,0][valid]
        blue=volume[2,j,:,:,2][valid]
        sky=float(sky.mean()/255) if sky.size else 0
        energy=float(np.mean((blue.astype('f')/255)**2)*.4) if blue.size else 0
        levels.append((round(y,2),round(coverage,5),round(sky,5),round(energy,6)))
    if not (.04<levels[4][2]<.65 and levels[28][2]>.82):
        raise ValueError('Sky exposure check failed')
    if max(item[3] for item in levels)<.002:
        raise ValueError('Diffuse transport check failed')
    metadata={'schema':1,'backend':'CUDA' if b else 'CPU','roofPatches':features,
       'world':list(origin),'heights':list(height),'sun':list(sun),'size':[n,n,l],
       'directions':d,'rings':r,'rawSha256':hashlib.sha256(data).hexdigest(),
       'columns':['Y metres','fraction valid','side skylight','blue bounce coefficient'],
       'samples':levels}
    return bytearray(data[:HEADER]),volume,metadata


def encode(header,volume,n,dest):
    source=volume.shape[2]
    if source!=n:
        # Box filter every plane independently. Keep colours premultiplied by
        # the fraction of outdoor samples for unbiased interpolation in GLSL.
        k=source//n
        volume=np.rint(volume.reshape(3,32,n,k,n,k,4).mean((3,5),dtype='f')).astype('u1')
    else:
        volume=volume.copy()
    # Quantise the small directional differences, preserving neutral 128.
    for i in range(3):
        for c in range(4):
            if i==0 and c==3:continue
            channel=volume[i,...,c]
            values=np.minimum(255,np.arange(256,dtype='u2')+2)
            lut=np.minimum(255,(values//4)*4)
            lut[-2:]=255
            channel[:]=lut[channel]
    header[:8]=b'HWGIWEB1'
    struct.pack_into('<I',header,8,n)
    tmp=dest.with_suffix('.tmp')
    with tmp.open('wb') as file:
        with gzip.GzipFile(fileobj=file,mode='wb',filename='',mtime=0,compresslevel=4) as f:
            f.write(header)
            f.write(memoryview(volume).cast('B'))
    tmp.replace(dest)
    print(dest.name, n, 'x',n,'x',volume.shape[1]*3,'texels,',dest.stat().st_size,'compressed bytes')


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('source',type=Path)
    parser.add_argument('--out',type=Path,default=DEST)
    args=parser.parse_args()
    args.out.mkdir(exist_ok=True,parents=True)
    header,volume,record=inspect(args.source)
    print(record['backend'],record['size'],record['directions'],'azimuths,',
          record['rings'],'rings. Source checksum',record['rawSha256'])
    encode(header[:],volume,128,args.out/'midtown-lite.gi')
    encode(header[:],volume,volume.shape[2],args.out/'midtown.gi')
    (args.out/'midtown-bake.json').write_text(json.dumps(record,indent=2)+'\n')


if __name__=='__main__':main()
