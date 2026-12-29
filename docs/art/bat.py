"""Models the bat with Blender and renders what engrave.py needs: MODE=tone python bat.py tone.png 1400 24 110000 for the shade, and
MODE=flow python bat.py flow.png 1400 1 200 for the direction of the lines. Needs the packages bpy 5.2 and scikit-image."""
import math, os, sys
import numpy as np
import bpy
from mathutils import Vector, noise
from skimage.measure import marching_cubes

OUT = os.path.abspath(sys.argv[1]); WIDTH = int(sys.argv[2]) if len(sys.argv) > 2 else 800
SAMPLES = int(sys.argv[3]) if len(sys.argv) > 3 else 48
HAIRS = int(sys.argv[4]) if len(sys.argv) > 4 else 90000
rng = np.random.default_rng(3)
bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene; MODE = os.environ.get("MODE", "tone")

# ---------- materials
def material(name, **inputs):
    grey = {"skin": .30, "under": .10, "nose": .16, "bone": .95, "claw": .05}.get(name)
    if grey: inputs["Base_Color"] = (grey, grey, grey, 1); inputs.pop("Subsurface_Weight", None)
    m = bpy.data.materials.new(name); m.use_nodes = True
    p = m.node_tree.nodes["Principled BSDF"]
    for k, v in inputs.items(): p.inputs[k.replace("_", " ")].default_value = v
    return m, m.node_tree, p
SKIN = (0.075, 0.005, 0.008, 1)
skin, _, _ = material("skin", Base_Color=SKIN, Roughness=0.42, Subsurface_Weight=0.35, Subsurface_Radius=(0.5, 0.08, 0.05), Subsurface_Scale=0.12, Specular_IOR_Level=0.5)
under, _, _ = material("under", Base_Color=(0.05, 0.004, 0.006, 1), Roughness=0.8)
nose, _, _ = material("nose", Base_Color=(0.10, 0.010, 0.014, 1), Roughness=0.30, Coat_Weight=0.3, Coat_Roughness=0.2, Subsurface_Weight=0.2, Subsurface_Radius=(0.4, 0.08, 0.05), Subsurface_Scale=0.08)
bone, _, _ = material("bone", Base_Color=(0.86, 0.74, 0.62, 1), Roughness=0.25, Subsurface_Weight=0.4, Subsurface_Radius=(0.5, 0.3, 0.2), Subsurface_Scale=0.05, Coat_Weight=0.5)
claw, _, _ = material("claw", Base_Color=(0.02, 0.006, 0.007, 1), Roughness=0.22, Coat_Weight=0.4)

