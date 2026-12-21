"""Create the streamed, label-free atlas. See src/geo/map.ts for coordinates."""
from __future__ import annotations

import argparse
import math
import time
from collections import defaultdict
from pathlib import Path
from functools import lru_cache

import cv2
import pyogrio
import shapely as sh
import numpy as np

from build import DEFAULT_OUT, REGION, UINT, compressed, save
from wire import read_cells, region_index
from stage import project
from fetch import download

cv2.setNumThreads(1)
MIN = -524288
PIXELS = 512
BASE = 7
SHIFT = 4
AA = cv2.LINE_AA


def bgr(hex_):
    return tuple(bytes.fromhex(hex_)[::-1])


LAND, WATER, PARK = map(bgr, ('1c2b40', '0b1421', '203836'))
STREET, MAJOR, WALL = map(bgr, ('405573', '69859c', '475873'))
TOWER, SHADE, CASE = map(bgr, ('576e87', '121e2e', '182639'))
OUTSIDE = bgr('142232')
AREA_COLORS = [WATER, PARK, bgr('213b38'), bgr('203238'), bgr('38414a'), bgr('253143'), bgr('263449')]
ROAD_COLORS = [bgr('84a5bc'), MAJOR, MAJOR, bgr('5b7289'), bgr('506780'),
               STREET, bgr('354963'), bgr('35495b'), bgr('303e55')]



@lru_cache(maxsize=1)
def context():
    """Build a low-res coastline outside the playable dataset."""
    cache = Path('map-context.png')
    if cache.exists():
        return cv2.imread(str(cache), cv2.IMREAD_GRAYSCALE)
    raster = np.zeros((8192,8192), np.uint8)
    base = 'https://naturalearth.s3.amazonaws.com/10m_physical/'
    for suffix, fill in [('land', 1), ('lakes', 0), ('state', 2)]:
        if suffix == 'state':
            path = 'cb_2025_us_state_500k.zip'
            download('https://www2.census.gov/geo/tiger/GENZ2025/shp/' + path, path)
        else:
            path = f'ne_10m_{suffix}.zip'
            download(base + path, path)
        fields = ['STUSPS'] if suffix == 'state' else []
        _, _, raw, data = pyogrio.raw.read(path, columns=fields, bbox=(-81, 35, -67, 46))
        if fields:
            raw = raw[np.isin(data[0], ['NY','NJ'])]
        geoms = sh.transform(sh.from_wkb(raw), project)
        geoms = sh.clip_by_rect(geoms, MIN, MIN, -MIN, -MIN)
        for g in sh.get_parts(geoms):
            if g.geom_type != 'Polygon' or g.is_empty:
                continue
            points = [np.rint((sh.get_coordinates(ring)-MIN)/128).astype(np.int32)
                      for ring in sh.get_rings(g)]
            cv2.fillPoly(raster, points, fill)
    cv2.imwrite(str(cache), raster)
    return raster


def background(tx, tz, level, pixels=512):
    n = 8192 >> level
    atlas = context()[tz*n:(tz+1)*n,tx*n:(tx+1)*n]
    mapped = np.array([WATER, OUTSIDE, LAND], np.uint8)[atlas]
    return cv2.resize(mapped, (pixels,pixels), interpolation=cv2.INTER_AREA if n>pixels else cv2.INTER_LINEAR)


def high_level(gx, gz):
    # Level 10 shows individual properties at 2m/px. Keep the gigapixel
    # state-wide view light by preparing these insets around urban centres.
    x, z = (gx+.5)*REGION, (gz+.5)*REGION
    t = max(0., min(1., (x * -56860 + z * 44413) / (56860**2 + 44413**2)))
    route = math.hypot(x + t * 56860, z - t * 44413)
    manhattan = math.hypot((x*.875+z*.484)*1.8, x*.484-z*.875)
    campus = min(math.hypot(x+56860, z-44413), math.hypot(x+210524, z+189390))
    centres = [(-412923, -237557), (-306331, -267654), (-15760, 1120), (-13000, -23000),
               (18900, -211900), (-182000, -255000), (-36903, 153790), (-65000, 56600),
               (-94600, 90100), (-39700, 28100), (12000, -12500), (5600, 4200)]
    nearby = min(math.hypot(x-a, z-b) for a, b in centres)
    if route < 5300 or manhattan < 15700 or campus < 7200 or nearby < 5400:
        return 10
    if route < 10800 or manhattan < 26000 or campus < 12800 or nearby < 12400:
        return 9
    if route < 24000 or manhattan < 41000 or campus < 18000 or nearby < 18500:
        return 8
    return 7


