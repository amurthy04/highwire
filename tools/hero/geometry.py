"""Tailoring, topology, and helmet shell generation in metres."""
from dataclasses import dataclass
from math import pi

import numpy as np
from scipy.interpolate import CubicSpline
from scipy.spatial import cKDTree

from rig_source import load_source
from folds import gathers

W, H = 2560, 2048
SUIT, GLOVE, MASK, SOLE, FRAME, LENS = range(6)


def clamp(x):
    return np.clip(x, 0, 1)


def smooth(a, b, x):
    t = clamp((x - a) / (b - a))
    return t*t*(3 - 2*t)


def unit(p):
    return p / np.maximum(1e-14, np.linalg.norm(p, axis=-1, keepdims=True))


def normals(p, f):
    a, b, c = p[f[:, 0]], p[f[:, 1]], p[f[:, 2]]
    fn = np.cross(b-a, c-a)
    n = np.zeros_like(p)
    for i in range(f.shape[1]):
        np.add.at(n, f[:, i], fn)
    return unit(n)


def smooth_neighbours(p, f):
    a, b = f.ravel(), np.roll(f, 1, axis=1).ravel()
    sum_p = np.zeros_like(p)
    count = np.zeros(len(p))
    for aa, bb in [(a, b), (b, a)]:
        np.add.at(sum_p, aa, p[bb])
        np.add.at(count, aa, 1)
    return sum_p / np.maximum(count[:, None], 1)


def cut_edges(f):
    a = np.sort(np.stack([f.ravel(), np.roll(f, 1, axis=1).ravel()], axis=1), axis=1)
    e, counts = np.unique(a, axis=0, return_counts=True)
    return e[counts == 1]


def refine(vertices, faces, flatten=False):
    """One Catmull-Clark step. UV chart borders can stay piecewise linear."""
    nv, nf = len(vertices), len(faces)
    nxt = np.roll(faces, -1, axis=1)
    edges = np.sort(np.stack([faces.ravel(), nxt.ravel()], axis=1), axis=1)
    ed, idx, counts = np.unique(edges, axis=0, return_inverse=True, return_counts=True)
    idx = idx.reshape((nf, 4))
    center = vertices[faces].mean(1)
    mid = vertices[ed].mean(1)
    v, e = vertices.copy(), mid.copy()
    if not flatten:
        v_face = np.zeros_like(vertices)
        v_edge = np.zeros_like(vertices)
        e_face = np.zeros_like(mid)
        np.add.at(e_face, idx.ravel(), np.repeat(center, 4, axis=0))
        np.add.at(v_face, faces.ravel(), np.repeat(center, 4, axis=0))
        np.add.at(v_edge, ed.ravel(), np.repeat(mid, 2, axis=0))
        n = np.maximum(1, np.bincount(faces.ravel(), minlength=nv)[:, None])
        v = ((v_face + 2*v_edge) / n + (n-3)*vertices) / n
        border = ed[counts == 1]
        bd = np.unique(border)
        v[bd] = .75 * vertices[bd]
        np.add.at(v, border.ravel(), .125*vertices[border[:, ::-1].ravel()])
        e[counts == 2] = .5*mid[counts == 2] + .25*e_face[counts == 2]
    sub = np.stack([faces, nv + idx, np.repeat((nv + len(ed) + np.arange(nf))[:, None], 4, axis=1),
                    nv + np.roll(idx, 1, axis=1)], axis=2)
    return np.concatenate([v, e, center]), sub.reshape(-1, 4)


def remap(faces, attrs):
    src, idx = np.unique(faces, return_inverse=True)
    return attrs[src], idx.reshape(faces.shape)


def quad_tri(f):
    return f[:, [0, 1, 2, 0, 2, 3]].reshape(-1, 3)


