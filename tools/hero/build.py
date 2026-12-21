"""Build the skinned, textured in-game GLB. Run from any directory."""
from pathlib import Path
import io
import json
import struct
import sys

import numpy as np
from PIL import Image
from geometry import Tailor, W, H
from textile import bake
from rig_source import PUBLIC, WORK


def pad(data, fill=b'\0'):
    return data+fill*((-len(data)) % 4)


class GLB:
    def __init__(self):
        self.bin = bytearray()
        self.doc = {
            'asset': {'version': '2.0', 'generator': 'Highwire suit workshop | CC0 hm08 tailoring base'},
            'scene': 0, 'scenes': [{'nodes': [0]}], 'buffers': [], 'bufferViews': [], 'accessors': [],
            'nodes': [{'name': 'SuitRoot', 'children': []}], 'meshes': [], 'skins': [], 'materials': [],
            'textures': [], 'images': [], 'extensionsUsed': ['EXT_texture_webp'], 'extensionsRequired': ['EXT_texture_webp']
        }

    def view(self, data):
        views = self.doc['bufferViews']
        views.append({'buffer': 0, 'byteOffset': len(self.bin), 'byteLength': len(data)})
        self.bin.extend(pad(data))
        return len(views)-1

    def accessor(self, values, kind, dtype, bounds=False, normalize=False):
        comp = {'<f4': 5126, '<u2': 5123, 'u1': 5121}[dtype]
        a = np.ascontiguousarray(values, dtype=dtype)
        item = {'bufferView': self.view(a.tobytes()), 'componentType': comp, 'count': len(a), 'type': kind}
        if bounds:
            item.update(min=a.min(0).tolist(), max=a.max(0).tolist())
        if normalize:
            item['normalized'] = True
        self.doc['accessors'].append(item)
        return len(self.doc['accessors'])-1

    def texture(self, image, name, quality):
        buf = io.BytesIO()
        image.save(buf, format='WEBP', quality=quality, method=5)
        data = buf.getvalue()
        print('  ', name, len(data), 'bytes')
        idx = len(self.doc['images'])
        self.doc['images'].append({'bufferView': self.view(data), 'mimeType': 'image/webp', 'name': name})
        self.doc['textures'].append({'extensions': {'EXT_texture_webp': {'source': idx}}})
        return {'index': idx}

    def add_suit(self, tailor, maps):
        nodes, lookup, ibm = self.doc['nodes'], {}, []
        for name, parent, p in tailor.bones:
            delta = p - tailor.pivot[parent] if parent else p
            node = {'name': name.replace('.', '_'), 'translation': delta.tolist()}
            parent_id = lookup[parent] if parent else 0
            index = len(nodes)
            lookup[name] = index
            nodes[parent_id].setdefault('children', []).append(index)
            nodes.append(node)
            matrix = np.eye(4)
            matrix[3, :3] = -p
            ibm.append(matrix)
        self.doc['skins'].append({'joints': list(lookup.values()), 'skeleton': lookup['pelvis'],
                                  'inverseBindMatrices': self.accessor(ibm, 'MAT4', '<f4')})
        color, normal, orm = maps
        texture = self.texture(color, 'Dyed textile', 94)
        normal_tex = self.texture(normal, 'Raised filament and fabric normals', 92)
        orm_tex = self.texture(orm, 'Roughness and metalness', 89)
        self.doc['materials'].append({
            'name': 'Spider suit',
            'pbrMetallicRoughness': {'baseColorTexture': texture, 'metallicRoughnessTexture': orm_tex},
            'normalTexture': normal_tex,
        })
        p, n, w, uv = (np.concatenate([getattr(part, key) for part in tailor.parts], axis=0)
                        for key in ['p', 'n', 'w', 'uv'])
        ind = []
        base = 0
        for part in tailor.parts:
            ind.append(part.f.ravel()+base)
            base += len(part.p)
        assert len(p)<65536
        # Drop unused influences before quantizing. Preserve a unit weight sum.
        joints = np.argsort(-w, axis=1)[:, :4]
        weights = np.take_along_axis(w, joints, axis=1)
        weights /= weights.sum(1, keepdims=True)
        quant = np.rint(weights*255).astype(int)
        quant[:, 0] += 255-quant.sum(1)
        assert quant.min() >= 0 and quant.max() <= 255
        assert np.isfinite(p).all() and np.isfinite(n).all()
        bad = np.linalg.norm(n, axis=1)<.5
        n[bad] = [0, 1, 0]
        # Four normalized bytes carry the difference between relaxed and
        # gathered normals and the signed displacement along the shell.
        gather = np.zeros((len(p),4))
        gather[:len(tailor.gather)]=tailor.gather/[1.55,1.55,1.55,1.]
        packed = np.clip(np.rint(128+127*gather),1,255)
        attributes = {
            '_GATHER': self.accessor(packed,'VEC4','u1',normalize=True),
            'POSITION': self.accessor(p, 'VEC3', '<f4', bounds=True),
            'NORMAL': self.accessor(n, 'VEC3', '<f4'),
            'TEXCOORD_0': self.accessor(uv/[W,H], 'VEC2', '<f4'),
            'JOINTS_0': self.accessor(joints, 'VEC4', 'u1'),
            'WEIGHTS_0': self.accessor(quant, 'VEC4', 'u1', normalize=True),
        }
        prim = {'attributes': attributes, 'material': 0, 'indices': self.accessor(np.concatenate(ind), 'SCALAR', '<u2')}
        self.doc['meshes'].append({'name': 'SpiderSuit', 'primitives': [prim]})
        nodes[0]['children'].append(len(nodes))
        nodes.append({'name': 'SpiderSuit', 'skin': 0, 'mesh': 0})

    def save(self, path):
        self.doc['buffers'] = [{'byteLength': len(self.bin)}]
        head = pad(json.dumps(self.doc, separators=(',', ':')).encode(), b' ')
        size = 28+len(head)+len(self.bin)
        blob = struct.pack('<4sIIII', b'glTF', 2, size, len(head), 0x4e4f534a)+head
        blob += struct.pack('<II', len(self.bin), 0x004e4942)+self.bin
        path.write_bytes(blob)
        print('Wrote', path, len(blob), 'bytes')


def build():
    tailor = Tailor().build()
    if '--reuse' in sys.argv:
        images = [Image.open(WORK/(k+'.png')) for k in ['color', 'normal', 'orm']]
    else:
        images = bake(tailor.parts)
    glb = GLB()
    glb.add_suit(tailor, images)
    PUBLIC.mkdir(exist_ok=True, parents=True)
    glb.save(PUBLIC/'suit.glb')


if __name__ == '__main__':
    build()
