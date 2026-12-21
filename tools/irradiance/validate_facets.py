from pathlib import Path
import numpy as np,gzip,hashlib,subprocess,json,sys
from PIL import Image
d=Path(sys.argv[1]).resolve()
src=Path('work/city/precision')
raw=gzip.decompress((d/'aperture.bin.gz').read_bytes())
sha=hashlib.sha256(raw).hexdigest()
assert sha in (d/'facets-643739.log').read_text()
v=np.frombuffer(raw,'u1').reshape(4608,4608)
assert v.min()>=96 and v.max()==255
rng=np.random.default_rng(422)
pix=rng.integers(0,v.size,size=512)
ref=subprocess.check_output([str(d/'reference'),str(src/'height.bin'),'unused',*map(str,pix)],text=True)
cpu=np.array([list(map(int,l.split())) for l in ref.splitlines()])
err=abs(v.ravel()[pix]-cpu[:,1])
assert err.max()<=1
uv=v.reshape(8,576,8,576)
assert (uv[:,:24]==uv[:,528:552]).all() and (uv[:,:,:,552:]==uv[:,:,:,24:48]).all()
rgb=Image.open(src/'relief.png')
rgb.putalpha(Image.fromarray(v))
dst=Path('public/city/stone.webp')
rgb.save(dst,quality=97,method=5,exact=True)
assert np.array_equal(np.asarray(Image.open(dst).getchannel('A')),v)
report={'samples':int(v.size),'min':int(v.min()),'mean':float(v.mean()),'max':int(v.max()),'cpuSamples':len(pix),'maxDifference':int(err.max()),'rawSHA256':sha,'packedSHA256':hashlib.sha256(dst.read_bytes()).hexdigest()}
Path('docs/facets.json').write_text(json.dumps(report,indent=2)+'\n')
print(report)
