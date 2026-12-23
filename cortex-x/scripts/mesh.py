"""Convert Nilearn fsaverage5 GIFTI surfaces to a compact WebGL buffer."""

import sys
from pathlib import Path

import nibabel
import numpy as np

pts, tris = [], []
for side in ("left", "right"):
    geom = nibabel.load(Path(sys.argv[1]) / f"pial_{side}.gii.gz").agg_data()
    vertices, faces = geom[:2]
    print(side, vertices.shape, vertices.min(axis=0), vertices.max(axis=0))
    tris.append(faces + sum(len(p) for p in pts))
    pts.append(vertices)
v = np.concatenate(pts)
v -= (v.min(0) + v.max(0)) / 2
v = np.column_stack([v[:, 0], v[:, 2], -v[:, 1]])
with Path("frontend/public/cortex.bin").open("wb") as out:
    out.write(np.array([len(v)], "<u4").tobytes())
    out.write(v.astype("<f4").tobytes())
    out.write(np.concatenate(tris).astype("<u2").tobytes())

with Path("frontend/public/cortex.bin").open("ab") as out:
    for side in ("left", "right"):
        sulc = nibabel.load(Path(sys.argv[1]) / f"sulc_{side}.gii.gz").agg_data()
        out.write(sulc.astype("<f4").tobytes())
