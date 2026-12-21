"""Check CPU and GPU results against identical height fields before packaging."""
from pathlib import Path
import gzip,hashlib,json,struct,subprocess,sys,numpy as np,shutil
d=Path(sys.argv[1]).resolve()
out=Path('public/city')
fields=json.loads((d/'atlas.json').read_text())
report={}
for field in fields:
    name=field['id']
    file,=list((d/'retrieved').glob('batch-*/'+name+'.path.gz'))
    compressed=file.read_bytes()
    raw=gzip.decompress(compressed)
    sha=lambda s:hashlib.sha256(s).hexdigest()
    assert sha(raw) in ''.join(p.read_text() for p in (d/'retrieved').glob('paths-*.log'))
    assert len(raw)==6291552 and raw[0:8]==b'HWPATH01'
    assert struct.unpack_from('<6I',raw,8)==(256,24,1024,4,1,1)
    assert struct.unpack_from('<I',raw,68)[0]==field['features']
    assert np.allclose(struct.unpack_from('<6f',raw,32),[field['x']-1023.5,field['z']-1023.5,2048,field['datum']+1.15,4.15,.21])
    survey=gzip.decompress((d/(name+'.bin.gz')).read_bytes())
    m=np.frombuffer(survey,'<u4',offset=64).reshape(3072,3072)
    y=(m[516:2564:8,516:2564:8]&65535).astype('f')*.05-64
    idx=np.arange(24,dtype='f')[:,None,None]
    valid=field['datum']+1.15+idx*(4.15+.21*idx)>y+.015
    v=np.frombuffer(raw,'u1',offset=96).reshape(24,256,256,4)
    assert (v[...,3]==valid*255).all() and not v[~valid].any()
    vals=v[valid,:3]
    assert vals.mean()>10 and vals.std()>1 and (vals==255).mean()<.01
    tmp=d/'spot.bin';tmp.write_bytes(survey)
    picks=np.random.default_rng(731).choice(np.where(valid.ravel())[0],32,replace=False)
    lines=subprocess.check_output([str(d/'reference'),str(tmp),'unused',str(field['datum']),*map(str,picks)],text=True).splitlines()
    tmp.unlink()
    cpu=np.array([list(map(int,x.split())) for x in lines])
    assert (picks==cpu[:,0]).all()
    err=np.abs(cpu[:,1:]-v.reshape(-1,4)[picks])
    assert err.max()<=5 and err.mean()<=.5
    report[name]={'sha256':sha(compressed),'raw':sha(raw),'valid':int(valid.sum()),'cpuSamples':len(lines),'maxCodeDifference':int(err.max()),'meanCodeDifference':float(err.mean()),'meanLinearRGB':(.26*(vals.astype('f')/255)**2).mean(axis=0).tolist()}
    print(name,valid.sum(),float(vals.mean()),int(err.max()),flush=True)
for name in report:shutil.copyfile(next((d/'retrieved').glob('batch-*/'+name+'.path.gz')),out/(name+'.scatter'))
Path('docs/scatter.json').write_text(json.dumps(report,indent=2)+'\n')
Path('src/city/scatter.json').write_text(json.dumps({k:v['sha256'] for k,v in report.items()},indent=2)+'\n')
