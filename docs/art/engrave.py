"""Engraves the bat: engrave.py OUT.png light|dark, beside the flow.png and tone.png of bat.py. Lines follow the shape and swell with the shade."""
import math, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from skimage import io
from skimage.filters import gaussian
OUT, DARK = sys.argv[1], sys.argv[2] == "dark"
rng = np.random.default_rng(5)
fl = io.imread("flow.png").astype(float) / 255; to = io.imread("tone.png").astype(float) / 255
H, W = fl.shape[:2]; on = fl[..., 3] > .5; D = np.stack([fl[..., 0] * 2 - 1, -(fl[..., 1] * 2 - 1)], -1); K = np.where(on, np.round(fl[..., 2] * 10), 0).astype(int)
lum = to[..., :3].mean(-1);
def blur(a, r): return gaussian(a.astype(float), r)
al = to[..., 3]; T = blur(lum * al, 1.3) / np.maximum(blur(al, 1.3), .05)
lo, hi = np.percentile(T[on], [3, 96]); T = np.clip((T - lo) / (hi - lo), 0, 1); S = 1 - T            # shade, 0 to 1
FUR, WING, EAR, BONE, LID, FANG, EYE, CLAW = 2, 3, 4, 5, 6, 7, 8, 9
F_ = (K == FUR).astype(float); smooth = blur(S * F_, 3.5) / np.maximum(blur(F_, 3.5), .02); S = np.where(K == FUR, np.clip(.24 + .80 * (.7 * smooth + .3 * S), 0, 1), S); S[K == WING] = np.clip((S[K == WING] - .25) * 1.45, .04, 1); S[K == EAR] = np.clip(S[K == EAR] * 1.1, 0, 1)
eye_, aim = np.array([.35, -12.6, 1.05]), np.array([.02, 0, .70]); f = aim - eye_; f /= np.linalg.norm(f); rt = np.cross(f, [0, 0, 1]); rt /= np.linalg.norm(rt); upv = np.cross(rt, f)
def at(x, y, z): d = np.array([x, y, z]) - eye_; k = W * 68 / 36 / (d @ f); return np.array([W / 2 + d @ rt * k, H / 2 - d @ upv * k])
for sgn in (1, -1):
    c = at(.205 * sgn, -.47, 1.075); yy, xx = np.mgrid[:H, :W]; K[(K == BONE) & (np.hypot(xx - c[0], yy - c[1]) < 40)] = EYE
S[K == BONE] *= .55; S[K == FANG] *= .25; S[K == CLAW] = np.maximum(S[K == CLAW], .97); S[K == LID] = np.clip(S[K == LID] * 1.1 + .28, 0, 1)
yy, xx = np.mgrid[:H, :W]; head = np.hypot(xx - 698, (yy - 250) * 1.0) < 120
def gap(x, y, k): return 3.4 if k in (EYE, LID, FANG, CLAW) else 4.0 if head[y, x] else 4.2 if k == BONE else 4.9
Z = 4; im = Image.new("L", (W * Z, H * Z)); g = ImageDraw.Draw(im)
def swell(p, w):
    p = np.asarray(p); w = np.asarray(w)
    if len(p) < 3: return
    t = np.gradient(p, axis=0); t /= np.linalg.norm(t, axis=1)[:, None] + 1e-9; n = np.stack([-t[:, 1], t[:, 0]], 1) * w[:, None] / 2
    a, b = (p + n) * Z, (p - n) * Z
    for i in range(len(p) - 1):
        if w[i] > .05 or w[i + 1] > .05: g.polygon([tuple(a[i]), tuple(a[i + 1]), tuple(b[i + 1]), tuple(b[i])], fill=255)
