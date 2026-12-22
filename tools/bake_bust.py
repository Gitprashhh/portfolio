"""Turns the front photo + depth map into a full bust: front, back and hair, packed in one small grey image.
Tiles (360x414 each):  front light | front z | front edges | front hair
                       back light  | back z  | back edges  | silhouette
Usage: python tools/bake_bust.py <me_holo.png> <photo.png> <out.webp> [preview.png]"""
import sys, numpy as np, cv2
from scipy import ndimage as nd
from scipy.sparse import coo_matrix, csr_matrix
from scipy.sparse.linalg import spsolve
rng = np.random.default_rng(11)
src = cv2.imread(sys.argv[1], cv2.IMREAD_UNCHANGED); E, G, L, A = [src[..., i].astype(np.float32) for i in range(4)]   # file order is BGRA
H, W = A.shape; HT = 2.05; s = HT / H; Z0, Z1 = -0.66, 0.46; yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
mask = nd.binary_fill_holes(A > 128); lab, n = nd.label(mask); mask = lab == 1 + np.argmax(nd.sum(mask, lab, range(1, n + 1)))
dist = nd.distance_transform_edt(np.pad(mask, ((1, 0), (1, 1))))[1:, 1:-1]          # the bottom stays open, it stands on the projector
fill = lambda im, ok: im[tuple(nd.distance_transform_edt(~ok, return_distances=False, return_indices=True))]

# hair on the photo: dark, not skin, above the collar
ph = cv2.imread(sys.argv[2])[:, :, :3]; best = None
for w in range(300, 420, 4):
    t = cv2.resize(ph, (w, int(ph.shape[0] * w / ph.shape[1])), interpolation=cv2.INTER_AREA)
g = cv2.cvtColor(ph, cv2.COLOR_BGR2GRAY)
for f in np.arange(0.30, 0.50, 0.005):                                              # scale of the crop inside the photo
    t = cv2.createCLAHE(2.5, (8, 8)).apply(cv2.resize(g, None, fx=f, fy=f, interpolation=cv2.INTER_AREA))
    if t.shape[0] < H or t.shape[1] < W: continue
    r = cv2.matchTemplate(t, L.astype(np.uint8), cv2.TM_CCOEFF_NORMED); v = r.max()
    if best is None or v > best[0]: best = (v, f, np.unravel_index(r.argmax(), r.shape))
v, f, (oy, ox) = best; print('photo match %.3f at scale %.3f offset %d,%d' % (v, f, ox, oy))
col = cv2.resize(ph, None, fx=f, fy=f, interpolation=cv2.INTER_AREA)[oy:oy + H, ox:ox + W].astype(np.float32)
NECK = 186
hair = mask & (col.max(2) < 95) & (col[..., 2] - col[..., 0] < 32) & (yy < NECK + 4)
hair &= ~((yy > 172) & (np.abs(xx - 172) < 45))
hair = nd.binary_opening(hair, iterations=1); hair = nd.binary_closing(hair, iterations=3) & mask
lab, n = nd.label(hair); hair = np.isin(lab, 1 + np.where(nd.sum(hair, lab, range(1, n + 1)) > 250)[0])
hairS = cv2.GaussianBlur(hair.astype(np.float32), (0, 0), 1.6)

# FRONT depth: untouched inside, the outermost pixels (where the map falls onto the wall) are grown back from inside
dep = fill(G, dist > 5) / 255; dep = np.where(dist > 9, G / 255, cv2.GaussianBlur(dep, (0, 0), 2))
l = np.array([np.argmax(r) if r.any() else W / 2 for r in mask]); rr = np.array([W - np.argmax(r[::-1]) if r.any() else W / 2 for r in mask])
mid = nd.gaussian_filter1d((l + rr) / 2, 3)[:, None]; hw = np.maximum(1, nd.gaussian_filter1d((rr - l) / 2, 3))[:, None]
roll = np.sqrt(np.clip(1 - ((xx - mid) / hw) ** 2, 0, 1))
zf = (dep - 0.45) * HT * 0.2 + roll * hw * 0.22 * s
ZE = -0.10                                                                          # front and back both arrive at this depth on the outline
rnd = lambda d, r: np.sqrt(np.clip(1 - (1 - np.clip(d / r, 0, 1)) ** 2, 0, 1))
zf = ZE + (zf - ZE) * rnd(dist, 16)

