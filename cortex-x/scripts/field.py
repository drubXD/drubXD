from pathlib import Path
from random import Random

rng = Random(417)
svg = '<svg xmlns="http://www.w3.org/2000/svg" width="464" height="464" fill="#908980">'
for x in range(29):
    for y in range(29):
        svg += f'<rect x="{x * 16}" y="{y * 16}" width="12" height="12" opacity="{0.07 + 0.55 * rng.random() ** 5:.2f}"/>'
Path("frontend/public/field.svg").write_text(svg + "</svg>", encoding="utf8")