def membrane(name, colour, glow, wrinkle, across, vein):
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; N = t.nodes; L = t.links; N.clear()
    out = N.new("ShaderNodeOutputMaterial"); uv = N.new("ShaderNodeUVMap"); uv.uv_map = "UVMap"
    veins = N.new("ShaderNodeTexVoronoi"); veins.feature = "DISTANCE_TO_EDGE"; veins.inputs["Scale"].default_value = 8.5
    warp = N.new("ShaderNodeTexNoise"); warp.inputs["Scale"].default_value = 5; add = N.new("ShaderNodeMixRGB"); add.inputs[0].default_value = 0.22
    L.new(uv.outputs[0], warp.inputs["Vector"]); L.new(uv.outputs[0], add.inputs[1]); L.new(warp.outputs["Color"], add.inputs[2]); L.new(add.outputs[0], veins.inputs["Vector"])
    ramp = N.new("ShaderNodeValToRGB"); ramp.color_ramp.elements[0].position = 0.0; ramp.color_ramp.elements[1].position = 0.035
    ramp.color_ramp.elements[0].color = (vein, vein, vein, 1); L.new(veins.outputs["Distance"], ramp.inputs[0])
    blot = N.new("ShaderNodeTexNoise"); blot.inputs["Scale"].default_value = 3; blot.inputs["Detail"].default_value = 6; L.new(uv.outputs[0], blot.inputs["Vector"])
    br = N.new("ShaderNodeMapRange"); br.inputs["From Min"].default_value = 0.3; br.inputs["From Max"].default_value = 0.7; br.inputs["To Min"].default_value = 0.55; br.inputs["To Max"].default_value = 1.1; L.new(blot.outputs[0], br.inputs[0])
    mul = N.new("ShaderNodeMath"); mul.operation = "MULTIPLY"; L.new(ramp.outputs[0], mul.inputs[0]); L.new(br.outputs[0], mul.inputs[1])
    # thicker and darker along the bones
    sep = N.new("ShaderNodeSeparateXYZ"); L.new(uv.outputs[0], sep.inputs[0]); pp = N.new("ShaderNodeMath"); pp.operation = "PINGPONG"; pp.inputs[1].default_value = across / 2; L.new(sep.outputs[1], pp.inputs[0])
    er = N.new("ShaderNodeMapRange"); er.interpolation_type = "SMOOTHSTEP"; er.inputs["From Min"].default_value = 0; er.inputs["From Max"].default_value = across * 0.46; er.inputs["To Min"].default_value = 0.10; er.inputs["To Max"].default_value = 1; L.new(pp.outputs[0], er.inputs[0])
    mul0 = mul; mul = N.new("ShaderNodeMath"); mul.operation = "MULTIPLY"; L.new(mul0.outputs[0], mul.inputs[0]); L.new(er.outputs[0], mul.inputs[1])
    def tint(c):
        x = N.new("ShaderNodeVectorMath"); x.operation = "SCALE"; x.inputs[0].default_value = c; L.new(mul.outputs[0], x.inputs["Scale"]); return x.outputs[0]
    fine = N.new("ShaderNodeTexNoise"); fine.inputs["Scale"].default_value = 1; fine.inputs["Detail"].default_value = 5
    stretch = N.new("ShaderNodeVectorMath"); stretch.operation = "MULTIPLY"; stretch.inputs[1].default_value = (4, 38, 1); L.new(uv.outputs[0], stretch.inputs[0]); L.new(stretch.outputs[0], fine.inputs["Vector"])
    bump = N.new("ShaderNodeBump"); bump.inputs["Strength"].default_value = wrinkle; bump.inputs["Distance"].default_value = 0.03; L.new(fine.outputs[0], bump.inputs["Height"])
    d = N.new("ShaderNodeBsdfDiffuse"); L.new(tint(colour), d.inputs[0]); L.new(bump.outputs[0], d.inputs["Normal"])
    tr = N.new("ShaderNodeBsdfTranslucent"); L.new(tint(glow), tr.inputs[0]); L.new(bump.outputs[0], tr.inputs["Normal"])
    g = N.new("ShaderNodeBsdfGlossy"); g.inputs["Roughness"].default_value = 0.38; g.inputs[0].default_value = (0.6, 0.6, 0.6, 1); L.new(bump.outputs[0], g.inputs["Normal"])
    a = N.new("ShaderNodeMixShader"); a.inputs[0].default_value = 0.62; L.new(d.outputs[0], a.inputs[1]); L.new(tr.outputs[0], a.inputs[2])
    fr = N.new("ShaderNodeFresnel"); fr.inputs[0].default_value = 1.35; L.new(bump.outputs[0], fr.inputs["Normal"])
    b = N.new("ShaderNodeMixShader"); L.new(fr.outputs[0], b.inputs[0]); L.new(a.outputs[0], b.inputs[1]); L.new(g.outputs[0], b.inputs[2]); L.new(b.outputs[0], out.inputs[0])
    return m
wing_skin = membrane("wing", (0.42, 0.42, 0.42), (0.30, 0.30, 0.30), 0.75, 0.9, 0.45)
ear_skin = membrane("ear", (0.35, 0.35, 0.35), (0.35, 0.35, 0.35), 0.15, 0.7, 0.70)

def fur_material():
    m = bpy.data.materials.new("fur"); m.use_nodes = True; t = m.node_tree; N = t.nodes; L = t.links; N.clear()
    out = N.new("ShaderNodeOutputMaterial"); h = N.new("ShaderNodeBsdfHairPrincipled"); info = N.new("ShaderNodeHairInfo"); r = N.new("ShaderNodeValToRGB")
    e = r.color_ramp.elements; e[0].color = (0.03, 0.03, 0.03, 1); e[0].position = 0.05; e[1].color = (0.55, 0.55, 0.55, 1); e[1].position = 1.0
    x = e.new(0.55); x.color = (0.16, 0.16, 0.16, 1)
    L.new(info.outputs["Intercept"], r.inputs[0]); L.new(r.outputs[0], h.inputs["Color"])
    h.inputs["Roughness"].default_value = 0.34; h.inputs["Radial Roughness"].default_value = 0.45;
    L.new(h.outputs[0], out.inputs[0]); return m
fur = fur_material()

