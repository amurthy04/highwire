#!/usr/bin/env python3
"""Bake CC0 HDR panoramas onto a parallax room atlas and reflection strips."""
from __future__ import annotations

import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import map_coordinates

from sources import CACHE, OUT, INTERIORS, EXTERIORS


def radiance(path):
    """Read modern run-length encoded Radiance RGBE pixels."""
    with path.open('rb') as f:
        while (line := f.readline()):
            if line.startswith(b'-Y '):
                break
        _, h, _, w = line.split()
        h, w = int(h), int(w)
        rgbe = np.empty((h, 4, w), dtype=np.uint8)
        for row in range(h):
            assert f.read(4) == bytes((2, 2, w >> 8, w & 255))
            for channel in range(4):
                i = 0
                while i < w:
                    n = f.read(1)[0]
                    if n > 128:
                        n -= 128
                        rgbe[row, channel, i:i+n] = f.read(1)[0]
                    else:
                        rgbe[row, channel, i:i+n] = np.frombuffer(f.read(n), np.uint8)
                    i += n
    pixels = rgbe.transpose(0, 2, 1).astype('f')
    return pixels[:, :, :3] * np.exp2(pixels[:, :, 3:] - 136)


def tonemap(image):
    # Film-like shoulder. Rebalance the exposure between different authors.
    m = np.quantile(image, 0.65)
    rgb = image * 0.3 / max(0.000001, m)
    return np.uint8(np.clip((rgb / (rgb + 1)) ** (1/2.2) * 255., 0, 255))


def project(image, yaw, size=512):
    """Store a room's 5 faces in one square. The shader projects an interior
    hit to the centre panel, or one of the four trapezoids around it.
    """
    g = np.linspace(-1, 1, size, dtype='f')
    x, y = np.meshgrid(g, -g)
    z = (1 - np.maximum(0.48, np.maximum(abs(x), abs(y)))) / 0.52
    x, y = x / (1 - 0.52 * z), y / (1 - 0.52 * z)
    z = 2.4 * (z - 0.5)
    u = yaw + np.arctan2(x, z) / (2 * np.pi)
    v = 0.5 - np.arctan2(y, np.sqrt(x*x + z*z)) / np.pi
    h, w, _ = image.shape
    return np.stack([map_coordinates(image[:, :, c], (v*h, u*w), order=1, mode='grid-wrap')
                     for c in range(3)], axis=-1)


def main(inspect=False):
    sheet = Image.new('RGB', (4*360, 3*200))
    rooms = Image.new('RGB', (2048, 1024))
    sky = Image.new('RGB', (2048, 1024*2))
    for i, src in enumerate(INTERIORS + EXTERIORS):
        img = tonemap(radiance(CACHE / f'{src}.hdr'))
        view = Image.fromarray(img)
        x, y = i%4*360, i//4*200
        sheet.paste(view.resize((360, 180)), (x, y))
        ImageDraw.Draw(sheet).text((x, y + 182), src)
        if i < 8:
            yaw = [0.84, 0.45, 0.10, 0.84, 0.74, 0.30, 0.64, 0.72][i]
            rooms.paste(Image.fromarray(project(img, yaw)), (i%4*512, i//4*512))
        if i in (10,11):
            sky.paste(view, (0, (i-10)*1024))
    sheet.save(CACHE.parent / 'panoramas.jpg', quality=92)
    rooms.save(OUT / 'rooms.webp', quality=89, method=5)
    sky.save(OUT / 'reflection.webp', quality=90, method=5)


if __name__ == '__main__':
    main()
