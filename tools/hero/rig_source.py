"""Build the full-body suit rig from the CC0 hm08 clothing template.

The only base face groups used are helper-tights and the hands in the
body group for the gloves. The mask, lenses and soles are built separately.
"""
from __future__ import annotations

from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from json import load
from pathlib import Path
from urllib.request import urlopen

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
WORK = ROOT / 'work' / 'hero'
CACHE = WORK / 'cache'
PUBLIC = ROOT / 'public' / 'hero'
UPSTREAM = 'https://raw.githubusercontent.com/makehumancommunity/makehuman'
REV = 'a8bc2d54ff0ac92e78ff71431b1023eda42bf482'
MACRO = 'targets/macrodetails/'
MANIFEST = {
    '3dobjs/base.obj': '8e761e6624b8f54536409135d1636da63b32486a90d4897f84e121d144f6fb4c',
    'rigs/default.mhskel': '99f179bce0aa850b45d4191a1d0d234c5851f881c057439470ded3bddf729a24',
    'rigs/default_weights.mhw': '0f3641d651ae3d00ad6b4ccee43142edb109d3bd909d27d9e4139ef1beed8625',
    MACRO + 'african-male-young.target': '894abc1fbb3d28543a51fef16f89d5d4bdf9aa2e1534413339811a3d47818b7d',
    MACRO + 'asian-male-young.target': 'ed2e8c191cb6b87b4a2d97c80486acb2604fa549316c7aa2a738a5d5a14334dc',
    MACRO + 'caucasian-male-young.target': '70e228ba7164737dae664454394536fc5935fa48d333c1a97d77e2dc6eacc5f5',
    MACRO + 'universal-male-young-maxmuscle-averageweight.target': 'c171ff9cc95e96273beb3e3b1969a01988c2d4982ebc6fe04bf81cf72ee3b295',
    MACRO + 'universal-male-young-maxmuscle-maxweight.target': '95392741389537889a37dc67a7d8453c93b30f27131e3e622bee3f30d1d8738c',
    MACRO + 'proportions/male-young-maxmuscle-averageweight-idealproportions.target': 'd9452857903d18a2100ca26105d5a61083e7064fbe16f035863446728755ec20',
}


def fetch(item):
    path, digest = item
    target = CACHE / Path(path).name
    if target.exists() and sha256(target.read_bytes()).hexdigest() == digest:
        return
    data = urlopen(f'{UPSTREAM}/{REV}/makehuman/data/{path}', timeout=60).read()
    if sha256(data).hexdigest() != digest:
        raise ValueError('Content mismatch ' + path)
    target.write_bytes(data)


def load_source():
    CACHE.mkdir(exist_ok=True, parents=True)
    with ThreadPoolExecutor(max_workers=3) as pool:
        list(pool.map(fetch, MANIFEST.items()))
    groups = defaultdict(list)
    xyz, uvs = [], []
    for line in (CACHE / 'base.obj').read_text().splitlines():
        parts = line.split()
        if not parts:
            continue
        if parts[0] == 'v':
            xyz.append([float(v) for v in parts[1:4]])
        if parts[0] == 'vt':
            uvs.append([float(v) for v in parts[1:3]])
        if parts[0] == 'g':
            group = parts[1]
        if parts[0] == 'f' and group in ('helper-tights', 'body'):
            groups[group].append([[int(i) - 1 for i in p.split('/')[:2]] for p in parts[1:]])

    xyz, uvs = np.asarray(xyz), np.asarray(uvs)
    for weight, morph in [
        (1/3, 'african-male-young'),
        (1/3, 'asian-male-young'),
        (1/3, 'caucasian-male-young'),
        (.88, 'universal-male-young-maxmuscle-averageweight'),
        (.12, 'universal-male-young-maxmuscle-maxweight'),
        (.95, 'male-young-maxmuscle-averageweight-idealproportions'),
    ]:
        delta = np.loadtxt(CACHE / (morph + '.target'))
        xyz[delta[:, 0].astype(int)] += weight * delta[:, 1:4]

    weights = load((CACHE / 'default_weights.mhw').open())['weights']
    skel = load((CACHE / 'default.mhskel').open())
    groups = {g: np.asarray(a) for g, a in groups.items()}
    # Align the rest pose with game coordinates. North is -Z.
    body_y = xyz[groups['body'][:, :, 0], 1]
    suit_y = xyz[groups['helper-tights'][:, :, 0], 1]
    xyz[:, 1] -= suit_y.min()
    xyz *= 1.813 / (body_y.max() - suit_y.min())
    xyz[:, (0, 2)] *= -1
    xyz[:, 1] += .016
    # Athletic silhouette, slightly broader shoulders and narrower waist.
    xyz[:, 0] *= np.interp(xyz[:, 1], [0, .93, 1.09, 1.18, 1.45, 1.54, 1.69], [1, 1, .985, .99, 1.07, 1.075, 1.0])
    joints = {k: xyz[a].mean(0) for k, a in skel['joints'].items()}
    pivots = {k: joints[v['head']] for k, v in skel['bones'].items()}
    # Keep the ankles centred on the rest origin.
    offset = [0, 0, pivots['foot.R'][2]]
    xyz -= offset
    for p in {id(p): p for p in joints.values()}.values():
        p -= offset
    return xyz, uvs, groups, weights, skel, pivots, joints


if __name__ == '__main__':
    xyz, uvs, groups, weights, skel, pivots, joints = load_source()
    np.set_printoptions(precision=4, suppress=True)
    for k, p in sorted(pivots.items()):
        if not k.startswith(('special','face','lid','ear','muscle','toe','tongue','eye','jaw','breast','levator','orbicularis','oculi','temporalis','oris','metacarpal','risorius')) and not '.L' in k:
            print(k, skel['bones'][k]['parent'], p, '->', joints[skel['bones'][k]['tail']])
    f = groups['helper-tights']
    p, u = xyz[np.unique(f[:, :, 0])], uvs[np.unique(f[:, :, 1])]
    print('Suit positions', p.min(0), p.max(0))
    print('Suit uvs', u.min(0), u.max(0))
    from PIL import Image, ImageDraw
    im = Image.new('RGB', (760, 760), '#101010')
    draw = ImageDraw.Draw(im)
    for face in f:
        col = xyz[face[:, 0]].mean(0)
        col = np.clip(125 + col * [175, 120, 480] - [0, 110, 0], 0, 255).astype(int)
        draw.polygon(list(map(tuple, 7000 * (uvs[face[:, 1]]-u.min(0)) + 5)), tuple(col), '#303030')
    im.save(WORK / 'originalUV.png')
