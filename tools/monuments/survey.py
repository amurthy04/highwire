"""Survey the two main monuments in USGS 3DEP NJ 2014 point samples.

Run at the project root with laspy[lazrs], numpy and requests installed.
Raw nodes stay in work/monuments/lidar. Local coordinates are transformed
into the game and into the same horizontal axes as the structural models.
"""
from pathlib import Path
from math import radians,cos,sin
from concurrent.futures import ThreadPoolExecutor
import sys
import json
import time
import hashlib
import laspy
import numpy as np
import requests

PREFIX='https://s3-us-west-2.amazonaws.com/usgs-lidar-public/USGS_Lidar_Point_Cloud_NJ_SdL5_2014_LAS_2015/ept-data/'
ROOT=Path('work/monuments/lidar')
ROOT.mkdir(parents=True,exist_ok=True)
FRAMES={
 'liberty':(-4965.5,6572,-32.7,54,54),
 'ellis':(-4542.8,5476.45,44.35,67,51),
}
# Nodes intersecting the statue, the eastern ramparts, or the Registry Hall.
# The octree is in Web Mercator with the vertical returns in metres.
NODES=[
 '10-672-589-509','9-336-294-255','9-336-294-254','10-673-589-509',
 '11-1352-1198-1019','11-1353-1198-1019','10-676-599-509','9-338-299-254',
 '8-168-147-127','8-169-149-127','7-84-73-63','7-84-74-63',
 '10-675-598-509','10-677-598-509','9-337-299-254','6-42-36-31','6-42-37-31','4-10-9-7','3-5-4-3',
]
def collect(node):
 path=ROOT/(node+'.laz')
 if not path.exists() and '--offline' not in sys.argv:
  for delay in (0,3,8,17,31,59):
   if delay:time.sleep(delay)
   try:
    r=requests.get(PREFIX+node+'.laz',timeout=22,headers={'User-Agent':'Harbor-Landmarks-Research/1.0 (offline civic architecture)'})
    r.raise_for_status()
    if r.content[:4]!=b'LASF':raise ValueError('Unexpected content at '+node)
    path.write_bytes(r.content)
    break
   except (requests.RequestException,ValueError):continue
 if not path.exists():
  print('Unavailable',node,flush=True)
  return
 print('Cached',node,flush=True)

def to_local(x,z,frame):
 cx,cz,a,w,d=frame
 c,s=cos(radians(a)),sin(radians(a))
 u,v=c*(x-cx)+s*(z-cz),c*(z-cz)-s*(x-cx)
 keep=(abs(u)<=w)&(abs(v)<=d)
 return u,v,keep

def read(path):
 p=laspy.read(path,laz_backend=laspy.LazBackend.Lazrs)
 x=(np.degrees(np.array(p.x)/6378137)+73.9857)*84400
 z=(40.7484-np.degrees(np.arctan(np.sinh(np.array(p.y)/6378137))))*111111
 return x,z,np.array(p.z),np.array(p.classification)

def report():
 summary={}
 samples={name:[] for name in FRAMES}
 sources={name:{} for name in FRAMES}
 for node in NODES:
  path=ROOT/(node+'.laz')
  if not path.exists():continue
  x,z,y,t=read(path)
  for name,frame in FRAMES.items():
   u,v,k=to_local(x,z,frame)
   if not k.any():continue
   samples[name].append(np.stack([u[k],v[k],y[k],t[k]],axis=1))
   sources[name][node]={'count':int(k.sum()),'sha256':hashlib.sha256(path.read_bytes()).hexdigest()}
 for name,chunks in samples.items():
  if not chunks:continue
  pts=np.concatenate(chunks)
  np.save(ROOT/(name+'_local.npy'),pts)
  u,v,y,t=pts.T
  stats={'samples':len(pts),'sources':sources[name],'bounds':np.round([pts[:,:3].min(0),pts[:,:3].max(0)],3).tolist()}
  for lo,hi in ([(8,13),(13,19),(19,48),(48,56),(56,74),(74,82),(82,90),(90,99)] if name=='liberty' else [(8,17),(17,24),(24,32),(32,41)]):
   band=pts[(y>lo)&(y<=hi),:3]
   if len(band)<4:continue
   p=np.percentile(band,[1.5,50,98.5],axis=0)
   stats[f'{lo}-{hi}m']={'count':len(band),'p015_p50_p985':np.round(p,3).tolist()}
  summary[name]=stats
  print(name,len(pts),'returns, bounds',stats['bounds'])
 (ROOT/'metrics.json').write_text(json.dumps(summary,indent=2)+'\n')

if __name__=='__main__':
 if '--offline' not in sys.argv:
  with ThreadPoolExecutor(max_workers=2) as workers:list(workers.map(collect,NODES))
 report()