@dataclass
class Part:
    name: str
    tag: int
    p: np.ndarray
    n: np.ndarray
    w: np.ndarray
    uv: np.ndarray
    f: np.ndarray

    @classmethod
    def split(cls, name, tag, p, n, w, uv, f, ft):
        indices = np.stack([f.ravel(), ft.ravel()], axis=1)
        lut, idx = np.unique(indices, axis=0, return_inverse=True)
        v, t = lut.T
        return cls(name, tag, p[v], n[v], w[v], uv[t], quad_tri(idx.reshape(f.shape)))

    @classmethod
    def grid(cls, name, tag, p, w, uv, reverse=False):
        h, width = p.shape[:2]
        p, w, uv = p.reshape(-1, 3), w.reshape(h*width, -1), uv.reshape(-1, 2)
        low = np.arange(h * width).reshape(h, width)[:-1, :-1]
        f = np.stack([low, low+1, low+width+1, low+width], axis=2).reshape(-1, 4)
        if reverse:
            f = f[:, ::-1]
        f = quad_tri(f)
        n = normals(p, f)
        # Average normals at duplicated azimuth UV seams.
        n1, n2 = n[::width], n[width-1::width]
        a = unit(n1+n2)
        n1[:] = a
        n2[:] = a
        if np.max(np.ptp(p[-width:], axis=0))<1e-6:
            n[-width:] = unit(n[-width:].mean(0))
        if np.max(np.ptp(p[:width], axis=0))<1e-6:
            n[:width] = unit(n[:width].mean(0))
        return cls(name, tag, p, n, w, uv, f)


