"""Verify and package geographically registered light fields from a regional job."""
import argparse, hashlib, gzip, json, struct, tempfile
from pathlib import Path
import numpy as np
from pack import ROOT, DEST, encode

def digest(data):
    return hashlib.sha256(data).hexdigest()

def publish(folder, job):
    regions=json.loads((Path(__file__).parent/'regions.json').read_text())
    log=(folder/'retrieved'/f'regional-{job}.log').read_text()
    hashes={line.split()[2]:line.split()[1] for line in log.splitlines() if line.startswith('SHA256 ')}
    if set(hashes)!=set(regions): raise ValueError('Unexpected log or incomplete job')
    atlas=ROOT/'src/city/atlas.json'
    index=[json.loads(atlas.read_text())[0]]
    records={}
    for name,(x,z,datum) in regions.items():
        source=(folder/(name+'.bin')).read_bytes()
        file=folder/'retrieved'/'results'/(name+'.raw.gz')
        raw=gzip.decompress(file.read_bytes())
        if digest(raw)!=hashes[name] or len(raw)!=100663392: raise ValueError(name+' digest')
        if len(source)!=37748800 or not source.startswith(b'HWGIMAP1'): raise ValueError(name+' input')
        if struct.unpack_from('<2f',source,16)!=(x-1536,z-1536):raise ValueError(name+' datum')
        count=struct.unpack_from('<I',source,44)[0]
        hdr=struct.pack('<8s6I9fI6I',b'HWGIRAW1',512,32,512,246,1,3,x-1023.5,z-1023.5,2048,1.15+datum,4.15,.21,*struct.unpack_from('<3f',source,32),count,*([0]*6))
        if raw[:96]!=hdr:raise ValueError(name+' header')
        data=np.frombuffer(raw,offset=96,dtype='u1').reshape(3,32,512,512,4)
        roof=(np.frombuffer(source,offset=64,dtype='<u4').reshape(3072,3072)[514:2560:4,514:2560:4]&65535)/20-64
        valid=[]
        for i in range(32):
            mask=roof+.015 < datum+1.15+i*(4.15+i*.21)
            if not np.array_equal(mask*255,data[0,i,:,:,3]) or np.any(data[:,i,~mask]):raise ValueError((name,i,'coverage'))
            valid.append(int(mask.sum()))
        if not 0<=valid[0]<valid[-1] or data[0,-1,:,:,0].mean()<140 or not data[2,:,:,:,:3].any():
            raise ValueError(name+' energy')
        entry=dict(id=name,x=x,z=z,datum=datum,features=count,directions=512,rings=246)
        for level,n,suffix in [('lite',128,'-lite'),('full',512,'')]:
            dest=DEST/(name+suffix+'.gi')
            encode(bytearray(hdr),data,n,dest)
            b=dest.read_bytes()
            if len(gzip.decompress(b))!=96+n*n*32*12:raise ValueError(name+' package')
            entry[level]=digest(b)
        index.append(entry)
        records[name]=dict(surveySHA256=digest(source),rawSHA256=digest(raw),valid=sum(valid),validByLayer=valid,job=job)
        print(name,sum(valid),'valid probes',flush=True)
    atlas.write_text(json.dumps(index,indent=2)+'\n')
    (ROOT/'docs/regional-bakes.json').write_text(json.dumps(records,indent=2)+'\n')
if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('folder',type=Path)
    parser.add_argument('job',type=int)
    a=parser.parse_args()
    publish(a.folder,a.job)