def encode(path, image, quality=84):
    ok, arr = cv2.imencode('.webp', image, [cv2.IMWRITE_WEBP_QUALITY, quality])
    if not ok:
        raise ValueError('WebP encoder unavailable')
    save(path, arr.tobytes())


def poly(image, coords, holes, color, antialias):
    pieces = [coords] if holes is None else np.split(coords, holes)
    cv2.fillPoly(image, pieces, color, lineType=AA if antialias else cv2.LINE_8, shift=SHIFT)


def draw(src, flags, gx, gz, level):
    px = PIXELS << max(0, level - 8)
    # Level 7 renders one 512px source per region, followed by 2x reduction.
    image = np.full((px, px, 3), LAND, dtype=np.uint8)
    if (gx, gz) not in flags:
        return background(gx+128, gz+128, 8, px), []
    mask = flags[gx, gz]
    if mask == 4:
        image[:] = WATER
        return image, []
    origin = np.array([gx*REGION, gz*REGION])
    scale = px / REGION
    def points(coords):
        return np.rint((coords-origin)*(scale * (1 << SHIFT))).astype(np.int32)

    terrain, woods, water, towers, lots = [], [], [], [], []
    roads = defaultdict(list)
    arterials = []
    lod = 'd' if level >= 8 or not mask & 2 else 's'
    for tile in read_cells(src, gx, gz, lod):
        for kind, coords, holes in tile.areas:
            buf = water if kind == 0 else woods if kind in {1, 2} else terrain
            buf.append((points(coords), holes, AREA_COLORS[kind]))
        if level >= 9:
            for b in tile.buildings:
                geom = points(b.points)
                (towers if b.height > 35 else lots).append((geom, b.holes))
        for attrs, width, coords in tile.roads:
            kind = attrs & 15
            if kind >= 6 and level < 9:
                continue
            if kind == 7 and level < 10:
                continue
            if attrs & 64:
                continue
            ink = points(coords)
            weight = round(max(1., .85 * scale * width + (1.1 if kind <= 2 else .15)))
            roads[kind, weight].append(ink)
            if kind < 5:
                arterials.append((kind, coords))

    for coords, holes, color in terrain + woods + water:
        poly(image, coords, holes, color, False)
    for coords, holes in towers:
        poly(image, coords + np.array([24, 40], np.int32), holes, SHADE, False)
    for coords, holes in lots:
        poly(image, coords, holes, WALL, True)
    for coords, holes in towers:
        poly(image, coords, holes, TOWER, True)
    if level >= 9:
        for (k, width), paths in roads.items():
            if k <= 3:
                cv2.polylines(image, paths, False, CASE, width+2, lineType=AA, shift=SHIFT)
    for (k, width), paths in sorted(roads.items(), reverse=True):
        cv2.polylines(image, paths, False, ROAD_COLORS[k], width, lineType=AA, shift=SHIFT)
    return image, arterials