class Tailor:
    def __init__(self):
        xyz, uvs, groups, weights, skel, pivots, _ = load_source()
        self.parts: list[Part] = []
        # A continuous spine and each finger knuckle are independently animatable.
        # Unused helper, face, metacarpal and toe weights collapse onto nearby bones.
        self.bones = []

        def bone(name, parent=None, source=None, pos=None):
            pivot = pos if pos is not None else pivots[source or name]
            self.bones.append((name, parent, pivot))
        bone('pelvis', source='spine05')
        parent = 'pelvis'
        for name in ('spine04', 'spine03', 'spine02', 'spine01', 'neck01', 'neck02', 'neck03', 'head'):
            bone(name, parent)
            parent = name
        for side in ('L', 'R'):
            s = '.'+side
            bone('upperleg'+s, 'pelvis', 'upperleg01'+s)
            bone('lowerleg'+s, 'upperleg'+s, 'lowerleg01'+s)
            bone('foot'+s, 'lowerleg'+s)
            bone('toe'+s, 'foot'+s, pos=pivots['foot'+s]+[0, -.055, -.132])
            bone('clavicle'+s, 'spine01')
            bone('upperarm'+s, 'clavicle'+s, 'upperarm01'+s)
            bone('lowerarm'+s, 'upperarm'+s, 'lowerarm01'+s)
            bone('twist'+s, 'lowerarm'+s, 'lowerarm02'+s)
            bone('wrist'+s, 'twist'+s)
            for finger in range(1, 6):
                parent = 'wrist'+s
                for joint in range(1, 4):
                    name = f'finger{finger}-{joint}{s}'
                    bone(name, parent)
                    parent = name
        self.idx = {name: i for i, (name, _, _) in enumerate(self.bones)}
        self.pivot = {name: p for name, _, p in self.bones}
        mapped = np.zeros((len(xyz), len(self.bones)))
        for name, entries in weights.items():
            k = name
            suffix = name[-2:]
            if name.startswith('upperleg'): k = 'upperleg'+suffix
            if name.startswith('lowerleg'): k = 'lowerleg'+suffix
            if name.startswith('upperarm'): k = 'upperarm'+suffix
            if name.startswith('lowerarm01'): k = 'lowerarm'+suffix
            if name.startswith('lowerarm02'): k = 'twist'+suffix
            if name.startswith('shoulder'): k = 'clavicle'+suffix
            if name.startswith('pelvis') or name in ('root', 'spine05'): k = 'pelvis'
            if name.startswith('breast'): k = 'spine01'
            if name.startswith('metacarpal'): k = 'wrist'+suffix
            if name.startswith('toe'): k = 'toe'+suffix
            if name == 'jaw': k = 'neck02'
            if k in self.idx:
                vi, amount = np.array(entries).T
                mapped[vi.astype(int), self.idx[k]] += amount
        mapped /= np.maximum(1e-9, mapped.sum(1, keepdims=True))
        self.skin = np.concatenate([xyz, mapped], axis=1)
        self.uvs, self.groups = uvs, groups

    def weight(self, name):
        a = np.zeros(len(self.bones))
        a[self.idx[name]] = 1
        return a

    def body(self):
        data = self.groups['helper-tights']
        v, f = remap(data[:, :, 0], self.skin)
        uv, ft = remap(data[:, :, 1], self.uvs)
        for _ in range(2):
            v, f = refine(v, f)
            uv, ft = refine(uv, ft, flatten=True)
        p, w = v[:, :3], v[:, 3:]
        # Keep the spinal and forearm volumes. The cloth only softens the
        # sharper bony protrusions and forms a few tension ridges at joints.
        n = normals(p, quad_tri(f))
        x, y, z = p.T
        x = abs(x)
        scale = np.interp(y, [0, .10, .20, .44, .56, .77, .98, 1.02, 1.12, 1.25, 1.43, 1.51, 1.60],
                          [.004, .0035, .002, .002, .0025, .003, .0015, 0, -.002, .001, .0045, .004, 0])
        # Model the anatomical landmarks that remain visible through a
        # stretched woven shell. The soft volumes taper into one another.
        def bulge(a, b, ma, mb, ra, rb):
            return np.exp(-((a-ma)/ra)**2-((b-mb)/rb)**2)
        front = smooth(.017, -.066, z)*smooth(.227, .187, x)
        rear = smooth(-.009, .051, z)*smooth(.245, .19, x)
        center = np.exp(-(x/.016)**2)
        chest = .017*bulge(x, y, .097, 1.385+.037*x, .078, .064)
        chest += .007*bulge(x, y, .133, 1.424, .075, .056)
        chest -= .006*bulge(x, y, .073, 1.328+.09*x, .077, .014)
        chest -= .004*center*np.exp(-((y-1.384)/.099)**2)
        chest += .006*bulge(x, y, .105, 1.458+.157*x, .090, .013)
        chest -= .004*bulge(x, y, .078, 1.474+.157*x, .072, .012)
        for h, width, push in [(1.298,.035,.008), (1.233,.035,.009), (1.167,.032,.008), (1.104,.029,.005)]:
            chest += push*bulge(x, y, .039, h+.005*np.sin(x*42), width, .028)
            chest -= .0024*bulge(x, y, .038, h-.026, width, .008)
        chest -= .003*center*np.exp(-((y-1.204)/.131)**2)
        chest += .006*bulge(x, y, .109, 1.22, .023, .088)
        chest -= .004*bulge(x, y, .084, 1.189, .012, .104)
        for h in (1.247, 1.281, 1.315):
            chest += .004*bulge(x, y, .144, h+.47*(x-.14), .040, .012)
        scale += front*chest
        back = .011*bulge(x, y, .103, 1.393, .065, .079)
        back += .010*bulge(x, y, .164, 1.342, .046, .094)
        back += .009*bulge(x, y, .055, 1.459, .051, .110)
        back += .006*bulge(x, y, .034, 1.174, .022, .113)
        back -= .008*bulge(x, y, 0, 1.374, .014, .202)
        back -= .004*bulge(x, y, .106, 1.333+.27*(x-.09), .049, .017)
        # Scapular ridge, infraspinatus, lower trapezius and the iliac
        # insertion of the lats. Each crease follows its anatomical direction.
        back += .007*bulge(x,y,.117,1.442+.238*(x-.12),.071,.021)
        back -= .004*bulge(x,y,.136,1.420+.198*(x-.11),.061,.013)
        back += .008*bulge(x,y,.125,1.388+.430*(x-.106),.050,.024)
        back -= .005*bulge(x,y,.134,1.348+.550*(x-.10),.053,.012)
        back += .006*bulge(x,y,.111+.506*(y-1.226),1.272,.037,.081)
        back -= .004*bulge(x,y,.078+.533*(y-1.212),1.286,.013,.073)
        back += .005*bulge(x,y,.026,1.158,.012,.093)
        back -= .003*bulge(x,y,.008,1.153,.012,.069)
        scale += rear*back*1.24
        scale -= .004*bulge(x, y, .134, 1.120, .058, .071)
        # Deltoid cap, upper arm separation and the extensor sweep.
        ax = (x-.2311)*.651+(1.4642-y)*.759
        ar = (x-.2311)*.759+(y-1.4642)*.651
        scale += .013*bulge(x, y, .231, 1.459, .069, .066)
        scale += .006*bulge(ax, ar, .047, .052, .054, .038)*smooth(.17,.234,x)
        scale += .010*bulge(ax, z, .157, -.051, .068, .045)*smooth(.216,.261,x)
        scale += .008*bulge(ax, z, .127, .044, .078, .034)*smooth(.206,.261,x)
        scale -= .003*bulge(ax, ar, .112, .056, .022, .022)*smooth(.16,.221,x)
        # The upper arm is recessed beneath the rear deltoid. Separate the
        # lateral and long heads of the triceps down to the olecranon.
        active = smooth(.202,.251,x)*smooth(1.073,1.156,y)
        arm = np.arctan2(z,ar)
        scale += active * (
            .0085*bulge(ax,arm,.125,1.013+.66*(ax-.121),.062,.46)
            +.0075*bulge(ax,arm,.124,1.940-1.16*(ax-.117),.078,.41)
            -.0042*bulge(ax,arm,.151,1.53,.066,.14)
            -.0031*bulge(ax,arm,.172,.071,.061,.31)
            -.0043*bulge(ax,arm,.108,.794,.016,.55)
            +.0066*bulge(ax,arm,.139,-1.03,.063,.53)
            -.0031*bulge(ax,arm,.209,-1.41,.019,.86)
            +.0053*bulge(ax,arm,.257,1.419,.024,.55)
            -.0037*bulge(ax,arm,.262,.22,.019,.64))
        # Forearm extensor and flexor groups converge at the narrow wrist.
        bx = (x-.401)*.468+(1.2663-y)*.493-(z+.0005)*.733
        br = (x-.401)*.736+(y-1.2663)*.677
        bt = (x-.401)*.496+(1.2663-y)*.536+(z+.0005)*.678
        forearm = np.arctan2(bt,br)
        scale += smooth(.36,.413,x)*smooth(.239,.194,bx)*(
            .007*bulge(bx,forearm,.098,.483+1.6*(bx-.09),.086,.47)
            +.0064*bulge(bx,forearm,.112,1.342-1.5*(bx-.10),.078,.41)
            -.0028*bulge(bx,forearm,.107,1.017,.053,.23)
            +.005*bulge(bx,forearm,.087,-1.087,.057,.72)
            +.0048*bulge(bx,forearm,.082,2.456,.063,.66)
            +.0033*bulge(bx,forearm,.025,1.764,.031,.89))
        arm_scale = scale.copy()
        # Quadriceps, patella and calf ridges below the knee.
        lx = x-.207+.057*(y-.096)/.466
        scale += smooth(.02, -.050, z)*(.006*bulge(lx,y,.023,.765,.032,.119)
            +.009*bulge(lx,y,-.035,.651,.036,.073)+.006*bulge(lx,y,0,.554,.030,.029)
            -.004*bulge(lx,y,0,.508,.043,.017))
        scale += smooth(-.02,.047,z)*(.006*bulge(lx,y,-.025,.402,.036,.097)
            +.007*bulge(lx,y,.024,.429,.028,.066))
        scale += smooth(-.003,.038,z)*(.008*bulge(lx,y,-.023,.399,.022,.090)
            +.006*bulge(lx,y,.025,.425,.025,.066)
            -.004*bulge(lx,y,.004,.408,.011,.068)
            +.004*bulge(lx,y,.001,.221,.017,.077)
            -.0025*bulge(lx,y,.022,.286,.013,.056))
        # The textile follows the front and back muscle groups independently.
        # Their ridges are expressed in anatomical coordinates around each limb.
        leg_x = np.interp(y,[.096,.34,.555,.663,.812,.977],[.208,.184,.148,.127,.110,.101])
        leg_z = np.interp(y,[.096,.34,.555,.663,.812,.977],[.003,.021,-.005,-.014,-.018,-.005])
        theta = np.arctan2(x-leg_x,leg_z-z)
        def relief(ang,h,w,l):
            phi = np.sin((theta-ang)*.5)*2
            return np.exp(-(phi/w)**2-((y-h)/l)**2)
        # Rectus femoris, the medial teardrop and the vastus lateralis.
        scale -= .007*np.exp(-((y-.795)/.151)**2)
        scale += .010*relief(.084+(y-.77)*1.36,.774,.347,.119)
        scale -= .003*relief(.492+(y-.77)*1.02,.726,.125,.112)
        scale += .011*relief(1.060+(y-.77)*1.96,.743,.456,.137)
        scale += .008*relief(-.612,.651,.375,.062)
        # Iliotibial band and the visible sweep of the hamstrings.
        scale -= .005*relief(1.573+(y-.721)*.81,.746,.189,.143)
        scale += .009*relief(2.142+(y-.71)*.51,.761,.417,.144)
        scale += .007*relief(-2.636,.791,.475,.110)
        scale -= .004*relief(2.786,.784,.205,.105)
        # Patellar rim, popliteal fold and angular heads of the calf.
        scale -= .003*np.exp(-((y-.593)/.022)**2)
        scale += .005*relief(.733,.562,.339,.024)
        scale += .005*relief(-.93,.57,.468,.039)
        scale -= .006*relief(3.08,.541,.693,.043)
        scale += .007*relief(1.154,.401,.375,.091)
        scale += .008*relief(2.062,.442,.410,.064)
        scale -= .004*relief(1.566,.393,.159,.091)
        scale -= .005*relief(2.786,.41,.236,.053)
        scale += .004*relief(1.584,.142,.274,.019)
        scale += .004*relief(-1.501,.122,.401,.022)
        # A sloping trapezius blends the neck into the deltoid.
        scale += .008*bulge(x,y,.098,1.566-.209*x,.061,.053)
        scale += .006*bulge(x,y,.143,1.485,.056,.063)*rear
        # Gentle tension across the rear of the hip bridges the deep crease of
        # an ungarmented base. A second sweep compresses the upper gluteus.
        lift = smooth(.052,.093,z)*smooth(.858,.928,y)*smooth(1.083,1.012,y)
        p[:,2] += lift*(.020*np.exp(-(x/.049)**2)-.018*np.exp(-((x-.091)/.057)**2))
        scale -= .008*bulge(x,y,.129,.967,.042,.058)*smooth(.017,.092,z)
        scale -= .0042*bulge(x,y,.128,.901+.22*(x-.092),.033,.017)*smooth(.008,.073,z)
        # Restrict the knee and hip sculpt to the lower body. Otherwise the
        # broad trunk masks attenuate the arm where it crosses the same height.
        scale += (arm_scale-scale)*smooth(.196,.33,x)*smooth(.9,1.10,y)
        # Round the lateral cap into the humerus. The shoulder is already
        # elevated by the clavicle when the arms hang at the sides.
        scale -= .0103*bulge(x,y,.244,1.446,.055,.067)
        scale -= .0031*bulge(x,y,.307,1.389,.059,.062)
        scale -= .0048*bulge(x,y,.103,1.390,.096,.073)*front
        scale += .0031*bulge(x,y,.137,1.146,.025,.074)
        scale += .0035*bulge(x,y,.078,1.516,.028,.028)
        # Sternocleidomastoid toward the sternal notch and shallow
        # supraclavicular hollow under the fitted collar.
        scale += .0033*bulge(x,y,.021+(y-1.495)*.295,1.543,.009,.055)*front
        scale -= .0039*bulge(x,y,.070,1.518,.025,.019)*front
        # Narrow the trunk to the athletic tailoring in the supplied
        # daylight photograph, feathering into the original shoulders.
        scale -= .0046*bulge(x,y,.16,1.398,.170,.174)
        scale -= .0033*bulge(x,y,.317,1.348,.068,.080)
        scale -= .0048*bulge(x,y,.138,.794,.11,.12)
        p += n*scale[:,None]
        # The dynamic gathers blend from stretched to compressed in the
        # skinning shader. The ordinary glTF shape is the half-flex pose.
        n = normals(p, quad_tri(f))
        pleat, _ = gathers(p)
        pleat *= .74
        # The relaxed/compressed data carries broad muscle volume in
        # addition to textile folds. Elbow flex shortens the biceps toward
        # its origin and eases the opposing triceps. Keep the effect away
        # from the wrist, so grasp and ledge contact positions are stable.
        shoulder = smooth(.204,.266,x)*smooth(1.127,1.231,y)
        belly = .0059*bulge(ax,z,.119,-.054,.063,.043)
        distal = .0029*bulge(ax,z,.197,-.053,.042,.032)
        extensor = .0021*bulge(ax,z,.142,.058,.078,.032)
        pleat += shoulder*(belly-distal-extensor)
        pleat = np.clip(pleat,-.0066,.0066)
        relaxed = p - n*pleat[:,None]*.12
        compressed = p + n*pleat[:,None]*1.08
        relaxed_n = normals(relaxed,quad_tri(f))
        compressed_n = normals(compressed,quad_tri(f))
        gather = np.column_stack([compressed_n-relaxed_n,pleat*1.2/.008])
        p[:] = (relaxed + compressed)*.5
        # Smooth the boot over the toes, joining the separate tread below.
        for i in range(2):
            p += (smooth_neighbours(p, f)-p) * smooth(.11, .048, p[:, 1])[:, None]*.46
        # The waistband stays fixed to the pelvis. Default relaxed-pose
        # clothing weights pull it out of shape in a deep athletic crouch.
        hold = smooth(.896,1.006,p[:,1])*smooth(.28,.172,abs(p[:,0]))
        for side in ('L','R'):
            leg = self.idx['upperleg.'+side]
            delta = w[:,leg]*hold*.98
            w[:,leg] -= delta
            w[:,self.idx['pelvis']] += delta
        # Limit ankle collapse on pointed toe poses.
        for side, sx in [('L', -1), ('R', 1)]:
            mask = (p[:, 0]*sx > 0) & (p[:, 1] < .144)
            q = p[mask]
            into_boot = smooth(.144, .074, q[:, 1])
            flex = smooth(-.105, -.164, q[:, 2])
            fixed = (1-flex[:, None])*self.weight('foot.'+side)+flex[:, None]*self.weight('toe.'+side)
            w[mask] = w[mask]*(1-into_boot[:, None]) + fixed*into_boot[:, None]
        bd = np.unique(cut_edges(f))
        collar = bd[p[bd, 1] > 1.55]
        self.collar = p[collar].copy(), w[collar].copy()
        self.gather=gather[np.unique(np.stack([f.ravel(),ft.ravel()], axis=1),axis=0)[:,0]]
        # Repack UVs at roughly 1.5 px/mm. Keep enough edge padding for mips.
        boot = uv[:, 1] < .906
        uv[~boot] = (uv[~boot] - [.809991, .909433]) * [24600, -24600] + [18, 1994]
        uv[boot] = (uv[boot] - [.81626, .883623]) * [13200, -13200] + [1762, 1020]
        self.parts.append(Part.split('Suit', SUIT, p, normals(p, quad_tri(f)), w, uv, f, ft))

    def gloves(self):
        fdata = self.groups['body']
        for j, (s, sx) in enumerate([('L', -1), ('R', 1)]):
            centers = self.uvs[fdata[:, :, 1]].mean(1)
            thumbs = self.skin[fdata[:, :, 0], 0].mean(1)
            sel = (centers[:, 0]>.36) & (centers[:, 0]<.77) & (centers[:, 1]<.21) & (thumbs*sx>.4)
            data = fdata[sel]
            v, f = remap(data[:, :, 0], self.skin)
            uv, ft = remap(data[:, :, 1], self.uvs)
            p, w = v[:, :3], v[:, 3:]
            p += (smooth_neighbours(p, f)-p)*.34
            p += normals(p, quad_tri(f))*.0013
            uv = (uv - uv.min(axis=0)) * [1930, -1930] + [1755+j*400, 1450]
            self.parts.append(Part.split('Glove.'+s, GLOVE, p, normals(p, quad_tri(f)), w, uv, f, ft))

    def mask(self):
        from head import DrapedFace
        self.drape = DrapedFace(self)
        # Match the pre-existing collar seam vertex for vertex. The finer
        # mask sampling doubles edge density above the collar.
        collar, wc = self.collar
        a = np.arctan2(collar[:, 0], -.015-collar[:, 2])
        order = np.argsort(a)
        order = np.roll(order, -np.argmin(abs(abs(a[order])-pi)))
        angle = np.unwrap(a[order])
        if angle[0] > 0:
            angle -= 2*pi
        angle = np.r_[angle, angle[0]+2*pi]
        order = np.r_[order, order[0]]
        collar, wc = collar[order], wc[order]

        def refine_ring(a):
            b = np.repeat(a,2,axis=0)[:-1]
            b[1::2] = (a[1:]+a[:-1])*.5
            return b
        refine = len(collar) < 90
        if refine:
            angle, collar, wc = map(refine_ring, (angle, collar, wc))
        t = np.linspace(-pi, pi, len(collar))
        t -= .34*np.sin(t)
        # Sloping underside of the jaw with skin stretching back to the
        # thyroid cartilage. This part cannot be parameterized as a heightfield.
        jaw = [
            (.063, -.076, .041, 1.580, 1.615, 1.631),
            (.061, -.074, .040, 1.589, 1.620, 1.635),
            (.061, -.078, .040, 1.598, 1.624, 1.638),
            (.060, -.089, .040, 1.598, 1.628, 1.641),
            (.060, -.105, .041, 1.592, 1.631, 1.644),
            (.060, -.119, .041, 1.586, 1.634, 1.647),
            (.060, -.129, .042, 1.588, 1.637, 1.650),
            (.061, -.137, .042, 1.595, 1.640, 1.653),
            (.062, -.141, .043, 1.602, 1.643, 1.656),
        ]
        lower = [collar]
        for i, (width, front, rear, yf, ys, yr) in enumerate(jaw):
            q = smooth(-.5, 8, i)
            theta = angle*(1-q) + t*q
            c = np.cos(theta)
            x = width*np.sin(theta)*(1-.043*np.maximum(c,0))
            z = .5*((front+rear)+(front-rear)*c)
            yy = ys+np.abs(c)*np.where(c>0,yf-ys,yr-ys)
            point = np.stack([x,yy,z],axis=1)
            measured = self.drape.project(theta, np.maximum(1.608,yy))
            w = smooth(2,9,i)*(.91-.69*np.maximum(c,0)**4)
            measured[:,1] = yy
            lower.append(point*(1-w[:,None])+measured*w[:,None])
        # Each hoop tracks the actual mandibular line, then gently levels
        # above the cheekbone so that both eye frames use the same height.
        ys = np.r_[np.linspace(1.608,1.775,36), np.linspace(1.78,1.821,9),
                   1.825,1.828,1.830,1.832,1.8335,1.8346,1.8354,1.8358,1.836][:,None]
        cos = np.cos(t)
        sweep = .038+np.where(cos>0,-.038*cos,-.014*cos)
        y = ys+sweep*(1-smooth(1.608,1.696,ys))
        h = self.drape.project(t[None,:], y)
        p = np.concatenate([np.array(lower), h],axis=0)
        # Redistribute the sparse under-jaw rings before finishing the
        # transition into the much denser face. Leave both seams untouched.
        from scipy.ndimage import gaussian_filter1d
        chin = np.arange(len(p))[:,None,None]
        fair = smooth(0,5,chin)*smooth(18,9,chin)
        p += fair*(gaussian_filter1d(p,1.33,axis=0)-p)
        p[:,:,0] *= 1+.043*fair[:,:,0]*np.maximum(0,cos)**2
        # Bias the underside of the jaw up toward the ear. The first few
        # rings of the throat carry the seam during a head turn.
        p[:,:,1] += .0058*fair[:,:,0]*(1-np.maximum(0,cos)**4)
        # Silk follows the lower collar while the shell is fixed to the skull.
        # Assigning the same transforms around the eyes prevents the frame
        # from lifting away from the suit as the neck turns.
        ww = smooth(0, 9, np.arange(len(p)))[:,None,None]
        w = wc[None,:,:]*(1-ww)+self.weight('head')*ww
        u = np.repeat(np.linspace(0,1,len(t))[None,:],len(p),axis=0)
        v = np.repeat(np.r_[np.linspace(1, .804, len(lower)), .786*(1.836-ys[:,0])/.228][:,None],len(t),axis=1)
        uv = np.stack([u*776+1760, v*650+18],axis=2)
        mask = Part.grid('Mask', MASK, p, w, uv, reverse=True)
        garment = self.parts[0]
        # Only skip interpolated points when the sampled ring was refined.
        # At full density each mask vertex coincides with a garment vertex.
        step = 2 if refine else 1
        _, matches = cKDTree(garment.p).query(collar[::step])
        joined = unit(mask.n[:len(t):step] + garment.n[matches])
        mask.n[:len(t)] = unit(refine_ring(joined)) if refine else joined
        garment.n[matches] = joined
        self.parts.append(mask)

    def eyes(self):
        # A wrapped compound-curvature shell. Several narrow extruded loops
        # model the outer gasket, hard black frame and inner lens bevel.
        contour = np.array([
            [[.076, 1.698], [.198, 1.711], [.587, 1.721], [.946, 1.746]],
            [[.946, 1.746], [.999, 1.750], [1.038, 1.752], [1.043, 1.749]],
            [[1.043, 1.749], [1.017, 1.724], [.865, 1.684], [.516, 1.677]],
            [[.516, 1.677], [.305, 1.673], [.134, 1.686], [.076, 1.698]],
        ])
        qs = []
        for c, count in zip(contour, (20, 4, 24, 17)):
            t = np.arange(count)[:,None]/count
            qs.append(c[0]*(1-t)**3+c[1]*3*t*(1-t)**2+c[2]*3*t*t*(1-t)+c[3]*t**3)
        loop = np.concatenate([*qs,contour[0,0][None,:]])
        center = np.array([.433,1.703])
        for s, sx in [('R', 1), ('L', -1)]:
            for tag, scales, rise in [
                (FRAME, [1.015, 1.003, .993, .974, .953, .925, .902, .865, .828, .812, .800, .794, .785, .773, .75],
                 [-.003, .0005, .0019, .0028, .0029, .00213, .0037, .0042, .00475, .0053, .00547, .00527, .0031, .00215, .001]),
                (LENS, [.794, .767, .70, .62, .54, .46, .38, .30, .22, .14, .06, 0],
                 [.00305, .0034, .00435, .00532, .0061, .00682, .00747, .00799, .00843, .00871, .00883, .00890]),
            ]:
                scale=np.array(scales)[:,None,None]
                theta, y = np.moveaxis(center+scale*(loop[None,:,:]-center),2,0)
                theta *= sx*.966
                surface = self.drape.project(theta, y)
                smooth_frame = self.drape.project(theta, y, lens=True)
                # The frame is seated into the elastic shell all the way around.
                # The optical membrane relaxes the underlying orbital relief.
                # Keep a minimum standoff at the zygoma. Otherwise the
                # lower crescent of the cheek can intersect the white lens.
                travel = np.stack([np.sin(theta),np.zeros_like(y),-np.cos(theta)],axis=-1)
                clearance = ((surface-smooth_frame)*travel).sum(axis=-1)
                gap = .0011
                offset = .5*(clearance+np.sqrt(clearance**2+gap**2))
                smooth_frame += travel*offset[:,:,None]
                transition = smooth(1.01,.80,scale)
                p = surface*(1-transition)+smooth_frame*transition
                p[:,:,0] += np.sin(theta)*np.array(rise)[:,None]
                p[:,:,2] -= np.cos(theta)*np.array(rise)[:,None]
                w = np.broadcast_to(self.weight('head'), p.shape[:2]+(len(self.bones),))
                u = abs(theta)*270+(1776 if tag==FRAME else 2076)
                v = (1.748-y)*2900+1500
                uv = np.stack([u,v],axis=2)
                label = 'Rim' if tag==FRAME else 'Lens'
                eye = Part.grid(label+'.'+s,tag,p,w,uv,reverse=(sx==-1))
                self.parts.append(eye)

    def soles(self):
        trace = np.array([[0,-.212], [.020,-.209], [.044,-.185], [.055,-.15], [.057,-.114],
                        [.049,-.075], [.04,-.025], [.037,.026], [.029,.052], [.013,.065],
                        [-.009,.064], [-.027,.053], [-.034,.030], [-.033,-.028], [-.040,-.075],
                        [-.048,-.116], [-.049,-.166], [-.037,-.195], [-.021,-.208], [0,-.212]])
        curve = CubicSpline(np.linspace(0, 1, len(trace)), trace, bc_type='periodic')
        outline = curve(np.linspace(0, 1, 41))
        for side, sx in [('R', 1), ('L', -1)]:
            scales = np.array([0, .8, .94, .985, 1, 1, .99, .944, .863, .74, 0])[:, None]
            heights = np.array([0, 0, .001, .003, .007, .012, .018, .024, .029, .033, .033])[:, None]
            x = (outline[:, 0]*scales + .209)*sx
            z = (outline[:, 1]+.074)*scales-.074
            y = heights + .016*smooth(-.143, -.211, z)+.004*smooth(.017, .064, z)
            y += .009*np.exp(-((z+.035)/.041)**2)*smooth(.225, .182, abs(x))
            p = np.stack([x, y, z], axis=2)
            flex = smooth(-.105, -.164, z)[:, :, None]
            w = (1-flex)*self.weight('foot.'+side)+flex*self.weight('toe.'+side)
            uv = np.stack([(abs(x)-.207)*1020+2470, (z+.212)*1420+1490], axis=2)
            self.parts.append(Part.grid('Sole.'+side, SOLE, p, w, uv, reverse=(sx == 1)))

    def build(self):
        self.body()
        self.gloves()
        self.mask()
        self.eyes()
        self.soles()
        return self


if __name__ == '__main__':
    suit = Tailor().build()
    for p in suit.parts:
        print(p.name, len(p.p), len(p.f), 'UV bounds', p.uv.min(0).round(), p.uv.max(0).round(), 'weights', p.w.sum(1).min(), 'normal', p.n.mean(0).round(2))
