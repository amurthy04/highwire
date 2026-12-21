"""Transcode the 20 original NYC CityGML district files into spatial roof meshes.
Source: NYC OTI, 2014 flight, DA_WISE_GML.zip
https://s-media.nyc.gov/agencies/oti/DA_WISE_GML.zip
Requires numpy, pyproj. Keeping the source ID allows newer addresses/footprints
to supersede a demolition, split lot or replaced building.
"""
from pathlib import Path
import gzip, sys, json, math, zipfile, time, re, struct, collections, os
import numpy as np
from pyproj import Transformer

OUT=Path('public/roofs')
OUT.mkdir(parents=True,exist_ok=True)
ZIP=Path('work/surveys/NYC_GML.zip')
CELLS=collections.defaultdict(bytearray)
STATS=collections.Counter()
TRANS=Transformer.from_crs(2263,4326, always_xy=True)
S=2048
# File uses unprefixed text coordinates with no embedded sub-elements.
id_re=re.compile(br'<gen:stringAttribute name="DOITT_ID">\s*<gen:value>(\d+)</gen:value>')
polygon_re=re.compile(br'<gml:Polygon[^>]*>(.*?)</gml:Polygon>',re.S)
ring_re=re.compile(br'<gml:posList[^>]*>([^<]+)</gml:posList>')
def records(src):
    rem=b''
    sep=b'</bldg:Building>'
    while data:=src.read(8*1024*1024):
        block=(rem+data).split(sep)
        rem=block.pop()
        yield from block

def decode(gml):
    STATS['structures']+=1
    idx=id_re.search(gml,0,3500)
    if not idx: return
    oid=int(idx.group(1))
    if not oid: return
    ground=gml.find(b'<bldg:GroundSurface')
    if ground<0: return
    floor=ring_re.search(gml,ground,gml.find(b'</bldg:GroundSurface>',ground))
    if not floor: return
    base=float(floor.group(1).split()[2])
    if not math.isfinite(base):return
    polys=[]
    for sub in gml.split(b'<bldg:RoofSurface')[1:]:
        for poly in polygon_re.findall(sub,0,sub.find(b'</bldg:RoofSurface>')):
            rings=[]
            for text in ring_re.findall(poly):
                v=np.fromstring(text,sep=' ')
                if len(v)<12 or len(v)%3 or not np.isfinite(v).all():continue
                # All rings are closed, remove duplicate closing vertex.
                rings.append(v.reshape(-1,3)[:-1])
            if rings:polys.append(rings)
    if not polys:return
    return oid,base,polys

def batch(entries):
    if not entries:return
    arr=np.concatenate([r for _,_,polys in entries for p in polys for r in p])
    lon,lat=TRANS.transform(arr[:,0],arr[:,1])
    arr[:,0]=np.rint((lon+73.9857)*844000)
    arr[:,1]=np.rint((40.7484-lat)*1111110)
    # Ten cm X/Z and five cm Y steps, accurate to the scale of the 2014 survey.
    cursor=0
    for oid,base,polys in entries:
        count=sum(len(r) for p in polys for r in p)
        a=arr[cursor:cursor+count]
        cursor+=count
        a[:,2]=np.rint((a[:,2]-base)*20*1200/3937)
        if len(polys)>5000 or count>65000:continue
        mn=a.min(axis=0)
        mx=a.max(axis=0)
        if mx[2]<10 or mx[2]>14000 or mn[2]<-100:continue
        if mx[0]-mn[0]>19000 or mx[1]-mn[1]>19000:continue
        if max(abs(mn[0]),abs(mn[1]),abs(mx[0]),abs(mx[1]))>600000:continue
        STATS['processed']+=1
        STATS['roofs']+=len(polys)
        STATS['vertices']+=count
        if len(polys)>1:STATS['multipart']+=1
        if mx[2]-mn[2]>2:STATS['relief']+=1
        if oid in (778052,464793):print('landmark',oid,len(polys),mn,mx,flush=True)
        # Overlap neighbouring cells when a footprint straddles their edge.
        for tx in range(math.floor((mn[0]-20)/(S*10)),math.floor((mx[0]+20)/(S*10))+1):
            for tz in range(math.floor((mn[1]-20)/(S*10)),math.floor((mx[1]+20)/(S*10))+1):
                center=(tx*S*10+S*5,tz*S*10+S*5,0)
                q=(a-center).astype('<i2')
                buf=CELLS[(tx,tz)]
                buf.extend(struct.pack('<IHH',oid,len(polys),count))
                for poly in polys:
                    buf.extend(struct.pack('<H',len(poly)))
                    for ring in poly: buf.extend(struct.pack('<H',len(ring)))
                buf.extend(q.tobytes())

def main():
    start=time.monotonic()
    z=zipfile.ZipFile(ZIP)
    names=[n for n in z.namelist() if n.lower().endswith('gml')]
    names.sort(key=lambda n: ('DA12_' not in n,'DA13_' not in n,n))
    for name in names:
        buf=[]
        for record in records(z.open(name)):
            result=decode(record)
            if result is None:continue
            buf.append(result)
            if len(buf)==2000:
                batch(buf);buf=[]
        batch(buf)
        print(name,dict(STATS),round(time.monotonic()-start,1),flush=True)
    for (x,z),buf in CELLS.items():
        (OUT/f'{x}_{z}.roof').write_bytes(gzip.compress(buf,compresslevel=6,mtime=0))
    (OUT/'index.json').write_text(json.dumps(dict(stats=STATS,tiles=[f'{x}_{z}' for x,z in CELLS]),separators=(',',':')))
    print('done',len(CELLS),time.monotonic()-start,flush=True)
if __name__=='__main__':main()