# BACK volume: inflate the silhouette like a balloon (Poisson), head and body apart
def inflate(m, top):
    q = 3; m2 = m[::q, ::q]; h, w = m2.shape; idx = -np.ones((h, w), int); idx[m2] = np.arange(m2.sum()); ys, xs = np.where(m2)
    R, C, V = [np.arange(len(ys))], [np.arange(len(ys))], [np.full(len(ys), 4.0)]
    for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
        a, b = ys + dy, xs + dx; ok = (a >= 0) & (a < h) & (b >= 0) & (b < w); j = np.full(len(ys), -1); j[ok] = idx[a[ok], b[ok]]
        k = j >= 0; R.append(np.where(k)[0]); C.append(j[k]); V.append(np.full(k.sum(), -1.0))
    u = spsolve(csr_matrix((np.concatenate(V), (np.concatenate(R), np.concatenate(C)))), np.ones(len(ys)))
    o = np.zeros((h, w), np.float32); o[m2] = np.sqrt(u / u.max()) * top
    return cv2.GaussianBlur(cv2.resize(o, (m.shape[1], m.shape[0]), interpolation=cv2.INTER_LINEAR), (0, 0), 2)
hl, hr = 96., 249.; hc = (hl + hr) / 2
skull = (mask & (yy < 172)) | ((((xx - hc) / 72) ** 2 + ((yy - 150) / 52) ** 2 < 1) & (yy >= 150))
hHead = inflate(skull, 0.39)
ext = np.vstack([mask[184:], np.repeat(mask[-1:], 200, 0)]); ext[0:3] = False
hBody = np.zeros((H, W), np.float32); hBody[184:] = inflate(ext, 0.36)[:H - 184]
hBody = np.where(yy >= 178, hBody, 0); hBody = np.maximum(hBody, np.where((yy > 150) & (np.abs(xx - hc) < 56), 0.2 * np.sqrt(np.clip(1 - ((xx - hc) / 56) ** 2, 0, 1)), 0))
hBody = cv2.GaussianBlur(hBody, (0, 0), 3)

# BACK jacket: collar, yoke seam, sleeve seams, soft folds, wool
SS = 3; big = lambda im: cv2.resize(im.astype(np.float32), (W * SS, H * SS), interpolation=cv2.INTER_LINEAR)
def noise(sx, sy, seed): r = np.random.default_rng(seed).standard_normal((H, W)); o = nd.gaussian_filter(r, (sy, sx)); return (o / o.std()).astype(np.float32)
fold = noise(26, 10, 3) * 0.5 + noise(9, 34, 4) * 0.6 + noise(5, 16, 5) * 0.25; side = np.clip((np.abs(xx - 178) - 60) / 110, 0, 1); sag = np.clip((yy - 250) / 150, 0, 1)
bump = fold * (0.008 + 0.016 * side + 0.014 * sag)
c0 = 176 + 0.0016 * (xx - hc) ** 2; c1 = 219 - 0.0022 * (xx - hc) ** 2                # the folded collar seen from behind
collar = (yy > c0 - 14) & (yy < c1) & (np.abs(xx - hc) < 82 - 0.2 * np.abs(yy - 200)); cs = cv2.GaussianBlur(collar.astype(np.float32), (0, 0), 1.3)
hBody = hBody + bump + cs * 0.035; zb = ZE - hBody * rnd(dist, 10)
gy, gx = np.gradient(cv2.GaussianBlur(-hBody / s, (0, 0), 1.6)); nz = 1 / np.sqrt(1 + gx ** 2 + gy ** 2)
lit = 0.30 + 0.34 * nz + 0.42 * np.clip((gx * 0.7 + gy * 0.9) * nz, -0.6, 0.8) + noise(0.6, 0.6, 9) * 0.022
seams = np.zeros((H * SS, W * SS), np.float32); P = lambda p: (np.array(p) * SS).astype(np.int32).reshape(-1, 1, 2)
yoke = [(x, 262 - 0.0011 * (x - 178) ** 2) for x in range(66, 292, 3)]; sl = [(66 - 10 * np.sin(t * 3) , 236 + t * 178) for t in np.linspace(0, 1, 40)]; sr = [(292 + 10 * np.sin(t * 3), 236 + t * 178) for t in np.linspace(0, 1, 40)]
ce = [(x, 219 - 0.0022 * (x - hc) ** 2) for x in np.arange(hc - 80, hc + 81, 3)]
for q, w in ((yoke, 2), (sl, 3), (sr, 3), (ce, 4)): cv2.polylines(seams, [P(q)], False, 1.0, w, cv2.LINE_AA)
seams = cv2.resize(seams, (W, H), interpolation=cv2.INTER_AREA); lit = lit * (1 - 0.35 * np.roll(seams, 2, 0)) + 0.42 * seams