def layer(turn, weight, least, long=lambda k: 900):
    """One set of lines, evenly spaced; `turn` crosses them."""
    cell = {}; C = 3.0; c, s = math.cos(turn), math.sin(turn)
    def near(x, y, d, own):
        n = int(d / C) + 1; a, b = int(x / C), int(y / C)
        return any((q[0] - x) ** 2 + (q[1] - y) ** 2 < d * d and (q[2] != own) for i in range(a - n, a + n + 1) for j in range(b - n, b + n + 1) for q in cell.get((i, j), ()))
    ys, xs = np.nonzero(on); order = rng.permutation(len(xs))[:60000]; seeds = [(xs[i], ys[i]) for i in order]; queue = []; num = 0
    while seeds or queue:
        x, y = queue.pop() if queue else seeds.pop(); xi, yi = int(x), int(y)
        if not (0 <= xi < W and 0 <= yi < H) or not on[yi, xi]: continue
        k = K[yi, xi]
        if (turn and (S[yi, xi] < least + (.16 if k == FUR else 0) or k in (FANG, BONE, CLAW, EYE, LID))) or near(x, y, gap(xi, yi, k), -1): continue
        num += 1; parts = []
        for sign in (1, -1):
            px, py, out, last = x, y, [], None; most = long(k) * rng.uniform(.5, 1.2)
            while len(out) < most:
                xi, yi = int(px), int(py)
                if not (0 <= xi < W and 0 <= yi < H) or K[yi, xi] != k or (turn and S[yi, xi] < least): break
                v = D[yi, xi]; v = np.array([v[0] * c - v[1] * s, v[0] * s + v[1] * c]); v /= np.linalg.norm(v) + 1e-9
                if last is None: v = v * sign
                elif v @ last < 0: v = -v
                if last is not None and v @ last < .55: break
                last = v; px += v[0] * 1.5; py += v[1] * 1.5
                if near(px, py, gap(min(max(int(px),0),W-1), min(max(int(py),0),H-1), k) * .62, num): break
                out.append((px, py))
            parts.append(out)
        p = parts[1][::-1] + [(x, y)] + parts[0]
        if len(p) < 5: continue
        for q in p: cell.setdefault((int(q[0] / C), int(q[1] / C)), []).append((q[0], q[1], num))
        for i in range(0, len(p), 5):
            a, b = p[max(0, i - 1)], p[min(len(p) - 1, i + 1)]; t = np.array([b[0] - a[0], b[1] - a[1]]); t /= np.linalg.norm(t) + 1e-9; d = gap(min(max(int(p[i][0]),0),W-1), min(max(int(p[i][1]),0),H-1), k) * 1.03
            queue += [(p[i][0] - t[1] * d, p[i][1] + t[0] * d), (p[i][0] + t[1] * d, p[i][1] - t[0] * d)]
        P = np.array(p); X, Y = np.clip(P[:, 0].astype(int), 0, W - 1), np.clip(P[:, 1].astype(int), 0, H - 1); sh = S[Y, X]
        sh = np.convolve(np.pad(sh, 2, mode="edge"), np.ones(5) / 5, "valid"); v = np.maximum(1 - sh, .22 if k == FUR else 0) if DARK else sh
        w = np.array([gap(a, b, k) for a, b in zip(X, Y)]) * weight * (.10 + .74 * v ** 1.25); w[v < .07] = 0
        e = np.minimum(1, np.minimum(np.arange(len(P)) + .4, len(P) - .6 - np.arange(len(P))) / (9 if k == FUR else 4)); swell(P + rng.normal(0, .06, P.shape), w * e)
layer(0, 1.0, 0, lambda k: 26 if k == FUR else 900)
if not DARK: layer(math.radians(58), .62, .62, lambda k: 24 if k == FUR else 400)
# black where it is deepest, and the outlines
Q = np.asarray(im.resize((W * 2, H * 2), Image.LANCZOS)).astype(float) / 255
up = lambda a, m=Image.BICUBIC: np.asarray(Image.fromarray(a.astype(np.float32)).resize((W * 2, H * 2), m))
deep = up(np.where((K == EYE) | (K == LID) & (S > .93), S, 0)) > .80
edge = np.zeros((H, W)); KK = K * on
for d in ((0, 1), (1, 0)): e = KK != np.roll(KK, d, (0, 1)); edge = np.maximum(edge, e * np.where((KK == FUR) & (np.roll(KK, d, (0, 1)) != EYE) & (np.roll(KK, d, (0, 1)) != LID) | (np.roll(KK, d, (0, 1)) == FUR) & (KK != EYE) & (KK != LID), .0, 1.0))
line = np.clip(up(blur(edge, .8)) * 2.6, 0, 1)
if DARK: Q = np.maximum(Q * ~deep, line * .9)
else: Q = np.maximum(np.maximum(Q, deep), line)
im = Image.fromarray((np.clip(Q, 0, 1) * 255).astype(np.uint8)); g = ImageDraw.Draw(im)
# loose hair over the outline of the fur
Z = 2; body = K == FUR; out = body & (blur(body.astype(float), 7) < .86)
ys, xs = np.nonzero(out)
for i in rng.permutation(len(xs))[:900]:
    x, y = float(xs[i]), float(ys[i]); v = D[ys[i], xs[i]].copy(); v /= np.linalg.norm(v) + 1e-9
    n = np.array([x - 698, (y - (250 if y < 345 else 420)) * .8]); n /= np.linalg.norm(n) + 1e-9; d = v * .75 + n * .75 + rng.normal(0, .15, 2); d /= np.linalg.norm(d); L = rng.uniform(11, 24); t = np.linspace(0, 1, 9)
    p = np.array([[x, y]]) + d[None] * (L * t)[:, None] + v[None] * (L * .35 * t * t)[:, None]; j = np.clip(p.astype(int), 0, [W - 1, H - 1]); 
    if K[j[-1, 1], j[-1, 0]] in (EYE, LID, FANG): continue
    swell(p, rng.uniform(1.0, 2.1) * (1 - t ** 1.5) * np.minimum(1, t * 4 + .3))
