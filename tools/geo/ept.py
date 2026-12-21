"""Read sparse Entwine Point Tiles from USGS 3DEP's public LiDAR bucket.

Only octree nodes overlapping the requested urban windows are read. Heights
are stored in a local, regular 1 m surface/ground grid for offline fitting.
No original LiDAR files or imagery are served to players.
"""
from __future__ import annotations

import argparse
import collections
import concurrent.futures
import io
import json
import math
import time
from pathlib import Path

import laspy
import numpy as np
import requests
from requests.adapters import HTTPAdapter
from urllib3.util import Retry

from stage import OFFSET, SCALE

ROOT = 'https://s3-us-west-2.amazonaws.com/usgs-lidar-public/'
WORK = Path('lidar')
DE = 'USGS_LPC_DE_DelawareValley_HD_2015_LAS_2017'
NJ = 'USGS_Lidar_Point_Cloud_NJ_SdL5_2014_LAS_2015'
CNY = 'NY_FEMAR2_Central_3_2018'
# Survey identifier, center longitude and latitude, width, depth, target spacing.
WINDOWS = {
    'princeton': (DE, -74.659, 40.348, 4096, 3584, 1.0),
    'cornell': ('NY_FingerLakes_1_2020', -76.486, 42.447, 4608, 3584, 1.1),
    'jersey': (NJ, -74.045, 40.733, 4608, 7680, 1.7),
    'newark': (NJ, -74.173, 40.738, 5632, 5632, 1.7),
    'newbrunswick': ('NJ_NW6Co_2017', -74.449, 40.496, 4608, 4096, 1.7),
    'trenton': (DE, -74.756, 40.225, 4608, 4096, 1.8),
    'buffalo': ('NY_3County_2019', -78.87, 42.886, 5632, 5632, 1.8),
    'rochester': (CNY, -77.609, 43.154, 5120, 4608, 1.8),
    'syracuse': (CNY, -76.145, 43.046, 4608, 4608, 1.8),
    'albany': ('NY_FEMAR2_Central_4_2018', -73.760, 42.655, 4608, 4608, 1.8),
    'atlantic': ('NJ_SouthernNJ_2018', -74.430, 39.364, 6144, 3584, 1.8),
    'camden': (DE, -75.106, 39.939, 4096, 4096, 1.8),
}
WEB = 6378137.
session = requests.Session()
session.headers['User-Agent'] = 'NYNJ-open-world-geodata/1.0 (offline terrain processing)'
session.mount('https://', HTTPAdapter(max_retries=Retry(total=4, status_forcelist=(429, 500, 502, 503, 504),
                                                       backoff_factor=2)))


def get(url):
    r = session.get(url, timeout=(20, 90))
    r.raise_for_status()
    return r.content


def meta(project, path):
    dest = WORK / (project + '-' + path.split('/')[-1])
    if not dest.exists():
        dest.write_bytes(get(ROOT + project + '/' + path))
    return json.loads(dest.read_bytes())


def to_merc(x, z):
    lon, lat = (x, z) / SCALE + OFFSET
    return math.radians(lon) * WEB, math.asinh(math.tan(math.radians(lat))) * WEB


def from_merc(x, y):
    return ((np.degrees(x / WEB) - OFFSET[0]) * SCALE[0],
            (np.degrees(np.arctan(np.sinh(y / WEB))) - OFFSET[1]) * SCALE[1])


def entries(project, frame, depth_max):
    info = meta(project, 'ept.json')
    x0, y0, z0, x1, y1, z1 = info['bounds']
    side = x1 - x0
    domain = [*to_merc(frame[0], frame[3]), *to_merc(frame[2], frame[1])]
    queue = ['0-0-0-0']
    found = {}
    while queue:
        node = queue.pop()
        h = meta(project, f'ept-hierarchy/{node}.json')
        for key, n in h.items():
            d, x, y, z = map(int, key.split('-'))
            edge = side / (2**d)
            if d > depth_max:
                continue
            if (x0 + edge*x > domain[2] or y0 + edge*y > domain[3] or
                x0 + edge*(x+1) < domain[0] or y0 + edge*(y+1) < domain[1] or
                z0 + edge*z > 1200 or z0 + edge*(z+1) < -100):
                continue
            if n < 0 and key != node:
                queue.append(key)
            elif n > 0:
                found[key] = n
    return found