# BACK hair: strands grow from the crown over the skull, in wavy locks that overlap from the bottom up
crown = np.array([hc + 7, 58.]); hb = np.zeros((H * SS, W * SS), np.float32); hd = np.zeros_like(hb); hm = np.zeros_like(hb)
inside = big(mask) > 0.5; locks = []
for i in range(520):
    a = rng.uniform(-np.pi, np.pi); locks.append((a, rng.uniform(0, 1) ** 0.75))
locks.sort(key=lambda q: -q[1])                                                      # lower layers first, crown last
def lock(x, y, t, amp, freq, ph0, tone, lift, halo_at, taper):
    for k in range(16):
        o = rng.normal(0, 2.3); w = 1 - 0.75 * np.clip((t - taper) / (1 - taper), 0, 1); cut = len(t) - int(abs(rng.normal(0, 3.2)))
        dx, dy = np.gradient(x), np.gradient(y); n = np.hypot(dx, dy) + 1e-5
        px, py = (x - dy / n * o * w + 0.5 * np.sin(9 * t + k))[:cut], (y + dx / n * o * w)[:cut]
        sheen = 0.5 + 0.5 * np.cos(freq * 6.28 * t + ph0 + 0.6)                        # each wave catches the light on its crest
        halo = sum(np.exp(-((t - c) / 0.12) ** 2) * g for c, g in halo_at)
        c = tone * (0.16 + 0.42 * sheen + halo) * rng.uniform(0.65, 1.3); d = 0.35 + 0.4 * lift + 0.25 * sheen
        pts = np.stack([px, py], 1) * SS
        for q in range(len(pts) - 1):
            p0, p1 = tuple(int(v) for v in pts[q]), tuple(int(v) for v in pts[q + 1])
            cv2.line(hb, p0, p1, float(c[q]), 2, cv2.LINE_AA); cv2.line(hd, p0, p1, float(d[q]), 3); cv2.line(hm, p0, p1, 1.0, 3)
# up and over: from the crown to the outline all round the top and sides, where it meets the hair in the photo
for a in rng.permutation(np.linspace(-0.25, np.pi + 0.25, 300)):
    dirv = np.array([np.cos(a), -np.sin(a)]); R = 4
    while R < 150:
        qx, qy = crown + dirv * R
        if not (0 <= qx < W and 0 <= qy < H) or not mask[int(qy), int(qx)]: break
        R += 1
    t = np.linspace(rng.uniform(0, 0.45), 1, 30); r = (R + 3) * t; droop = 26 * abs(dirv[0]) * t ** 2; amp, freq, ph0 = rng.uniform(1, 3), rng.uniform(1, 1.8), rng.uniform(0, 6.28)
    wob = amp * np.sin(freq * 6.28 * t + ph0) * np.clip(t * 2, 0, 1)
    lock(crown[0] + dirv[0] * r - dirv[1] * wob, crown[1] + dirv[1] * r + dirv[0] * wob + droop, t, amp, freq, ph0, rng.uniform(0.6, 1.1), rng.uniform(0, 1), ((0.55, 0.25),), 0.8)
