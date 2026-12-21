"""Elastic mask over the CC0 hm08 adult head.

Intersect horizontal slices of the actual morphed face with a radial grid.
Morphological closing and low-pass filtering approximate fabric tension over
nostrils, eyes, ears and lips. The resulting surface retains cheek, brow and
jaw relief while suppressing fine features hidden by the textile.
"""
import numpy as np
from scipy.ndimage import gaussian_filter, grey_closing, map_coordinates
from scipy.interpolate import PchipInterpolator

from geometry import smooth


class DrapedFace:
    lo, hi = 1.608, 1.8263
    def __init__(self, source):
        faces = source.groups['body'][:, :, 0]
        xyz = source.skin[:, :3]
        faces = faces[np.max(xyz[faces, 1], axis=1) > self.lo-.002]
        triangles = xyz[faces[:, [0,1,2,0,2,3]].reshape(-1,3)]
        yy = triangles[:, :, 1]
        hmin, hmax = yy.min(1), yy.max(1)
        n, m = 193, 288
        grid = np.zeros((n,m))
        phi = np.arange(m)*2*np.pi/m
        c, s = np.cos(phi), np.sin(phi)
        heights = np.linspace(self.lo,self.hi,n)
        self.axis = PchipInterpolator([1.60, 1.68, 1.75, 1.788, 1.817, 1.829],
                                      [-.040, -.040, -.039, -.035, -.029, -.023])
        for j,y in enumerate(heights):
            tris = triangles[(y>=hmin)&(y<hmax)]
            # Two intersections per non-tangent triangle.
            end = tris[:, [1,2,0]]
            crossing = (tris[:,:,1]<=y) != (end[:,:,1]<=y)
            a, b = tris[crossing], end[crossing]
            mid = a+(b-a)*((y-a[:,1])/(b[:,1]-a[:,1]))[:, None]
            pairs = mid.reshape(-1,2,3)
            # 2D ray/segment intersection. Keep the outermost surface.
            x = pairs[:,0,0,None]
            z = pairs[:,0,2,None]-self.axis(y)
            dx = pairs[:,1,0,None]-x
            dz = pairs[:,1,2,None]-self.axis(y)-z
            det = s*dz+c*dx
            det[abs(det)<1e-12]=1e-12
            ray = (x*dz-z*dx)/det
            frac = (-c*x-s*z)/det
            grid[j]=np.max(np.where((frac>=-.0001)&(frac<=1.0001),ray,0),axis=0)
        for k in range(1,n-1):
            grid[k]=np.where(grid[k]<=0,(grid[k-1]+grid[k+1])*.5,grid[k])
        if np.any(grid<=0):
            raise ValueError('The head axis must remain within the source geometry')
        # A denser knit bridges indentations over the mouth and the orbits.
        raw = grey_closing(grid, size=(9,9), mode=('nearest','wrap'))
        smooth_radius = gaussian_filter(raw, (3.6,2.9), mode=('nearest','wrap'))
        stretch = gaussian_filter(raw, (7.9,5.7), mode=('nearest','wrap'))
        y = heights[:, None]
        temple = np.cos(phi)
        # Compress the ears under the fabric. Keep the outline of the pinna.
        ear = np.exp(-((y-1.691)/.044)**2)*np.exp(-((temple+.27)/.32)**2)
        surface = smooth_radius*.58+stretch*.42
        surface = surface*(1-.041*ear)
        # Slight extra material around the crown, left over the hair.
        surface += .0029+.0031*smooth(1.712,1.803,y)
        surface += .0027*np.exp(-((y-1.678)/.025)**2)*np.maximum(np.cos(phi),0)**16
        # Fill the orbital recess behind each mechanically framed lens.
        eye = np.exp(-((y-1.706)/.021)**2-((np.abs(np.arctan2(s,c))-.408)/.23)**2)
        surface += .0045*eye
        # Redistribute the fabric toward the malar eminence and masseter,
        # with a shallow hollow between them. The nose is continuous under
        # the knit rather than a pointed bump at the end of the bridge.
        a = abs(np.arctan2(s,c))
        def region(h,theta,vertical,arc):
            return np.exp(-((y-h)/vertical)**2-((a-theta)/arc)**2)
        surface += .0045*region(1.677,.61,.023,.27)-.0022*region(1.650,.78,.018,.24)
        surface += .0036*region(1.637,1.13,.031,.39)+.0034*region(1.624,.25,.021,.42)
        surface += .0022*region(1.649,.0,.011,.24)-.0014*region(1.635,0,.008,.28)
        surface += .0036*region(1.697,.0,.022,.159)-.0023*region(1.679,.0,.009,.134)
        surface += .0021*region(1.735,.425,.015,.33)-.0021*region(1.722,1.154,.027,.22)
        # A tensioned shell over the pinna should not reproduce the folds
        # of the ear at full stiffness.
        surface += .83*ear*(gaussian_filter(surface,(13.,10.),mode=('nearest','wrap'))-surface)
        surface += .0023*region(1.744,1.66,.077,.93)
        self.radius=np.pad(surface,[(3,3),(0,0)],mode='edge')
        self.lens_radius=gaussian_filter(self.radius, (16.0,9.0), mode=('nearest','wrap'))
        self.n=n
        self.m=m

    def project(self, theta, y, lens=False):
        theta, y = np.broadcast_arrays(theta,y)
        # A few millimetres of allowance over the skull and an eased pole.
        query = y-.006*smooth(1.741,1.83,y)
        iz = (np.minimum(query,self.hi)-self.lo)/(self.hi-self.lo)*(self.n-1)
        it = np.mod(theta/(2*np.pi),1)*self.m
        radius = map_coordinates(self.lens_radius if lens else self.radius,
                                 [3+np.maximum(0,iz),it],order=3,mode='grid-wrap')
        radius *= (1-smooth(1.819,1.825,y))+smooth(1.819,1.825,y)*np.sqrt(np.maximum(0,(1.836-y)/.011))
        x = radius*np.sin(theta)
        z = self.axis(np.minimum(query,self.hi))-radius*np.cos(theta)
        # The last few rows of the original scalp are almost coplanar.
        # Interpolate into an oval cap tangent to the parietal region.
        cap = smooth(1.749,1.810,y)
        rho = np.sqrt(np.maximum(0,1-((y-1.735)/.101)**2))
        rz = 1/np.hypot(np.cos(theta)/.110,np.sin(theta)/.082)
        x += cap*(rho*rz*np.sin(theta)-x)
        z += cap*(-.034-rho*rz*np.cos(theta)-z)
        return np.stack([x,y,z],axis=-1)
