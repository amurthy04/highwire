"""Fetch the public, reusable source data. Run from a scratch directory."""
from __future__ import annotations

import argparse
import csv
import gzip
import hashlib
import math
import time
from pathlib import Path

import orjson
import requests
import shapely as sh
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

STATES = ('new-york', 'new-jersey')
OSM_SNAPSHOT = '261216'
MS_MANIFEST = 'https://minedbuildings.z5.web.core.windows.net/global-buildings/dataset-links.csv'
WATER = 'https://osmdata.openstreetmap.de/download/water-polygons-split-4326.zip'
CITY = 'https://data.cityofnewyork.us/resource/'
session = requests.Session()
session.headers['User-Agent'] = 'NYNJ-open-world-geodata/1.0 (offline tiles for a browser game)'
session.mount('https://', HTTPAdapter(max_retries=Retry(
    total=4, connect=3, read=2, status=3, status_forcelist=(429, 500, 502, 503, 504), backoff_factor=5)))


def download(url, path, md5=None):
    path = Path(path)
    if not path.exists():
        print('Fetching', path, flush=True)
        part = path.with_suffix(path.suffix + '.part')
        with session.get(url, stream=True, timeout=(30, 240)) as r:
            r.raise_for_status()
            with open(part, 'wb') as f:
                for chunk in r.iter_content(512 * 1024):
                    f.write(chunk)
        part.replace(path)
    if md5:
        with open(path, 'rb') as f:
            if hashlib.file_digest(f, 'md5').hexdigest() != md5:
                raise ValueError(f'Geofabrik checksum did not match: {path}')
    return path


def fetch_osm(snapshot):
    for state in STATES:
        base = 'https://download.geofabrik.de/north-america/us/'
        download(base + state + '.poly', state + '.poly')
        name = state + '-' + snapshot + '.osm.pbf'
        url = base + state + '/' + name
        digest = download(url + '.md5', name + '.md5').read_text().split()[0]
        download(url, name, digest)


def bounds():
    pieces = []
    for state in STATES:
        path = download(f'https://download.geofabrik.de/north-america/us/{state}.poly', state + '.poly')
        coords = []
        for line in path.read_text().splitlines()[1:]:
            if line.strip() == 'END' and coords:
                pieces.append(sh.Polygon(coords))
                coords = []
            elif len(line.split()) == 2:
                coords.append([float(n) for n in line.split()])
    return sh.union_all(pieces)


def quad_box(key):
    # Microsoft's quadtree follows the Web Mercator / Bing tiling convention.
    x = y = 0
    for c in key:
        x = x * 2 + (int(c) & 1)
        y = y * 2 + (int(c) >> 1)
    scale = 2 ** len(key)
    def coord(i, j):
        return i * 360 / scale - 180, math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * j / scale))))
    return sh.box(*coord(x, y+1), *coord(x+1, y))


def fetch_ms(index):
    extent = bounds()
    download(MS_MANIFEST, index)
    tiles = [r for r in csv.DictReader(open(index, encoding='utf-8-sig'))
             if r['Location'] == 'UnitedStates' and quad_box(r['QuadKey']).intersects(extent)]
    Path('ms').mkdir(exist_ok=True)
    # Fetch dense metro areas first so they can be processed while the rest download.
    focus = sh.LineString([(-73.9857, 40.7484), (-74.656, 40.349)])
    for r in sorted(tiles, key=lambda t: quad_box(t['QuadKey']).distance(focus)):
        download(r['Url'], 'ms/' + r['QuadKey'] + '.jsonl.gz')


def fetch_city(dataset, fields, condition, path):
    # Keyset pagination avoids the offset drift of large, slowly changing tables.
    Path(path).mkdir(exist_ok=True)
    n, cursor = 0, 0
    limit = 30000
    while True:
        out = Path(path, f'{cursor:010d}.json.gz')
        if out.exists():
            rows = orjson.loads(gzip.open(out).read())
        else:
            params = {'$select': 'objectid,' + fields,
                      '$where': f'objectid > {cursor} AND ({condition})',
                      '$order': 'objectid ASC', '$limit': limit}
            r = session.get(CITY + dataset + '.json', params=params, timeout=(30, 160))
            r.raise_for_status()
            rows = r.json()
            out.with_suffix('.partial').write_bytes(gzip.compress(r.content, compresslevel=3))
            out.with_suffix('.partial').replace(out)
            time.sleep(1)
        n += len(rows)
        if rows:
            cursor = int(rows[-1]['objectid'])
        print(dataset, n, flush=True)
        if len(rows) < limit:
            return


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('sources', nargs='+', choices=['osm', 'ocean', 'ms', 'buildings', 'trees'])
    parser.add_argument('--snapshot', default=OSM_SNAPSHOT, help='Geofabrik YYMMDD or latest')
    parser.add_argument('--ms-index', default='mslinks.csv')
    for src in (args := parser.parse_args()).sources:
        if src == 'osm':
            fetch_osm(args.snapshot)
        elif src == 'ocean':
            download(WATER, 'water.zip')
        elif src == 'ms':
            fetch_ms(args.ms_index)
        elif src == 'buildings':
            fetch_city('5zhs-2jue', 'doitt_id,the_geom,height_roof,feature_code,construction_year,geom_source',
                       'feature_code IN (2100,5110,5100)', 'nyc')
        elif src == 'trees':
            fetch_city('hn5i-inap', 'geometry', "tpstructure='Full'", 'trees')
