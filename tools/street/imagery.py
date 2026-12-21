"""Bake the game's georeferenced ground layer from public-domain USGS NAIP.

Run with Python 3.10+, Pillow. Source cache lives in work/street, outside the
distributed game. This is deliberately serial, rate limited, and resumable.
Use --plan to inspect request count and geographic scale without requesting
imagery. Use --fetch for a new source bake. --encode writes the game atlas.
"""
import argparse, io, math, struct, time, zipfile, urllib.parse, urllib.request, urllib.error
from pathlib import Path
from PIL import Image, ImageDraw, ImageStat

ROOT = Path(__file__).resolve().parents[2]
WORK = ROOT / 'work/street'
OUT = ROOT / 'public/street/air'
SERVER = 'https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer/exportImage'
STATES = 'https://www2.census.gov/geo/tiger/GENZ2024/shp/cb_2024_us_state_5m.zip'
SERVICE_BLOCK = 2048  # pixels. Four 1024px game tiles per request.
MAX_WAIT = 120
TIERS = [('metro', 2), ('state', 16)]  # metres per pixel
WORK.mkdir(exist_ok=True, parents=True)


def request(url, path):
    if path.is_file():
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    req = urllib.request.Request(url, headers={'User-Agent': 'Highwire ground imagery offline bake 1.0'})
    for trial in range(3):
        try:
            with urllib.request.urlopen(req, timeout=MAX_WAIT) as response:
                blob = response.read()
            if path.suffix == '.jpg':
                im = Image.open(io.BytesIO(blob))
                if im.size != (SERVICE_BLOCK, SERVICE_BLOCK):
                    raise ValueError('Unexpected response dimensions ' + repr(im.size))
                im.verify()
            path.write_bytes(blob)
            return
        except urllib.error.HTTPError as exc:
            print('HTTP',exc.code,path.name,exc.read(220),flush=True)
            if exc.code == 429:
                time.sleep(max(60, int(exc.headers.get('Retry-After', '60'))))
            elif exc.code in (404, 502, 503, 504, 500):
                time.sleep(5 * (2 ** trial))
            else:
                raise
        except (TimeoutError, urllib.error.URLError, OSError, ValueError) as exc:
            print('Temporary failure, retrying', str(exc)[:160], flush=True)
            time.sleep(8 * (2 ** trial))
    raise RuntimeError(f'Could not retrieve {path.name}')


def project(lon, lat):
    return (lon + 73.9857) * 84400, (40.7484 - lat) * 111111


def state_rings():
    """Read FIPS codes and polygon rings from the small Census boundary file."""
    src = WORK / 'sources/states.zip'
    request(STATES, src)
    with zipfile.ZipFile(src) as z:
        stem = 'cb_2024_us_state_5m'
        dbf = z.read(stem + '.dbf')
        shp = z.read(stem + '.shp')
    records, start, length = struct.unpack_from('<IHH', dbf, 4)
    ofs = 100
    for i in range(records):
        fp = dbf[start + length * i + 1:start + length * i + 3]
        nbytes = struct.unpack_from('>I', shp, ofs + 4)[0] * 2
        ofs += 8
        if fp in {b'34', b'36'}:  # NJ, NY
            geom_type = struct.unpack_from('<I', shp, ofs)[0]
            assert geom_type == 5
            nr, n = struct.unpack_from('<II', shp, ofs + 36)
            ends = [*struct.unpack_from(f'<{nr}I', shp, ofs + 44), n]
            data = ofs + 44 + nr * 4
            xy = [project(lon, lat) for lon, lat in struct.iter_unpack('<dd', shp[data:data + n * 16])]
            for a,b in zip(ends,ends[1:]):
                yield xy[a:b]
        ofs += nbytes


