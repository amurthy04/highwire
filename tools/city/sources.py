#!/usr/bin/env python3
"""Optional, offline Highwire architecture texture source fetcher.

Only run when rebuilding the atlases. The game never calls Poly Haven.
"""
from __future__ import annotations

from hashlib import md5, sha256
import json
from pathlib import Path
from subprocess import run

ROOT = Path(__file__).resolve().parents[2]
CACHE = ROOT / 'work' / 'city' / 'sources'
OUT = ROOT / 'public' / 'city'
LOCK = ROOT / 'tools' / 'city' / 'sources.json'
SOURCES = {
    'brick': 'brick_wall_001', 'brick2': 'brick_wall_10', 'brown': 'factory_brick',
    'white': 'white_bricks', 'stone': 'sandstone_blocks_05',
    'slab': 'concrete_tile_facade', 'cement': 'concrete_floor_worn_001',
    'cement2': 'rough_concrete', 'shingles': 'grey_roof_01', 'tar': 'tarred_gravel',
    'siding': 'weathered_plank_siding', 'metal': 'metal_plate_02',
    'roof': 'red_slate_roof_tiles_01',
    'stains': 'concrete_wall_003', 'cracks': 'worn_cracked_plaster',
    'oxide': 'rust_coarse_01', 'moss': 'concrete_moss',
}
INTERIORS = ['hotel_room', 'photo_studio_loft_hall', 'lythwood_lounge', 'poly_haven_studio',
             'newman_lobby', 'unfinished_office_night', 'warm_restaurant_night', 'reading_room']
EXTERIORS = ['modern_buildings', 'homecoming_center_rooftop', 'canary_wharf', 'sunset_jhbcentral']


def fetch(url, path, digest=None):
    if not path.exists():
        print('Fetching', url, flush=True)
        run(['curl', '--fail', '--silent', '--show-error', '--location',
             '--max-time', '60', '--retry', '2', '--user-agent', 'Highwire-Game/1.0',
             url, '-o', str(path)], check=True)
    data = path.read_bytes()
    if digest and md5(data).hexdigest() != digest:
        raise ValueError(f'Download checksum mismatch on {path}')
    return data


def download():
    CACHE.mkdir(parents=True, exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)
    records = json.loads(LOCK.read_text()) if LOCK.exists() else {}
    for name in [*SOURCES.values(), *INTERIORS, *EXTERIORS]:
        if name not in records:
            files = json.loads(fetch(f'https://api.polyhaven.com/files/{name}', CACHE / f'{name}.json'))
            data = json.loads(fetch(f'https://api.polyhaven.com/info/{name}', CACHE / f'{name}.info.json'))
            if name in INTERIORS:
                entry = files['hdri']['1k']['hdr']
            elif name in EXTERIORS:
                entry = files['hdri']['2k']['hdr']
            else:
                entry = files['Diffuse']['1k']['jpg']
            records[name] = {**entry, 'name': data['name'], 'authors': data['authors']}
        entry = records[name]
        ext = 'jpg' if name in SOURCES.values() else 'hdr'
        data = fetch(entry['url'], CACHE / f'{name}.{ext}', entry['md5'])
        check = sha256(data).hexdigest()
        if entry.get('sha256', check) != check:
            raise ValueError(f'Source changed on {name}')
        entry['sha256'] = check
        LOCK.write_text(json.dumps(records, ensure_ascii=False, indent=2)+'\n')


if __name__ == '__main__':
    download()