class Atlas:
    def __init__(self, src):
        self.src = src
        self.dest = src / 'map'
        self.flags = {(x,z):f for (x,z),f in region_index(src).items()
                      if -128 <= x < 128 and -128 <= z < 128}
        self.keys = set()
        for level in range(11):
            path = self.dest / str(level)
            path.mkdir(parents=True, exist_ok=True)
            for file in path.glob('*.webp'):
                x, z = map(int, file.stem.split('_'))
                self.keys.add((level, x, z))

    def save(self, key, img):
        level, x, z = key
        path = self.dest / str(level) / f'{x}_{z}.webp'
        encode(path, img, 90 if level < 8 else 84)
        self.keys.add(key)

    def index(self):
        data = b'HWM1' + b''.join(UINT.pack((l << 20) | (z << 10) | x) for l, x, z in sorted(self.keys))
        save(self.dest / 'index.bin', compressed(data))

    def detail(self, gx, gz):
        level = high_level(gx, gz)
        img, arterials = draw(self.src, self.flags, gx, gz, level)
        for current in range(level, 7, -1):
            slices = 1 << (current-8)
            if current != level:
                img = cv2.resize(img, (slices*512, slices*512), interpolation=cv2.INTER_AREA)
                scale = slices*512 / REGION
                roads = defaultdict(list)
                origin = np.array([gx*REGION, gz*REGION])
                for kind, coords in arterials:
                    if kind <= 3:
                        roads[kind].append(np.rint((coords-origin)*scale*16).astype(np.int32))
                for kind, paths in sorted(roads.items(), reverse=True):
                    cv2.polylines(img, paths, False, ROAD_COLORS[kind], 2 if kind <= 1 else 1, AA, SHIFT)
            for j in range(slices):
                for i in range(slices):
                    x, z = (gx+128)*slices+i, (gz+128)*slices+j
                    self.save((current, x, z), img[j*512:(j+1)*512, i*512:(i+1)*512])
        return cv2.resize(img, (256, 256), interpolation=cv2.INTER_AREA), arterials

    def district(self, tx, tz):
        atlas = np.full((512, 512, 3), OUTSIDE, dtype=np.uint8)
        groups = defaultdict(list)
        origin = np.array([tx, tz])*8192 + MIN
        for j in range(2):
            for i in range(2):
                gx, gz = tx*2+i-128, tz*2+j-128
                img, ways = self.detail(gx, gz)
                atlas[j*256:(j+1)*256, i*256:(i+1)*256] = img
                for k, xy in ways:
                    if k < 4:
                        groups[k].append(np.rint(xy-origin).astype(np.int32))
        for k, paths in sorted(groups.items(), reverse=True):
            cv2.polylines(atlas, paths, False, ROAD_COLORS[k], 1, AA, SHIFT)
        self.save((BASE, tx, tz), atlas)

    def overview(self):
        for level in range(6, -1, -1):
            keys = {(x//2, z//2) for l, x, z in self.keys if l == level+1}
            if level <= 4:
                keys = {(i, j) for i in range(1 << level) for j in range(1 << level)}
            for x, z in keys:
                atlas = background(x, z, level)
                for i in range(2):
                    for j in range(2):
                        k = level+1, 2*x+i, 2*z+j
                        if k not in self.keys:
                            continue
                        image = cv2.imread(str(self.dest / str(level+1) / f'{2*x+i}_{2*z+j}.webp'))
                        small = cv2.resize(image, (256,256), interpolation=cv2.INTER_AREA)
                        # Retain interstate corridors across wide zoom ranges.
                        maxima = image.reshape((256,2,256,2,3)).max(axis=(1,3))
                        high = maxima[:, :, 2] > 83
                        small[high] = cv2.addWeighted(small, .47, maxima, .53, 0)[high]
                        atlas[j*256:(j+1)*256, i*256:(i+1)*256] = small
                self.save((level,x,z), atlas)
        self.index()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', default=DEFAULT_OUT, type=Path)
    parser.add_argument('--district', action='append')
    parser.add_argument('--limit', type=int)
    parser.add_argument('--overview', action='store_true')
    parser.add_argument('--rebuild', action='store_true')
    parser.add_argument('--complete-only', action='store_true')
    args = parser.parse_args()
    atlas = Atlas(args.out)
    tiles = {((gx+128)//2,(gz+128)//2) for gx,gz in atlas.flags}
    if args.complete_only:
        tiles = {(i,j) for i,j in tiles if all((2*i-128+a,2*j-128+b) in atlas.flags
                                               for a in range(2) for b in range(2))}
    if args.district:
        tiles = {tuple(map(int, d.split(','))) for d in args.district}
    elif not args.rebuild:
        tiles -= {(x,z) for l,x,z in atlas.keys if l==BASE}
    start = time.monotonic()
    tiles = sorted(tiles, key=lambda p: (math.hypot(p[0]-63.5,p[1]-63.5), p))[:args.limit]
    print(len(tiles), 'districts', flush=True)
    for n, (x,z) in enumerate(tiles):
        atlas.district(x,z)
        if n<10 or n%50==49:
            atlas.index()
            print(n+1, x,z,len(atlas.keys), 'tiles', round(time.monotonic()-start,1), 's',flush=True)
    atlas.index()
    if args.overview:
        atlas.overview()