# ---------- helpers
def mesh(name, verts, faces, mat, smooth=True, uv=None, sub=0, flow=None, kind=0.5):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(map(float, v)) for v in verts], [], [tuple(map(int, f)) for f in faces]); me.materials.append(mat)
    if smooth: me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    if uv is not None:
        lay = me.uv_layers.new(name="UVMap"); idx = np.empty(len(me.loops), int); me.loops.foreach_get("vertex_index", idx); lay.data.foreach_set("uv", np.asarray(uv, float)[idx].ravel())
    if flow is None: flow = np.tile([1.0, 0, 0], (len(verts), 1))
    f = np.asarray(flow, float); a = me.attributes.new("flow", "FLOAT_COLOR", "POINT"); q = f[:, [0, 2]] / (np.linalg.norm(f, axis=1)[:, None] + 1e-9)
    a.data.foreach_set("color", np.column_stack([q * .5 + .5, np.full(len(q), kind), np.ones(len(q))]).astype(np.float32).ravel())
    o = bpy.data.objects.new(name, me); S.collection.objects.link(o)
    if sub: s = o.modifiers.new("s", "SUBSURF"); s.levels = s.render_levels = sub
    return o
def tube(name, pts, radii, mat, sides=16):
    P = np.asarray(pts, float); n = len(P); T = np.gradient(P, axis=0); T /= np.linalg.norm(T, axis=1)[:, None]; V, F = [], []
    ref = np.array([0, 1.0, 0]) if abs(T[0][1]) < 0.9 else np.array([1.0, 0, 0])
    for p, t, r in zip(P, T, radii):
        a = np.cross(t, ref); a /= np.linalg.norm(a); b = np.cross(t, a)
        V += [p + r * (a * math.cos(q) + b * math.sin(q)) for q in np.linspace(0, 2 * math.pi, sides, endpoint=False)]
    for i in range(n - 1):
        for j in range(sides): k = (j + 1) % sides; F.append((i * sides + j, i * sides + k, (i + 1) * sides + k, (i + 1) * sides + j))
    F += [tuple(range(sides))[::-1], tuple((n - 1) * sides + j for j in range(sides))]
    return mesh(name, V, F, mat, flow=np.repeat(T, sides, 0), kind={"finger": .5, "fang": .7, "mouth": .9, "claw": .9, "toeclaw": .9, "rim": .5}.get(name, .5))
def bez(a, b, c, n=40):
    t = np.linspace(0, 1, n)[:, None]; return (1 - t) ** 2 * np.array(a) + 2 * t * (1 - t) * np.array(b) + t ** 2 * np.array(c)
def grid(P, mat, name, uvscale=(1, 1), sub=1):
    n, m, _ = P.shape; F = [(i * m + j, i * m + j + 1, (i + 1) * m + j + 1, (i + 1) * m + j) for i in range(n - 1) for j in range(m - 1)]
    uv = [(i / (n - 1) * uvscale[0], j / (m - 1) * uvscale[1]) for i in range(n) for j in range(m)]
    return mesh(name, P.reshape(-1, 3), F, mat, uv=uv, sub=sub, flow=np.gradient(P, axis=0 if name == "ear" else 1).reshape(-1, 3), kind={"ear": .4, "lid": .6}.get(name, .3))
def smoothstep(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)

# ---------- body and head as one soft volume
def ell(p, c, r, rot=0.0):
    q = p - np.array(c)
    if rot: s, k = math.sin(rot), math.cos(rot); q = np.stack([q[..., 0] * k + q[..., 2] * s, q[..., 1], -q[..., 0] * s + q[..., 2] * k], -1)
    r = np.array(r); d = np.linalg.norm(q / r, axis=-1); return (d - 1) * r.min() * 0.5 + (np.linalg.norm(q, axis=-1) * (1 - 1 / np.maximum(d, 1e-6))) * 0.5
def join(a, b, k): h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1); return b * (1 - h) + a * h - k * h * (1 - h)
def cut(a, b, k): return -join(-a, b, k)
EYE = np.array([0.205, -0.455, 1.075]); ER = 0.128
def shape(p):
    q = p.copy(); q[..., 0] = np.abs(q[..., 0])
    d = ell(q, (0, -0.08, 1.02), (0.50, 0.44, 0.43))
    d = join(d, ell(q, (0.24, -0.30, 0.86), (0.20, 0.18, 0.17)), 0.12)      # cheeks
    d = join(d, ell(q, (0, -0.50, 0.87), (0.17, 0.17, 0.125)), 0.10)       # muzzle
    d = join(d, ell(q, (0.085, -0.60, 0.845), (0.10, 0.09, 0.085)), 0.04)  # lips
    d = join(d, ell(q, (0, -0.50, 0.745), (0.13, 0.13, 0.06)), 0.05)       # chin
    d = join(d, ell(q, (0.20, -0.44, 1.215), (0.21, 0.115, 0.05), 0.50), 0.06)  # brows, lower inside
    d = cut(d, ell(q, EYE + np.array([0, -0.05, 0]), (0.125, 0.14, 0.105)), 0.03)
    d = join(d, ell(q, (0, 0.08, 0.34), (0.40, 0.33, 0.36)), 0.20); d = join(d, ell(q, (0, 0.10, 0.10), (0.21, 0.22, 0.40)), 0.20)
    d = join(d, ell(q, (0.30, 0.10, 0.48), (0.24, 0.22, 0.20)), 0.15)      # shoulders
    d = join(d, ell(q, (0.10, 0.02, -0.17), (0.09, 0.12, 0.13)), 0.12)     # thighs
    return d