for a, start in locks:
    # a: direction the lock leaves the crown; start: how far down it takes root
    ph0, amp, freq, tone, lift = rng.uniform(0, 6.28), rng.uniform(2.2, 5.6), rng.uniform(1.5, 2.6), rng.uniform(0.62, 1.12), rng.uniform(0, 1)
    tx = hc + np.sin(a) * rng.uniform(58, 80) if abs(a) > 0.0 else hc; end = rng.uniform(160, 193) - 12 * abs(np.sin(a)) ** 3
    curl = rng.uniform(-9, 9) + 5 * np.sign(np.sin(a)); t = np.linspace(start * 0.62, 1, 46)
    x = crown[0] + (tx - crown[0]) * np.sin(np.clip(t * 1.25, 0, 1) * np.pi / 2) ** 0.9; back = max(0, -np.cos(a))
    y = crown[1] - back * 30 * np.sin(np.clip(t * 2.2, 0, 1) * np.pi) * (t < 0.46) + (end - crown[1]) * t ** 1.45
    env = np.clip(t * 1.6, 0, 1); x = x + env * amp * np.sin(freq * 6.28 * t + ph0) + curl * np.clip((t - 0.8) / 0.2, 0, 1) ** 2
    lock(x, y, t, amp, freq, ph0, tone, lift, ((0.36, 0.35), (0.78, 0.2)), 0.72)
down = lambda im: cv2.resize(im, (W, H), interpolation=cv2.INTER_AREA); hm = down(hm); hb = down(hb) / np.maximum(hm, 0.3); hd = cv2.GaussianBlur(down(hd), (0, 0), 0.9)
# the silhouette itself is real hair down to the ears: always covered. Below that only strands count
cover = np.where(yy < 150, mask.astype(np.float32), np.clip(hm * 1.6, 0, 1) * mask); side_h = hair & (yy < NECK); cover = np.maximum(cover, side_h)
hb = np.where(hm < 0.4, fill(hb, hm > 0.6) * 0.8, hb); hd = np.where(hm < 0.4, fill(hd, hm > 0.6), hd)
# near the outline the real photographed hair wraps round, so the texture carries over from the front
wrap = np.clip(1 - dist / 12, 0, 1) * hairS; hb = hb * (1 - wrap * 0.7) + (L / 255) * 0.62 * wrap * 0.7
hh = np.maximum(hHead * rnd(dist, 12) + (hd - 0.5) * 0.075 * np.clip(dist / 10, 0.25, 1), 0); tuck = np.clip((yy - 158) / 34, 0, 1); hh = hh * (1 - 0.18 * tuck)
over = cover > 0.45; zb = np.where(over, np.minimum(ZE - hh, zb - 0.012), zb)
B = np.where(over, np.clip(0.10 + hb * 1.12, 0.03, 1), np.clip(lit * 1.22, 0.05, 1)); sh = cv2.GaussianBlur(over.astype(np.float32), (0, 0), 5); B = np.where(over, B, B * (1 - 0.6 * np.roll(sh, 5, 0)))
eb = np.where(over, np.clip((hb - cv2.GaussianBlur(hb, (0, 0), 2.2)) * 2.6, 0, 1), np.clip(seams * 0.8, 0, 1))

# the last pixels of the outline are half wall in the photo: take their light from just inside, and drop the wall's outline
rim = np.clip((dist - 2) / 4, 0, 1); L = L * rim + np.minimum(cv2.GaussianBlur(fill(L, dist > 5), (0, 0), 3), np.where(hairS > 0.3, 85, 120)) * (1 - rim); E = E * np.clip((dist - 3) / 4, 0, 1)
B = np.where(over, B, B + np.clip(1 - dist / 22, 0, 1) * np.clip(0.46 - B, 0, 1) * 0.9)   # cloth keeps its light round the side
enc = lambda z: (np.clip((z - Z0) / (Z1 - Z0), 0, 1) * 255)
grow = lambda im: np.where(mask, im, fill(im, mask))                                   # no hard edges for the compressor to smear
tiles = [[L, grow(enc(zf)), E, hairS * 255], [B * 255, grow(enc(zb)), eb * 255, np.where(mask, 255, 0)]]
sheet = np.vstack([np.hstack([t.astype(np.float32) for t in r]) for r in tiles]); cv2.imwrite(sys.argv[3], np.clip(sheet, 0, 255).astype(np.uint8), [cv2.IMWRITE_WEBP_QUALITY, 82])
if len(sys.argv) > 4: cv2.imwrite(sys.argv[4], np.clip(sheet, 0, 255).astype(np.uint8))
print('zf %.2f..%.2f  zb %.2f..%.2f' % (zf[mask].min(), zf[mask].max(), zb[mask].min(), zb[mask].max()))
