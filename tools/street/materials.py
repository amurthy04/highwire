"""Source and grade the real scanned ground textures, using Pillow and NumPy."""
from pathlib import Path
import sys
import urllib.request
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'public/street'
WORK = ROOT / 'work/street/surfaces'
WORK.mkdir(parents=True,exist_ok=True)
OUT.mkdir(parents=True,exist_ok=True)


def get(asset, kind='diff', resolution='2k'):
    key = f'{asset}_{kind}_{resolution}.jpg'
    path = WORK / key
    if not path.is_file():
        url = f'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/{resolution}/{asset}/{key}'
        print('Downloading',url,flush=True)
        request = urllib.request.Request(url, headers={'User-Agent':'Highwire local material preparation'})
        with urllib.request.urlopen(request,timeout=45) as response:
            path.write_bytes(response.read())
    return np.asarray(Image.open(path).convert('RGB').resize((1024,1024),Image.Resampling.LANCZOS),dtype=np.float32)


def grade(data, mean, contrast, chroma):
    # Images keep real surface details with a soft grade for the golden-hour scene.
    m = data.mean((0,1))
    s = data.std((0,1))
    print('source mean, std',m,s)
    low = data - m
    mono = low.mean(-1,keepdims=True)
    return np.array(mean) + (mono + (low - mono) * chroma) * contrast


def out(name,data, quality=82):
    Image.fromarray(np.clip(data,0,255).astype('uint8')).save(OUT / (name+'.webp'),quality=quality, method=5)


def panorama():
    # Reuse the CC0 environment already sourced by tools/city/sources.py.
    sys.path.insert(0,str(ROOT/'tools/city'))
    from rooms import radiance, tonemap
    from sources import CACHE
    pano = tonemap(radiance(CACHE/'canary_wharf.hdr'))
    im = Image.fromarray(pano).resize((1024,512),Image.Resampling.LANCZOS)
    im.save(OUT/'chrome.webp',quality=84,method=5)


def bake():
    road = get('aerial_asphalt_01')
    out('asphalt', grade(road,(88,88,88),.85,.45))
    grit = get('asphalt_04')
    out('aggregate',grade(grit,(128,128,128),1.1,.43))
    concrete = get('concrete_pavement_02')
    out('paving',grade(concrete,(157,149,136),.84,.55))
    turf = get('grass_ground')
    out('turf',grade(turf,(97,111,65),.88,.72))
    leaves = get('forest_floor')
    out('soil',grade(leaves,(111,92,67),.9,.72))


if __name__ == '__main__':
    bake()
    panorama()
