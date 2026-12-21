"""Cross-check a deterministic, stratified sample by independent CPU integration."""
import sys
from pathlib import Path
import struct
import numpy as np
base=Path(sys.argv[1])
src=(base/'bind.dat').read_bytes()
ao=(base/'suit.ao').read_bytes()
magic,identity,count,tris=struct.unpack_from('<4I',src)
assert struct.unpack_from('<4I',ao)==(0x314f4148,identity,count,4096) and len(ao)==16+count*2
values=np.frombuffer(ao,'u1',offset=16).reshape(count,2)
assert (values[:,0]>=values[:,1]).all()
p,n=np.frombuffer(src,'<f4',count=count*6,offset=16).reshape(2,count,3).astype('d')
triangles=p[np.frombuffer(src,'<u2',offset=16+24*count).reshape(tris,3)]
lo,hi=triangles.min(1),triangles.max(1)
N=4096
r=(np.arange(N)+.5)/N
phi=np.arange(N)*2.39996322973
norm=lambda x:x/np.linalg.norm(x)
err=[]
for i in values[:,1].argsort()[[0,15,120,408,903,1405,2451,3303,4702,6666,8531,12344,18381,31337,41234,55555]]:
    z=norm(n[i]);x=norm(np.cross(z,[1,0,0] if abs(z[1])>.95 else [0,1,0]));y=np.cross(z,x)
    rays=np.outer(np.sqrt(1-r),z)+np.outer(np.sqrt(r)*np.cos(phi),x)+np.outer(np.sqrt(r)*np.sin(phi),y)
    o=p[i]+z*.00024
    candidates=triangles[((lo-o<=.036)&(o-hi<=.036)).all(1)]
    hit=np.full(N,.036)
    # Intersect the plane first. Use oriented area tests for containment.
    for a,b,c in candidates:
        normal=np.cross(b-a,c-a)
        den=rays@normal
        t=np.divide(np.dot(a-o,normal),den,out=np.full(N,1.),where=abs(den)>1e-11)
        ids=np.where((t>3.5e-5)&(t<hit))[0]
        if not len(ids):continue
        pos=o+rays[ids]*t[ids,None]
        inside=np.ones(len(ids),bool)
        for v,w in [(a,b),(b,c),(c,a)]:inside&=(pos-v)@np.cross(normal,w-v)>=0
        hit[ids[inside]]=t[ids[inside]]
    v=np.minimum(1,hit[:,None]/[.006,.036])
    reference=np.rint((v*(2-v)).mean(0)*255)
    err.append(float(abs(reference-values[i]).max()))
print('Verified',count,'ranges and',len(err),'independent samples, max byte error',max(err))
assert max(err)<=2