class Surface:
    def __init__(self, name, project, lon, lat, width, depth, spacing):
        self.name = name
        self.project = project
        info = meta(project, 'ept.json')
        if str(info['srs']['horizontal']) != '3857':
            raise ValueError('Unexpected EPT spatial reference')
        cx, cz = ((lon, lat) - OFFSET) * SCALE
        self.x = round((cx - width/2) / 512) * 512
        self.z = round((cz - depth/2) / 512) * 512
        self.width = width
        self.depth = depth
        span = info['span']
        step = (info['bounds'][3] - info['bounds'][0]) * math.cos(math.radians(lat)) / span
        level = round(math.log2(step / spacing))
        self.frame = (self.x, self.z, self.x + width, self.z + depth)
        self.keys = entries(project, self.frame, level)
        print(name, self.frame, 'depth', level, round(step / 2**level, 2), 'm step',
              len(self.keys), 'nodes', sum(self.keys.values()), 'raw points', flush=True)

    def read(self, key):
        raw = get(ROOT + self.project + '/ept-data/' + key + '.laz')
        points = laspy.read(io.BytesIO(raw), laz_backend=laspy.LazBackend.Lazrs)
        if len(points) != self.keys[key]:
            raise ValueError('Unexpected point count for ' + key)
        x, z = from_merc(np.asarray(points.x), np.asarray(points.y))
        cols, rows = np.floor(x - self.x).astype(int), np.floor(z - self.z).astype(int)
        cls = np.asarray(points.classification)
        h = np.asarray(points.z)
        select = ((cols >= 0) & (cols < self.width) & (rows >= 0) & (rows < self.depth) &
                  (h > -25) & (h < 1300) & (cls != 7) & (cls != 18))
        return (rows[select], cols[select], np.rint(h[select]*10).astype(np.int16),
                cls[select], len(raw))

    def build(self, workers=2):
        path = WORK / f'{self.name}.npz'
        if path.exists():
            return
        checkpoint = WORK / f'{self.name}.checkpoint.npz'
        top = np.full((self.depth, self.width), -32768, dtype=np.int16)
        earth = np.full_like(top, -32768)
        count = 0
        nbytes = 0
        classes = collections.Counter()
        next_key = 0
        if checkpoint.exists():
            with np.load(checkpoint) as state:
                if state['top'].shape == top.shape and int(state['keys']) == len(self.keys):
                    next_key = int(state['next'])
                    top = state['top']
                    earth = state['ground']
                    count = int(state['count'])
                    print('Resuming', self.name, 'at node', next_key, flush=True)
        start = time.monotonic()
        def record(next_node):
            temp = checkpoint.with_suffix('.temp.npz')
            np.savez(temp, top=top, ground=earth, count=count, next=next_node, keys=len(keys))
            temp.replace(checkpoint)
        # Two concurrent streams keep memory and request rates bounded.
        with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
            keys = sorted(self.keys, key=lambda t: tuple(map(int, t.split('-'))))
            try:
                for i in range(next_key, len(keys), 8):
                    for rows, cols, h, cls, size in pool.map(self.read, keys[i:i+8]):
                        count += len(rows)
                        nbytes += size
                        cats, ns = np.unique(cls, return_counts=True)
                        classes.update(dict(zip(cats.tolist(), ns.tolist())))
                        np.maximum.at(top, (rows, cols), h)
                        ground = cls == 2
                        np.maximum.at(earth, (rows[ground], cols[ground]), h[ground])
                        next_key += 1
                        if next_key % 200 == 0:
                            record(next_key)
                        if next_key % 40 == 0:
                            print(self.name, next_key, '/', len(keys), count, 'usable points', round(nbytes/1e6), 'MB',
                                  round(time.monotonic()-start), 's', flush=True)
            except (Exception, KeyboardInterrupt):
                if next_key:
                    record(next_key)
                raise
        print(self.name, count, 'inside frame, classes', classes,
              'ground p5/p50/p95', np.percentile(earth[earth != -32768], [5, 50, 95]) / 10, flush=True)
        np.savez_compressed(path, top=top, ground=earth, x=self.x, z=self.z,
                            n=count, keys=len(keys), source=self.project)
        checkpoint.unlink(missing_ok=True)


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('sites', nargs='+')
    p.add_argument('--stats', action='store_true')
    p.add_argument('--workers', type=int, choices=[1,2], default=2)
    args = p.parse_args()
    WORK.mkdir(exist_ok=True)
    for name in WINDOWS if args.sites == ['all'] else args.sites:
        cloud = Surface(name, *WINDOWS[name])
        if not args.stats:
            cloud.build(args.workers)