R = 0.018; lo, hi = np.array([-0.85, -0.95, -0.62]), np.array([0.85, 0.75, 1.7])
ax = [np.arange(a, b, R) for a, b in zip(lo, hi)]; vol = shape(np.stack(np.meshgrid(*ax, indexing="ij"), -1))
V, F, _, _ = marching_cubes(vol, 0.0, spacing=(R,) * 3); V += lo
def grad(p):
    e = 0.004; g = np.stack([shape(p + d) - shape(p - d) for d in np.eye(3) * e], -1); return g / np.linalg.norm(g, axis=-1, keepdims=True)

# ---------- fur
def bald(p):
    """0 where no hair grows, up to 1."""
    q = p.copy(); q[:, 0] = np.abs(q[:, 0])
    eye = smoothstep(0.118, 0.19, np.linalg.norm((q - EYE) * [1, 0.8, 1.05], axis=1))
    snout = smoothstep(0.10, 0.24, np.linalg.norm((q - [0, -0.66, 0.91]) * [1, 1, 1.15], axis=1))
    mouth = smoothstep(0.015, 0.06, np.abs(q[:, 2] - (0.785 + 0.35 * np.clip(q[:, 0] - 0.05, 0, 1) ** 1.3)) + 3 * np.clip(-0.42 - q[:, 1], None, 0) * -1 + 2 * np.clip(q[:, 0] - 0.2, 0, None))
    return np.minimum(np.minimum(eye, snout), mouth)
def comb(P, nrm):
    head = smoothstep(0.55, 0.75, P[:, 2]); down = np.stack([P[:, 0] * 0.5, 0.15 + 0 * P[:, 0], -np.ones(len(P))], 1); out = P - np.array([0, -0.62, 0.95]); out /= np.linalg.norm(out, axis=1)[:, None]
    f = down * (1 - head)[:, None] + out * head[:, None]; return f - nrm * (f * nrm).sum(1)[:, None]
mesh("body", V, F[:, ::-1], under, flow=comb(V, grad(V)), kind=.2)
A, B, C = V[F[:, 0]], V[F[:, 1]], V[F[:, 2]]; area = np.linalg.norm(np.cross(B - A, C - A), axis=1)
def hairs(n, long, thick, wild, pts=7):
    f = rng.choice(len(F), n, p=area / area.sum()); u, v = rng.random((2, n)); fl = u + v > 1; u[fl], v[fl] = 1 - u[fl], 1 - v[fl]
    P = A[f] + (B[f] - A[f]) * u[:, None] + (C[f] - A[f]) * v[:, None]; nrm = grad(P); b = bald(P)
    keep = b > 0.03; P, nrm, b = P[keep], nrm[keep], b[keep]; n = len(P)
    head = smoothstep(0.55, 0.75, P[:, 2]); face = head * smoothstep(-0.1, -0.35, P[:, 1])
    down = np.stack([P[:, 0] * 0.5, 0.15 + 0 * P[:, 0], -np.ones(n)], 1)                       # body hair falls down
    out = P - np.array([0, -0.62, 0.95]); out /= np.linalg.norm(out, axis=1)[:, None]           # face hair runs back from the nose
    flow = down * (1 - head)[:, None] + out * head[:, None]; flow -= nrm * (flow * nrm).sum(1)[:, None]; flow /= np.linalg.norm(flow, axis=1)[:, None] + 1e-6
    ruff = np.exp(-((P[:, 2] - 0.62) / 0.13) ** 2) * (P[:, 1] < 0.25)                           # a thick collar under the chin
    L = long * (1 - 0.62 * face + 0.55 * ruff) * (0.30 + 0.70 * b) * (0.45 + 0.55 * smoothstep(-0.25, 0.25, P[:, 2])) * rng.uniform(0.6, 1.15, n)
    clump = np.array([noise.noise_vector(Vector(p * 7)) for p in P]) * 0.55 + np.array([noise.noise_vector(Vector(p * 19)) for p in P]) * 0.35
    dirn = nrm * (0.62 + 0.25 * ruff)[:, None] + flow * 0.85 + clump * wild + rng.normal(0, 0.10 * wild + 0.05, (n, 3)); dirn /= np.linalg.norm(dirn, axis=1)[:, None]
    bend = flow * 0.75 + np.array([0, 0, -0.30]) + clump * 0.5 * wild
    t = np.linspace(0, 1, pts); X = P[:, None] - nrm[:, None] * 0.01 + L[:, None, None] * (dirn[:, None] * t[None, :, None] + bend[:, None] * (t ** 2)[None, :, None] * 0.5)
    c = bpy.data.hair_curves.new("fur"); c.add_curves([pts] * n); c.position_data.foreach_set("vector", X.astype(np.float32).ravel())
    r = c.attributes.new("radius", "FLOAT", "POINT"); r.data.foreach_set("value", (thick * (1 - t ** 1.6 * 0.92)[None] * np.ones((n, 1))).astype(np.float32).ravel())
    c.materials.append(fur); o = bpy.data.objects.new("fur", c); S.collection.objects.link(o)
