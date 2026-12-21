"""Regenerate the packed garment and armor microsurface texture.

Run in project root with Python, numpy, scipy, Pillow and curl. Original maps
are CC0 from Poly Haven. Only the derived texture ships in the game.
"""
from pathlib import Path
from hashlib import md5
from subprocess import run
import numpy as np
from PIL import Image, ImageFile
ImageFile.MAXBLOCK = 4 * 1024 * 1024
from scipy.ndimage import gaussian_filter

work = Path('work/combat')
work.mkdir(exist_ok=True, parents=True)
output = Path('public/combat')
output.mkdir(exist_ok=True, parents=True)

def source(asset: str, channel: str, expected: str):
    name = f'{asset}_{channel}_1k.jpg'
    path = work / name
    url = f'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/{asset}/{name}'
    if not path.exists():
        run(['curl', '-fsSL', '--max-time', '30', url, '-o', str(path)], check=True)
    if md5(path.read_bytes()).hexdigest() != expected:
        raise ValueError(f'Changed source map, verify before packing: {name}')
    return np.asarray(Image.open(path).convert('L').resize((1024, 1024), Image.Resampling.LANCZOS), dtype=np.float32)

def norm(x: np.ndarray):
    return (x - x.mean()) / max(1e-5, x.std())

def relief(diffuse, height):
    # Emphasize folds and ridges. Preserve the broad scale of the woven motifs.
    return .48 * norm(diffuse) + .33 * norm(height) + .19 * norm(height - gaussian_filter(height, 4, mode='wrap'))

metal = relief(source('metal_plate_02', 'diff', '531b7e067dc537e0b3c7962175e04ffd'),
               -source('metal_plate_02', 'rough', '1fa97d5031aa575656a316bfd404ca4d'))
leather = relief(source('brown_leather', 'albedo', '080b3bf1372766ff2c7ff121ed07b5e8'),
                 source('brown_leather', 'disp', 'fff4890194163eca49dd3e88f2b73b81'))
velvet = relief(source('quatrefoil_jacquard_fabric', 'diff', '0321f1c1d7126400feb8cb2955561f62'),
                source('quatrefoil_jacquard_fabric', 'disp', '87b682946fad9a98224e89aac6fb566d'))

# Tiny directional abrasions on top of the photographic steel.
rng = np.random.default_rng(1817)
for i in range(2300):
    x, y = rng.uniform(0, 1024, 2)
    angle = rng.normal(-.5, .53) if i % 3 else rng.uniform(0, 2 * np.pi)
    length = 1 + rng.exponential(10)
    s = np.linspace(0, length, int(length * 1.5) + 2)
    xx = ((x + s * np.cos(angle)).astype(int)) % 1024
    yy = ((y + s * np.sin(angle)).astype(int)) % 1024
    metal[yy, xx] += np.sin(s / length * np.pi) * rng.normal(1.25, .75)

packed = np.stack([norm(x) for x in (metal, leather, velvet)], axis=-1)
rgb = np.uint8(np.clip(127.5 + 46 * packed, 0, 255))
image = Image.fromarray(rgb).resize((768, 768), Image.Resampling.LANCZOS)
image.save(output / 'finishes.jpg', quality=88, subsampling=0, optimize=True)
