"""Chitra page assets: photos already developed by the app, packed into one sheet per tool, plus the QR grid.
python tools/bake_chitra.py ../chitra-reel/public/g public/media"""
import sys, json, glob
from PIL import Image
import qrcode
src, out = sys.argv[1], sys.argv[2]
FILMS = ['plain', '800t', 'dusk', 'ccd', 'purple', 'v50', 'subway', 'twostrip', 'flash', 'g200', 'faded', 'tx400']
BLUR_END = int(sys.argv[3]) if len(sys.argv) > 3 else 24   # later pictures also relight the subject
def sheet(files, cols, tw, th, top, name, q):
    rows = -(-len(files) // cols); W = Image.new('RGB', (cols * tw, rows * th))
    for i, f in enumerate(files):
        im = Image.open(f).convert('RGB'); w, h = im.size; ch = w * th // tw; y = int(h * top)
        W.paste(im.crop((0, y, w, y + ch)).resize((tw, th), Image.LANCZOS), ((i % cols) * tw, (i // cols) * th))
    W.save(f'{out}/{name}.webp', quality=q, method=6)
sheet([f'{src}/t/{f}.jpg' for f in FILMS], 4, 480, 600, .035, 'chitra_film', 78)
sheet([f'{src}/hal/{i:03d}.jpg' for i in range(0, 101, 20)], 3, 600, 750, .115, 'chitra_glow', 80)
sheet([f'{src}/blur/{round(i * BLUR_END / 5):03d}.jpg' for i in range(6)], 3, 600, 750, .03, 'chitra_depth', 80)
q = qrcode.QRCode(border=0, error_correction=qrcode.constants.ERROR_CORRECT_L); q.add_data('https://github.com/Gitprashhh/chitra'); q.make(fit=True)
print(json.dumps([''.join('1' if c else '0' for c in r) for r in q.get_matrix()]))