hairs(HAIRS, 0.13, 0.0021, 0.8)
hairs(HAIRS // 14, 0.20, 0.0020, 1.3)

# ---------- eyes with heavy lids
def ball(name, c, r, mat, seg=64):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=seg // 2, radius=1, location=c); o = bpy.context.object; o.scale = (r, r, r) if np.isscalar(r) else r; o.data.materials.append(mat); bpy.ops.object.shade_smooth(); return o
def eye_material(side):
    m, t, p = material(f"eye{side}", Roughness=0.06, Coat_Weight=1.0, Coat_Roughness=0.0); N, L = t.nodes, t.links
    geo = N.new("ShaderNodeNewGeometry"); dot = N.new("ShaderNodeVectorMath"); dot.operation = "DOT_PRODUCT"
    look = Vector((-0.10 * side + 0.02, -1, -0.03)).normalized(); dot.inputs[1].default_value = look; L.new(geo.outputs["Normal"], dot.inputs[0])
    r = N.new("ShaderNodeValToRGB"); e = r.color_ramp.elements
    e[0].position, e[0].color = 0.60, (0.9, 0.9, 0.9, 1); e[1].position, e[1].color = 0.70, (0.25, 0.25, 0.25, 1)
    for pos, col in [(0.86, (0.7, 0.7, 0.7, 1)), (0.905, (0.9, 0.9, 0.9, 1)), (0.918, (0.004, 0.001, 0.001, 1))]: x = e.new(pos); x.color = col
    L.new(dot.outputs["Value"], r.inputs[0]); L.new(r.outputs[0], p.inputs["Base Color"]); L.new(r.outputs[0], p.inputs["Emission Color"]); p.inputs["Emission Strength"].default_value = 0.35
    return m
for s in (1, -1):
    c = EYE * [s, 1, 1]; ball("eye", c, ER, eye_material(s))
    for top in (True, False):       # lids: parts of a slightly larger ball
        n, m = 26, 48; P = np.zeros((n, m, 3)); r = ER * 1.045
        for j, az in enumerate(np.linspace(-1.75, 1.75, m)):
            edge = (0.16 + 0.44 * math.sin(az) - 0.10 * az * az / 3) if top else (-0.46 + 0.20 * az * az / 3 + 0.06 * math.sin(az))
            for i, k in enumerate(np.linspace(0, 1, n)):
                el = edge + k * ((1.5 if top else -1.5) - edge); rr = r * (1 - 0.05 * (1 - k) ** 8)
                P[i, j] = [rr * math.cos(el) * math.sin(az) * s, -rr * math.cos(el) * math.cos(az), rr * math.sin(el)]
        o = grid(P + c, skin, "lid"); so = o.modifiers.new("t", "SOLIDIFY"); so.thickness = 0.012; so.offset = 0

# ---------- nose, mouth, teeth
nose_parts = [((0, -0.695, 0.925), (0.062, 0.040, 0.045)), ((0.045, -0.683, 0.915), (0.036, 0.034, 0.034)), ((-0.045, -0.683, 0.915), (0.036, 0.034, 0.034)), ((0, -0.665, 0.985), (0.030, 0.026, 0.062))]
def nshape(p):
    d = None
    for c, r in nose_parts: e = ell(p, c, r); d = e if d is None else join(d, e, 0.03)
    q = p.copy(); q[..., 0] = np.abs(q[..., 0]); return cut(d, ell(q, (0.040, -0.722, 0.912), (0.015, 0.03, 0.011), -0.5), 0.012)
ax = [np.arange(a, b, 0.004) for a, b in zip((-0.12, -0.80, 0.85), (0.12, -0.58, 1.08))]
nv, nf, _, _ = marching_cubes(nshape(np.stack(np.meshgrid(*ax, indexing="ij"), -1)), 0, spacing=(0.004,) * 3); mesh("nose", nv + [-0.12, -0.80, 0.85], nf[:, ::-1], nose, kind=.6)
def front(x, z):
    ys = np.linspace(-0.95, 0, 500); d = shape(np.stack([np.full(500, x), ys, np.full(500, z)], -1)); i = np.argmax(d < 0); return ys[i]
xs = np.linspace(-0.23, 0.23, 60); zs = 0.785 + 0.35 * np.clip(np.abs(xs) - 0.05, 0, 1) ** 1.3 + 0.012 * np.exp(-(xs / 0.03) ** 2)
tube("mouth", [(x, front(x, z) + 0.004, z) for x, z in zip(xs, zs)], 0.011 * (1 - (np.abs(xs) / 0.235) ** 4) + 0.001, claw)
for s in (1, -1):
    x = 0.088 * s; y = front(x, 0.79) - 0.004; tube("fang", bez((x, y + 0.012, 0.808), (x, y - 0.014, 0.75), (x * 0.94, y + 0.006, 0.688), 24), 0.021 * (1 - np.linspace(0, 1, 24) ** 1.7) + 0.001, bone)

# ---------- ears
for s in (1, -1):
    base = np.array([0.27 * s, -0.02, 1.33]); up = np.array([0.36 * s, 0.05, 1.0]); up /= np.linalg.norm(up)
    face = np.array([0.22 * s, -1, 0.10]); face -= up * (face @ up); face /= np.linalg.norm(face); side = np.cross(up, face)
    n, m = 48, 33; P = np.zeros((n, m, 3))
    for i, u in enumerate(np.linspace(0, 1, n)):
        w = 0.255 * (math.sin(math.pi * min(1, (u * 0.80 + 0.20))) ** 0.75) * (1 - 0.15 * u) + 0.004; 
        for j, v in enumerate(np.linspace(-1, 1, m)):
            cup = 0.20 * (1 - 0.65 * u) * (1 - v * v); ridge = 0.007 * math.sin(u * 34) * (1 - v * v) * smoothstep(0.1, 0.3, u) * smoothstep(1, .75, u)
            P[i, j] = base + up * (u * 0.86 - 0.12 - 0.05 * v * v * (1 - u)) + side * (v * w + 0.07 * s * u * u * 0) - face * (cup + ridge - 0.10) + np.array([0.05 * s * u * u, 0.05 * u * u, 0])
    o = grid(P, ear_skin, "ear", (1.3, 0.7)); so = o.modifiers.new("t", "SOLIDIFY"); so.thickness = 0.014
    for e in (0, -1): tube("rim", P[2:, e], np.linspace(0.016, 0.007, n - 2), skin)
    # hair that leaves the ear at its base and along the edges
    H = []; 
    for _ in range(5200):
        i = min(n - 2, int(rng.beta(1, 2.6) * n)); j = int(np.clip(round((m - 1) * (rng.beta(0.45, 0.45))), 0, m - 1)); p = P[i, j] + rng.normal(0, 0.012, 3); k = (1 - i / n)
        d = up * 0.8 + side * (0.9 * (1 if j > m / 2 else -1)) * (0.4 if 6 < j < m - 7 else 0.8) + face * 0.35 + rng.normal(0, 0.22, 3); d /= np.linalg.norm(d); l = (0.035 + 0.10 * k ** 2) * rng.uniform(0.6, 1.2)
        H.append([p + d * l * t + up * l * 0.35 * t * t for t in np.linspace(0, 1, 5)])
    H = np.array(H, np.float32); c = bpy.data.hair_curves.new("earfur"); c.add_curves([5] * len(H)); c.position_data.foreach_set("vector", H.ravel())
    r = c.attributes.new("radius", "FLOAT", "POINT"); r.data.foreach_set("value", np.tile(0.0019 * (1 - np.linspace(0, 1, 5) ** 1.6 * .9), len(H)).astype(np.float32)); c.materials.append(fur); S.collection.objects.link(bpy.data.objects.new("earfur", c))

# ---------- wings
def wing(s, lift):
    def at(x, y, z): return np.array([x, y, z + lift * max(0, x - 0.3)])
    SH, EL, WR = at(0.36, 0.12, 0.52), at(0.98, 0.22, 0.30), at(1.46, 0.02, 1.12)
    tips = [at(2.95, 0.30, 1.38), at(2.72, 0.12, 0.10), at(1.98, 0.10, -0.52), at(1.18, 0.14, -0.62)]
    mids = [at(2.25, 0.02, 1.62), at(2.42, -0.12, 0.86), at(1.95, -0.14, 0.42), at(1.42, -0.08, 0.30)]
    hip = at(0.17, 0.16, -0.16); X = np.array([s, 1, 1])
    n, m = 40, 25; paths = [bez(WR, b, c, n) for b, c in zip(mids, tips)]
    arm = np.vstack([bez(WR, (WR + EL) / 2 + [0.02, 0.05, -0.02], EL, 16)[:-1], bez(EL, (EL + SH) / 2 + [0, 0.04, -0.05], SH, 13)[:-1], bez(SH, (SH + hip) / 2 + [0.02, 0.0, 0], hip, n - 27)])
    us = np.linspace(0, 1, n)
    for k, (a, b, sc, bulge) in enumerate([(paths[0], paths[1], 0.16, 0.16), (paths[1], paths[2], 0.17, 0.15), (paths[2], paths[3], 0.17, 0.13), (paths[3], arm, 0.20, 0.16)]):
        P = np.zeros((n, m, 3))
        for i, u in enumerate(us):
            for j, v in enumerate(np.linspace(0, 1, m)):
                w = 4 * v * (1 - v); q = u * (1 - sc * w * u ** 1.5); f = q * (n - 1); i0 = min(n - 2, int(f)); g = f - i0
                p = (a[i0] * (1 - g) + a[i0 + 1] * g) * (1 - v) + (b[i0] * (1 - g) + b[i0 + 1] * g) * v
                P[i, j] = (p + np.array([0, bulge * w * math.sin(math.pi * min(1, 0.15 + u * 0.75)), 0]) + np.array([0, 0.012 * math.sin(v * 21 + k) * u * w, 0])) * X
        grid(P, wing_skin, "membrane", (2.0, 0.9), 1)
        edge = P[-1]; tube("hem", edge, np.full(len(edge), 0.007), skin, 8)
    P = np.array([[((arm[:28][int(i * 27 / 23)] * (1 - v) + (WR * (1 - i / 23) + SH * i / 23 + [0, -0.02, -0.16 * math.sin(math.pi * i / 23)]) * v)) * X for v in np.linspace(0, 1, 12)] for i in range(24)]); grid(P, wing_skin, "front", (1, 0.5), 1)
    def knuckles(t, base, *at_): return base * (1 - 0.72 * t) + sum(0.35 * base * np.exp(-((t - a) / 0.035) ** 2) for a in at_)
    for p, th in zip(paths, (0.036, 0.034, 0.031, 0.031)): t = np.linspace(0, 1, n); tube("finger", p * X, knuckles(t, th, 0.36, 0.68), skin)
    upper, fore = bez(SH - [0.12, 0, 0], (EL + SH) / 2 + [0, 0.04, -0.05], EL, 30), bez(EL, (WR + EL) / 2 + [0.02, 0.05, -0.02], WR, 40)
    tube("upper", upper * X, np.linspace(0.085, 0.056, 30), skin); tube("fore", fore * X, 0.050 - 0.012 * np.sin(np.linspace(0, math.pi, 40)), skin); ball("elbow", EL * X, 0.058, skin, 32); ball("wrist", WR * X, 0.054, skin, 32)
    tube("thumb", bez(WR * X, (WR + [-0.03, -0.09, 0.13]) * X, (WR + [0.02, -0.13, 0.20]) * X, 20), np.linspace(0.032, 0.022, 20), skin)
    tube("claw", bez((WR + [0.02, -0.13, 0.19]) * X, (WR + [0.06, -0.17, 0.30]) * X, (WR + [0.15, -0.19, 0.27]) * X, 20), 0.023 * (1 - np.linspace(0, 1, 20) ** 1.6) + 0.001, claw)
    # fur that runs out over the arm
    H = []
    for _ in range(9000):
        t = rng.beta(0.8, 1.9); i = min(28, int(t * 29)); ang = rng.uniform(0, 2 * math.pi); rad = 0.085 - 0.029 * t
        nrm = np.array([0, math.cos(ang), math.sin(ang)]); p = upper[i] + (upper[i + 1] - upper[i]) * rng.random() + nrm * rad * 0.9; d = nrm * 0.55 + np.array([0.75, 0, -0.35]) + rng.normal(0, 0.2, 3); d /= np.linalg.norm(d); l = 0.12 * (1 - 0.75 * t) * rng.uniform(0.6, 1.1)
        H.append([(p + d * l * q + np.array([0, 0, -0.3]) * l * q * q) * X for q in np.linspace(0, 1, 6)])
    H = np.array(H, np.float32); c = bpy.data.hair_curves.new("armfur"); c.add_curves([6] * len(H)); c.position_data.foreach_set("vector", H.ravel())
    r = c.attributes.new("radius", "FLOAT", "POINT"); r.data.foreach_set("value", np.tile(0.0021 * (1 - np.linspace(0, 1, 6) ** 1.6 * .9), len(H)).astype(np.float32)); c.materials.append(fur); S.collection.objects.link(bpy.data.objects.new("armfur", c))
wing(1, 0.27); wing(-1, 0.17)

# ---------- feet
for s in (1, -1):
    a = np.array([0.11 * s, -0.06, -0.27]); tube("leg", bez(a, a + [0.02 * s, -0.02, -0.08], a + [0.02 * s, -0.10, -0.13], 14), np.linspace(0.05, 0.034, 14), skin)
    for k in (-1, 0, 1):
        b = a + [0.02 * s + 0.028 * k, -0.10, -0.13]; e = b + [0.035 * k, -0.09, -0.03]; tube("toe", bez(b, b + [0.02 * k, -0.06, 0.02], e, 12), np.linspace(0.022, 0.016, 12), skin)
        tube("toeclaw", bez(e, e + [0.01 * k, -0.05, -0.005], e + [0.012 * k, -0.06, -0.075], 14), 0.016 * (1 - np.linspace(0, 1, 14) ** 1.6) + 0.001, claw)

# ---------- light and camera
def area_light(pos, to, size, power, colour):
    l = bpy.data.lights.new("l", "AREA"); l.size = size; l.energy = power; l.color = colour; o = bpy.data.objects.new("l", l); o.location = pos; o.rotation_euler = (Vector(to) - Vector(pos)).to_track_quat("-Z", "Y").to_euler(); S.collection.objects.link(o)
mid = (0, 0, 0.6)
area_light((-3.4, -4.0, 4.2), mid, 1.2, 900, (1, 1, 1)); area_light((3.0, 3.0, 2.6), mid, 2.0, 160, (1, 1, 1)); area_light((0.5, -6, 0.2), mid, 3, 60, (1, 1, 1))
w = bpy.data.worlds.new("w"); S.world = w; w.use_nodes = True; w.node_tree.nodes["Background"].inputs[0].default_value = (0.3, 0.3, 0.3, 1); w.node_tree.nodes["Background"].inputs[1].default_value = 0.35
cam = bpy.data.cameras.new("c"); cam.lens = 68; o = bpy.data.objects.new("c", cam); o.location = (0.35, -12.6, 1.05); o.rotation_euler = (Vector((0.02, 0, 0.70)) - o.location).to_track_quat("-Z", "Y").to_euler(); S.collection.objects.link(o); S.camera = o
S.render.engine = "CYCLES"; S.cycles.samples = SAMPLES; S.cycles.use_denoising = True; S.cycles.max_bounces = 10; S.cycles.transmission_bounces = 6; S.cycles.sample_clamp_indirect = 4
S.render.film_transparent = True; S.render.resolution_x = WIDTH; S.render.resolution_y = int(WIDTH * 0.46); S.render.image_settings.color_mode = "RGBA"; S.render.image_settings.color_depth = "16"
S.view_settings.view_transform = "AgX"; S.view_settings.look = "AgX - Medium High Contrast"; S.view_settings.exposure = 0.35
if len(sys.argv) > 5:  # x0,x1,y0,y1 of the picture to render alone
    b = list(map(float, sys.argv[5].split(","))); S.render.use_border = S.render.use_crop_to_border = True; S.render.border_min_x, S.render.border_max_x, S.render.border_min_y, S.render.border_max_y = b
if MODE == "flow":
    m = bpy.data.materials.new("f"); m.use_nodes = True; t = m.node_tree; t.nodes.clear(); a = t.nodes.new("ShaderNodeAttribute"); a.attribute_name = "flow"; e = t.nodes.new("ShaderNodeEmission"); o = t.nodes.new("ShaderNodeOutputMaterial"); t.links.new(a.outputs["Color"], e.inputs[0]); t.links.new(e.outputs[0], o.inputs[0])
    for ob in S.objects:
        if ob.type == "CURVES": ob.hide_render = True
        elif ob.type == "MESH":
            if not ob.data.materials: ob.data.materials.append(m)
            if "flow" not in ob.data.attributes:       # balls: rings around the line of sight
                n = len(ob.data.vertices); co = np.empty(n * 3); ob.data.vertices.foreach_get("co", co); co = co.reshape(-1, 3); q = np.stack([-co[:, 2], co[:, 0]], 1); q /= np.linalg.norm(q, axis=1)[:, None] + 1e-6
                k = .8 if ob.name.startswith("eye") else .5; at = ob.data.attributes.new("flow", "FLOAT_COLOR", "POINT"); at.data.foreach_set("color", np.column_stack([q * .5 + .5, np.full(n, k), np.ones(n)]).astype(np.float32).ravel())
            for i in range(len(ob.data.materials)): ob.data.materials[i] = m
    S.cycles.use_denoising = False; S.cycles.pixel_filter_type = "BOX"; S.view_settings.view_transform = "Raw"; S.view_settings.look = "None"; S.view_settings.exposure = 0
S.render.filepath = OUT; bpy.ops.render.render(write_still=True)
