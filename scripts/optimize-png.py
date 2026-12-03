#!/usr/bin/env python3
# optimize-png.py - shrink UI screenshots losslessly-looking (256-colour palette PNG) and optionally crop height: optimize-png.py IN OUT [--max-height PX]
import argparse
from PIL import Image

ap = argparse.ArgumentParser()
ap.add_argument("src")
ap.add_argument("dst")
ap.add_argument("--max-height", type=int, default=0)
a = ap.parse_args()
im = Image.open(a.src).convert("RGB")
if a.max_height and im.height > a.max_height:
    im = im.crop((0, 0, im.width, a.max_height))
im.quantize(colors=256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).save(a.dst, optimize=True)