# the face by hand: eyes, nostrils, mouth and teeth
INK, PAPER = 255, 0
big = im.resize((W * 4, H * 4), Image.LANCZOS); g = ImageDraw.Draw(big); mask = Image.fromarray(((K == EYE) * 255).astype(np.uint8)).resize(big.size, Image.BICUBIC).point(lambda v: 255 * (v > 127)); face = Image.new("L", big.size, INK if DARK else PAPER); e = ImageDraw.Draw(face)
def disc(d, c, r, v, sq=1): d.ellipse([c[0] * 4 - r * 4, c[1] * 4 - r * 4 * sq, c[0] * 4 + r * 4, c[1] * 4 + r * 4 * sq], fill=v)
for sgn in (1, -1):
    c = at(.205 * sgn - .008, -.58, 1.068); disc(e, c, 18, PAPER if DARK else INK); disc(e, c, 16.4, INK if DARK else PAPER)
    for a in np.linspace(0, 2 * math.pi, 44, endpoint=False): e.line([tuple((c + np.array([math.cos(a), math.sin(a)]) * q) * 4) for q in (9, 14.5)], fill=PAPER if DARK else INK, width=4)
    disc(e, c, 9.6, PAPER if DARK else INK); disc(e, c + [-4.2, -3.6], 2.7, INK if DARK else PAPER)
big.paste(face, (0, 0), mask); g = ImageDraw.Draw(big); Z = 4
rim = np.asarray(mask).astype(float) / 255; rim = np.asarray(Image.fromarray(np.uint8(rim * 255)).filter(ImageFilter.MaxFilter(9))) > np.asarray(mask); big.paste(INK if not DARK else PAPER, (0, 0), Image.fromarray(np.uint8(rim * 255)))
xs_ = np.linspace(-.23, .23, 60); zs_ = .785 + .35 * np.clip(np.abs(xs_) - .05, 0, 1) ** 1.3 + .012 * np.exp(-(xs_ / .03) ** 2)
m = np.array([at(x, -.60 + 1.2 * x * x, z) for x, z in zip(xs_, zs_)]); w = 4.2 * (1 - np.abs(np.linspace(-1, 1, 60)) ** 3) + .4
def stroke(p, w, v):
    t = np.gradient(p, axis=0); t /= np.linalg.norm(t, axis=1)[:, None]; n = np.stack([-t[:, 1], t[:, 0]], 1) * np.asarray(w)[:, None] / 2; g.polygon([tuple(q * 4) for q in np.vstack([p + n, (p - n)[::-1]])], fill=v)
if DARK: stroke(m, w + 5, PAPER)
stroke(m, w, INK)
t = np.linspace(0, 1, 30)[:, None]
for sgn in (1, -1):
    a, b, c = at(.088 * sgn, -.68, .806), at(.090 * sgn, -.70, .74), at(.080 * sgn, -.68, .675); p = (1 - t) ** 2 * a + 2 * t * (1 - t) * b + t * t * c; k = 1 - t[:, 0] ** 1.8
    stroke(p + [0, .5], 9.6 * k + 3.0, PAPER if DARK else INK); stroke(p, 9.6 * k, INK if DARK else PAPER)
    q = at(.040 * sgn, -.72, .912); disc(g, q, 3.4, PAPER if DARK else INK, .75)
im = big.resize((W * 2, H * 2), Image.LANCZOS); im.save(OUT)