def tiles(tier, mpp):
    # Paint intended coverage at 256 m/px precision and collect intersecting cells.
    mask = Image.new('L', (3840, 4096))
    draw = ImageDraw.Draw(mask)
    def pixel(p):
        return round(p[0] / 256) + 2560, round(p[1] / 256) + 2560
    if tier == 'state':
        for ring in state_rings():
            points = list(map(pixel, ring))
            draw.polygon(points, 255)
            draw.line(points, 255, 35, joint='curve')  # modest border bleed
    else:
        def corridor(halfwidth_km, coords):
            px = [pixel(project(*p)) for p in coords]
            radius = round(halfwidth_km * 1000 / 256)
            draw.line(px, 255, radius * 2, joint='curve')
            for x,y in px:
                draw.ellipse((x-radius,y-radius,x+radius,y+radius),255)
        corridor(5, [(-73.942,40.852),(-73.982,40.76),(-74.013,40.705)])
        corridor(4, [(-73.985,40.710),(-73.97,40.676)])
        corridor(4, [(-74.04,40.755),(-74.066,40.722),(-74.17,40.735)])
        corridor(2.6, [(-74.17,40.735),(-74.192,40.663),(-74.297,40.57),
                       (-74.445,40.495),(-74.545,40.410),(-74.658,40.351)])
        corridor(4, [(-74.658,40.351),(-74.64,40.345)])
    stride = 1024 * mpp // 256
    x0,y0,x1,y1 = mask.getbbox()
    cells = []
    for x in range(x0 // stride, math.ceil(x1 / stride)):
        for y in range(y0 // stride, math.ceil(y1 / stride)):
            if mask.crop((x*stride, y*stride, (x+1)*stride, (y+1)*stride)).getbbox():
                cells.append((x - 2560 // stride, y - 2560 // stride))
    return sorted(cells, key=lambda p: (p[0]**2 + p[1]**2, p))


def service_request(bx, bz, mpp, path):
    if path.is_file():
        return
    span = SERVICE_BLOCK * mpp
    bbox = (bx * span / 84400 - 73.9857,
            40.7484 - (bz + 1) * span / 111111,
            (bx + 1) * span / 84400 - 73.9857,
            40.7484 - bz * span / 111111)
    params = dict(f='image', bbox=','.join(f'{x:.10f}' for x in bbox), bboxSR=4326,
                  imageSR=4326, size=f'{SERVICE_BLOCK},{SERVICE_BLOCK}',format='jpg',
                  compressionQuality=85, adjustAspectRatio='false')
    # One queue, no concurrent requests, with a gap between each request.
    time.sleep(1.5)
    request(SERVER + '?' + urllib.parse.urlencode(params), path)


def run(args):
    for tier,mpp in TIERS:
        if args.tier and args.tier != tier:
            continue
        cells = tiles(tier, mpp)
        groups = {}
        for x,z in cells:
            groups.setdefault((x//2, z//2), []).append((x,z))
        total = 0
        failures = []
        print(f'{tier} {mpp}m/px: {len(cells)} tiles, {len(cells)*(1024*mpp)**2//1_000_000} km² incl. margin, {len(groups)} requests',flush=True)
        if not (args.fetch or args.encode):
            continue
        for i,((bx,bz),items) in enumerate(groups.items()):
            if args.limit and i >= args.limit:
                break
            source = WORK / 'naip' / tier / f'{bx}_{bz}.jpg'
            if args.fetch:
                try:
                    service_request(bx,bz,mpp,source)
                except RuntimeError as exc:
                    print(exc, flush=True)
                    failures.append((bx,bz))
                    if len(failures) > 3:
                        raise
                    continue
            if args.encode and source.is_file():
                (OUT / tier).mkdir(parents=True, exist_ok=True)
                im = Image.open(source)
                for x,z in items:
                    ox,oy = (x%2)*1024, (z%2)*1024
                    sub = im.crop((ox, oy, ox+1024, oy+1024))
                    # Skip empty all-black areas (e.g., open ocean outside cover).
                    if sum(ImageStat.Stat(sub.resize((32,32))).mean) < 2:
                        continue
                    dst = OUT / tier / f'{x}_{z}.webp'
                    if args.reencode or not dst.is_file():
                        sub.save(dst, quality=(args.metro_quality if tier == 'metro' else args.state_quality), method=4)
                    total += dst.stat().st_size
            print(f'  {i+1:3}/{len(groups)} {tier:6} {bx:4} {bz:4}   {total/1_000_000:.1f} MB', flush=True)
        if failures:
            print('Missing blocks',tier,failures, flush=True)
    if args.encode:
        text = ['// Generated by tools/street/imagery.py. Tile ids are tx_tz.']
        for tier,_ in TIERS:
            names = sorted(p.stem for p in (OUT / tier).glob('*.webp'))
            text.append(f"export const {tier}ImageTiles = new Set('{' '.join(names)}'.split(' ').filter(Boolean))")
        (ROOT / 'src/street/imageTiles.ts').write_text('\n'.join(text)+'\n')


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('--plan',action='store_true')
    p.add_argument('--fetch',action='store_true')
    p.add_argument('--encode',action='store_true')
    p.add_argument('--reencode',action='store_true')
    p.add_argument('--tier',choices=[t[0] for t in TIERS])
    p.add_argument('--metro-quality',type=int,default=66)
    p.add_argument('--state-quality',type=int,default=53)
    p.add_argument('--limit',type=int,default=0)
    run(p.parse_args())
