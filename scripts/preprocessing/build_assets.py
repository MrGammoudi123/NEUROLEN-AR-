#!/usr/bin/env python3
"""NeuroLens asset pipeline.

Sources -> runtime assets (see docs/ASSET_SOURCES.md):
  BodyParts3D 4.0 OBJ (LPS mm)  -> per-structure GLB with baked AO + 1 mm label NIfTI (RAS)
  MNI ICBM152 2009c symmetric   -> uint8 T1/T2/tissue NIfTI + cortex surface GLB

Model frame used by GLB files (millimetres, proper rotation of RAS):
  X = -R (patient's left is +X), Y = S, Z = A ; origin at RAS (0, 100, 1540).
"""
import sys, os, glob, json, gzip, zipfile, hashlib, datetime
import numpy as np, trimesh, nibabel as nib, fast_simplification
from scipy import ndimage
from skimage import measure

SRC = sys.argv[1] if len(sys.argv) > 1 else '/tmp/src'
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
PUB = os.path.join(ROOT, 'public')
for d in ('models', 'volumes', 'data', 'licenses'):
    os.makedirs(os.path.join(PUB, d), exist_ok=True)
ORIGIN_RAS = np.array([0.0, 100.0, 1540.0])
RNG = np.random.default_rng(7)

# ---------------------------------------------------------------- BodyParts3D
FILES = {}
for f in glob.glob(SRC + '/**/FJ*.obj', recursive=True):
    FILES.setdefault(os.path.basename(f)[:-4], f)
CONCEPT = {}
for fn in ('partof_element_parts.txt', 'isa_element_parts.txt'):
    for line in open(os.path.join(SRC, fn)).read().splitlines()[1:]:
        fma, name, fj = line.split('\t')[:3]
        CONCEPT.setdefault(name, (fma, set()))[1].add(fj)

def els(name):
    return sorted(CONCEPT[name][1])

def load_ras(ids):
    """Load OBJ elements (LPS mm) and convert to RAS mm."""
    parts = []
    for i in ids:
        m = trimesh.load(FILES[i], process=False, force='mesh')
        v = np.asarray(m.vertices, float) * [-1, -1, 1]
        parts.append(trimesh.Trimesh(v, m.faces, process=False))
    m = trimesh.util.concatenate(parts)
    m.merge_vertices()
    return m

def ras_to_model(v):
    q = np.asarray(v) - ORIGIN_RAS
    return np.stack([-q[..., 0], q[..., 2], q[..., 1]], -1)

# id, name, latin, group, side, parent, color, fj elements, description
S = []
def add(id, name, latin, group, side, parent, color, ids, desc, concept=None):
    S.append(dict(id=id, name=name, latin=latin, group=group, side=side, parent=parent,
                  color=color, ids=ids, desc=desc, concept=concept))

def pair(base, name, latin, group, parent, colors, concept, desc):
    for side, col in zip(('left', 'right'), colors):
        c = concept.format(side)
        add(f'{base}_{side[0]}', f'{side.title()} {name}', latin, group, side, parent, col, els(c), desc, c)

def mid(id, name, latin, group, parent, color, concept, desc):
    add(id, name, latin, group, 'midline', parent, color, els(concept), desc, concept)

def single(id, name, latin, group, side, parent, color, concept, desc):
    add(id, name, latin, group, side, parent, color, els(concept), desc, concept)

BONE = '#e9dcc0'
mid('frontal', 'Frontal bone', 'Os frontale', 'bone', 'Neurocranium', '#e69f00', 'frontal bone',
    'Forms the forehead, the roofs of the orbits and the floor of the anterior cranial fossa. It meets the parietal bones at the coronal suture.')
pair('parietal', 'parietal bone', 'Os parietale', 'bone', 'Neurocranium', ['#56b4e9', '#3d8fc4'], '{} parietal bone',
     'Paired plates forming much of the roof and sides of the cranial vault. The two meet at the sagittal suture.')
pair('temporal', 'temporal bone', 'Os temporale', 'bone', 'Neurocranium', ['#009e73', '#00805d'], '{} temporal bone',
     'Forms the lower lateral skull and part of the cranial base. It houses the middle and inner ear and carries the mandibular fossa of the jaw joint.')
mid('occipital', 'Occipital bone', 'Os occipitale', 'bone', 'Neurocranium', '#cc79a7', 'occipital bone',
    'Forms the back and base of the skull. The foramen magnum within it transmits the junction of brainstem and spinal cord.')
mid('sphenoid', 'Sphenoid bone', 'Os sphenoidale', 'bone', 'Neurocranium', '#d55e00', 'sphenoid bone',
    'A central, butterfly-shaped bone of the cranial base that articulates with many other cranial bones. The sella turcica holds the pituitary gland.')
mid('ethmoid', 'Ethmoid bone', 'Os ethmoidale', 'bone', 'Neurocranium', '#f0e442', 'ethmoid',
    'A delicate bone between the orbits contributing to the nasal cavity and septum. Its cribriform plate transmits olfactory nerve fibres.')
pair('nasal', 'nasal bone', 'Os nasale', 'bone', 'Viscerocranium', ['#a6cee3', '#86aec3'], '{} nasal bone',
     'Small paired bones forming the bridge of the nose.')
pair('lacrimal', 'lacrimal bone', 'Os lacrimale', 'bone', 'Viscerocranium', ['#b2df8a', '#92bf6a'], '{} lacrimal bone',
     'A very thin bone in the medial wall of the orbit, related to the drainage pathway for tears.')
pair('zygomatic', 'zygomatic bone', 'Os zygomaticum', 'bone', 'Viscerocranium', ['#fb9a99', '#db7a79'], '{} zygomatic bone',
     'The cheekbone. It forms part of the lateral wall and floor of the orbit and joins the zygomatic arch.')
pair('maxilla', 'maxilla', 'Maxilla', 'bone', 'Viscerocranium', ['#cab2d6', '#aa92b6'], '{} maxilla',
     'Forms the upper jaw, much of the hard palate, part of the orbital floor and the sides of the nasal opening.')
pair('palatine', 'palatine bone', 'Os palatinum', 'bone', 'Viscerocranium', ['#fdbf6f', '#dd9f4f'], '{} palatine bone',
     'An L-shaped bone contributing to the back of the hard palate, the nasal cavity and the orbit.')
pair('concha', 'inferior nasal concha', 'Concha nasalis inferior', 'bone', 'Viscerocranium', ['#7fcdbb', '#5fad9b'], '{} inferior nasal concha',
     'A scroll of bone on the lateral wall of the nasal cavity that increases the mucosal surface area for conditioning inhaled air.')
mid('vomer', 'Vomer', 'Vomer', 'bone', 'Viscerocranium', '#8da0cb', 'vomer',
    'A thin midline bone forming the lower back part of the nasal septum.')
mid('mandible', 'Mandible', 'Mandibula', 'mandible', 'Viscerocranium', '#e78ac3', 'mandible',
    'The lower jaw. It carries the lower teeth and articulates with the temporal bones at the temporomandibular joints.')

teeth = els('tooth')
zs = {i: load_ras([i]).bounds.mean(0)[2] for i in teeth}
cut = (max(zs.values()) + min(zs.values())) / 2
add('teeth_upper', 'Upper teeth', 'Dentes superiores', 'teeth', 'midline', 'Dentition', '#f7f3e8', [i for i in teeth if zs[i] >= cut],
    'Teeth of the maxillary dental arch, as modelled in the source specimen.', 'tooth')
add('teeth_lower', 'Lower teeth', 'Dentes inferiores', 'teeth', 'midline', 'Dentition', '#efe9da', [i for i in teeth if zs[i] < cut],
    'Teeth of the mandibular dental arch, as modelled in the source specimen.', 'tooth')

LOBES = [('frontal', 'Lobus frontalis', ['#4477aa', '#5d90c4'],
          'Lies anterior to the central sulcus. It contributes, with wider brain networks, to voluntary movement, planning, language production and behavioural regulation.'),
         ('parietal', 'Lobus parietalis', ['#ee6677', '#f4828f'],
          'Lies behind the central sulcus. It takes part in processing body sensation and in integrating information used for attention and spatial behaviour.'),
         ('temporal', 'Lobus temporalis', ['#228833', '#3aa24c'],
          'Lies below the lateral sulcus. Its areas participate in hearing, language comprehension, object recognition and, with deeper structures, memory.'),
         ('occipital', 'Lobus occipitalis', ['#ccbb44', '#ddce62'],
          'The most posterior lobe. It contains the primary visual cortex and many further visual processing areas.')]
for lobe, latin, cols, desc in LOBES:
    pair(f'lobe_{lobe}', f'{lobe} lobe', latin, 'cortex', 'Cerebral hemisphere', cols, '{} ' + lobe + ' lobe', desc)
for side, col, sfx in (('left', '#aa3377', 'l'), ('right', '#c04c90', 'r')):
    add(f'insula_{sfx}', f'{side.title()} insula', 'Insula', 'cortex', side, 'Cerebral hemisphere', col, els(f'{side} insula'),
        'Cortex buried deep in the lateral sulcus. It is involved in networks for internal body sensation, taste and salience.', f'{side} insula')
    deep = set(els(f'{side} hippocampus'))
    other = set(els(f'{side} temporal lobe'))
    add(f'limbic_{sfx}', f'{side.title()} cingulate and limbic cortex', 'Gyrus cinguli', 'cortex', side, 'Cerebral hemisphere',
        '#66ccee' if sfx == 'l' else '#86dcf6', [i for i in els(f'{side} limbic lobe') if i not in deep | other],
        'Medial cortex arching around the corpus callosum, participating in networks related to attention, emotion and memory.', f'{side} limbic lobe')
single('cerebellum_l', 'Left cerebellar hemisphere', 'Cerebellum', 'cerebellum', 'left', 'Cerebellum', '#e8833a', 'cerebellum',
       'The cerebellum helps coordinate and calibrate movement and balance, and also participates in some cognitive functions.')
S[-1]['ids'] = ['FJ1781']
single('cerebellum_r', 'Right cerebellar hemisphere', 'Cerebellum', 'cerebellum', 'right', 'Cerebellum', '#f09a57', 'cerebellum',
       'The cerebellum helps coordinate and calibrate movement and balance, and also participates in some cognitive functions.')
S[-1]['ids'] = ['FJ1830']
mid('midbrain', 'Midbrain', 'Mesencephalon', 'brainstem', 'Brainstem', '#b07aa1', 'midbrain',
    'The uppermost part of the brainstem. It includes pathways and nuclei involved in eye movement, visual and auditory reflexes and motor control.')
mid('pons', 'Pons', 'Pons', 'brainstem', 'Brainstem', '#9c5f8f', 'pons',
    'The bulging middle part of the brainstem, linking with the cerebellum and containing several cranial nerve nuclei.')
mid('medulla', 'Medulla oblongata', 'Medulla oblongata', 'brainstem', 'Brainstem', '#86487a', 'medulla oblongata',
    'The lowest part of the brainstem, continuous with the spinal cord. It contains centres important for breathing and circulation.')

pair('white', 'cerebral white matter', 'Substantia alba', 'white', 'Cerebral hemisphere', ['#e8e2d0', '#ddd7c5'],
     'white matter of {} cerebral hemisphere', 'Myelinated nerve fibres connecting cortical areas with one another and with deeper structures. Includes the internal capsule.')
mid('callosum', 'Corpus callosum', 'Corpus callosum', 'deep', 'White matter', '#ffd166', 'corpus callosum',
    'The largest commissure: a broad band of fibres connecting the two cerebral hemispheres.')
pair('thalamus', 'thalamus', 'Thalamus', 'deep', 'Diencephalon', ['#06d6a0', '#2ce6b4'], '{} thalamus',
     'A nuclear mass that relays and integrates information travelling to and from the cerebral cortex.')
pair('hippocampus', 'hippocampus', 'Hippocampus', 'deep', 'Medial temporal lobe', ['#ff5d8f', '#ff7aa5'], '{} hippocampus',
     'A curved structure in the medial temporal lobe that is important, within wider memory networks, for forming new episodic memories.')
pair('amygdala', 'amygdala', 'Corpus amygdaloideum', 'deep', 'Medial temporal lobe', ['#f94144', '#fb6063'], '{} amygdala',
     'A group of nuclei involved in networks that evaluate emotionally significant stimuli.')
pair('caudate', 'caudate nucleus', 'Nucleus caudatus', 'deep', 'Basal ganglia', ['#43aa8b', '#5cc0a2'], '{} caudate nucleus',
     'A C-shaped part of the basal ganglia, involved in circuits for action selection and learning.')
pair('putamen', 'putamen', 'Putamen', 'deep', 'Basal ganglia', ['#577590', '#7090ab'], '{} putamen',
     'Part of the basal ganglia, involved in circuits that regulate movement and habit learning.')
pair('pallidus', 'globus pallidus', 'Globus pallidus', 'deep', 'Basal ganglia', ['#90be6d', '#a5d182'], '{} globus pallidus',
     'A basal ganglia structure providing major output from the motor and associative loops.')
mid('hypothalamus', 'Hypothalamus', 'Hypothalamus', 'deep', 'Diencephalon', '#f8961e', 'hypothalamus',
    'A small region below the thalamus that helps regulate temperature, appetite, sleep and hormone release.')
mid('pituitary', 'Pituitary gland', 'Hypophysis', 'deep', 'Diencephalon', '#c77dff', 'pituitary gland',
    'An endocrine gland seated in the sella turcica of the sphenoid and connected to the hypothalamus.')
pair('ventricle', 'lateral ventricle', 'Ventriculus lateralis', 'ventricle', 'Ventricular system', ['#00b4d8', '#23c4e4'], '{} lateral ventricle',
     'A C-shaped cavity within each cerebral hemisphere, containing cerebrospinal fluid.')
mid('ventricle3', 'Third ventricle', 'Ventriculus tertius', 'ventricle', 'Ventricular system', '#0096c7', 'third ventricle',
    'A narrow midline cavity between the two halves of the diencephalon.')
mid('ventricle4', 'Fourth ventricle', 'Ventriculus quartus', 'ventricle', 'Ventricular system', '#0077b6', 'fourth ventricle',
    'A cavity between the brainstem and cerebellum, continuous with the cerebral aqueduct above.')
mid('skin', 'Skin surface (reference specimen)', 'Cutis', 'skin', 'Head', '#d9a58b', 'skin',
    'Outer skin of the reference specimen, cropped to the head. It is not the user\'s face.')

# -------- load meshes
M = {}
for s in S:
    m = load_ras(s['ids'])
    if s['id'] == 'skin':
        keep = m.triangles_center[:, 2] > 1405
        m.update_faces(keep); m.remove_unreferenced_vertices()
    M[s['id']] = m
for i, s in enumerate(S):
    s['label'] = 0 if s['id'] == 'skin' else i + 1

# -------- voxelise (parity along S) into a 1 mm RAS label volume
lo = np.array([-86.0, -54.0, 1410.0]); shape = (172, 254, 248)
def voxelise(mesh):
    tri = mesh.triangles - lo
    tri[:, :, 0] += 0.000137; tri[:, :, 1] += 0.000291  # avoid exact edge hits
    hits_i, hits_z = [], []
    for t in tri:
        x, y, z = t[:, 0], t[:, 1], t[:, 2]
        x0, x1 = int(np.ceil(x.min())), int(np.floor(x.max()))
        y0, y1 = int(np.ceil(y.min())), int(np.floor(y.max()))
        if x1 < x0 or y1 < y0: continue
        den = (y[1]-y[2])*(x[0]-x[2]) + (x[2]-x[1])*(y[0]-y[2])
        if abs(den) < 1e-12: continue
        gx, gy = np.meshgrid(np.arange(x0, x1+1), np.arange(y0, y1+1), indexing='ij')
        a = ((y[1]-y[2])*(gx-x[2]) + (x[2]-x[1])*(gy-y[2])) / den
        b = ((y[2]-y[0])*(gx-x[2]) + (x[0]-x[2])*(gy-y[2])) / den
        c = 1 - a - b
        ins = (a >= 0) & (b >= 0) & (c >= 0)
        if not ins.any(): continue
        hits_i.append(gx[ins]*shape[1] + gy[ins]); hits_z.append((a*z[0] + b*z[1] + c*z[2])[ins])
    out = np.zeros(shape, bool)
    if not hits_i: return out
    I = np.concatenate(hits_i); Z = np.concatenate(hits_z)
    order = np.lexsort((Z, I)); I, Z = I[order], Z[order]
    start = np.flatnonzero(np.r_[True, I[1:] != I[:-1]])
    for s0, s1 in zip(start, np.r_[start[1:], len(I)]):
        cx, cy = divmod(int(I[s0]), shape[1])
        if not (0 <= cx < shape[0] and 0 <= cy < shape[1]): continue
        col = Z[s0:s1]
        for k in range(0, len(col) - 1, 2):
            a, b = max(0, int(np.ceil(col[k]))), min(shape[2]-1, int(np.floor(col[k+1])))
            if b >= a: out[cx, cy, a:b+1] = True
    return out

PRIORITY = ['cortex', 'cerebellum', 'white', 'brainstem', 'deep', 'ventricle', 'bone', 'mandible', 'teeth']
labels = np.zeros(shape, np.uint8)
voxels = {}
for g in PRIORITY:
    for s in S:
        if s['group'] == g:
            v = voxelise(M[s['id']]); labels[v] = s['label']; voxels[s['id']] = int(v.sum())
print('voxelised', sum(voxels.values()), flush=True)

affine = np.eye(4); affine[:3, 3] = lo
def save_nii(data, aff, path):
    img = nib.Nifti1Image(data, aff); img.set_qform(aff, 1); img.set_sform(aff, 1)
    img.header.set_xyzt_units('mm')
    with open(path, 'wb') as f:
        f.write(gzip.compress(img.to_bytes(), 9, mtime=0))
save_nii(labels, affine, f'{PUB}/volumes/anatomy_labels.nii.bin')

# -------- baked ambient occlusion from the label occupancy
occ = labels > 0
dirs = RNG.normal(size=(40, 3)); dirs /= np.linalg.norm(dirs, axis=1)[:, None]
def bake_ao(v, n):
    ao = np.zeros(len(v)); w = np.zeros(len(v))
    for d in dirs:
        c = n @ d
        dd = np.where((c < 0)[:, None], -d, d); c = np.abs(c)
        blocked = np.zeros(len(v))
        for dist, k in ((2.5, 1.0), (5, .8), (9, .55), (15, .35)):
            p = np.round(v + n*1.2 + dd*dist - lo).astype(int)
            ok = np.all((p >= 0) & (p < shape), 1)
            hit = np.zeros(len(v), bool)
            hit[ok] = occ[p[ok, 0], p[ok, 1], p[ok, 2]]
            blocked = np.maximum(blocked, hit*k)
        ao += blocked*c; w += c
    return np.clip(1 - 0.85*ao/np.maximum(w, 1e-6), 0.3, 1)

def simplify(m, target):
    if len(m.faces) <= target: return m
    v, f = fast_simplification.simplify(np.asarray(m.vertices, np.float32), np.asarray(m.faces), 1 - target/len(m.faces))
    return trimesh.Trimesh(v, f, process=False)

def export(path, items):
    sc = trimesh.Scene()
    for name, m, ao in items:
        v = ras_to_model(m.vertices)
        out = trimesh.Trimesh(v, m.faces, process=False)
        c = np.full((len(v), 4), 255, np.uint8); c[:, :3] = (ao*255).astype(np.uint8)[:, None]
        out.visual = trimesh.visual.ColorVisuals(out, vertex_colors=c)
        _ = out.vertex_normals
        sc.add_geometry(out, node_name=name, geom_name=name)
    open(path, 'wb').write(sc.export(file_type='glb', include_normals=True))

for lod, frac in (('high', 0.62), ('lite', 0.22)):
    for file, groups in (('skull', ['bone', 'mandible', 'teeth']), ('brain', ['cortex', 'cerebellum', 'brainstem']),
                         ('deep', ['white', 'deep', 'ventricle']), ('skin', ['skin'])):
        items = []
        for s in S:
            if s['group'] not in groups: continue
            m = M[s['id']]
            f = frac if file != 'skin' else (0.22 if lod == 'high' else 0.08)
            sm = simplify(m, max(int(len(m.faces)*f), min(len(m.faces), 700)))
            trimesh.repair.fix_winding(sm)
            ao = bake_ao(np.asarray(sm.vertices), np.asarray(sm.vertex_normals)) if file != 'skin' else np.ones(len(sm.vertices))
            items.append((s['id'], sm, ao))
        export(f'{PUB}/models/{file}_{lod}.raw.glb', items)
        print(file, lod, sum(len(i[1].faces) for i in items), flush=True)

# -------- structure records
records = []
for s in S:
    b = ras_to_model(M[s['id']].bounds)
    v = M[s['id']].vertices
    anchor = ras_to_model(v.mean(0))
    records.append(dict(id=s['id'], name=s['name'], latin=s['latin'], group=s['group'], side=s['side'], parent=s['parent'],
        color=s['color'], label=s['label'], description=s['desc'],
        source=f"BodyParts3D 4.0 · {CONCEPT[s['concept']][0]} · elements {', '.join(s['ids'][:6])}{'…' if len(s['ids'])>6 else ''}",
        centroid=[round(float(x), 2) for x in anchor],
        min=[round(float(x), 2) for x in b.min(0)], max=[round(float(x), 2) for x in b.max(0)],
        voxels=voxels.get(s['id'], 0)))

# -------- approximate face registration (model frame -> MediaPipe canonical face, cm)
canon = np.array([[float(x) for x in l.split()[1:4]] for l in open(f'{SRC}/canonical_face_model.obj') if l.startswith('v ')])
V = {k: ras_to_model(M[k].vertices) for k in M}
def pick(v, score): return v[np.argmax(score(v))]
def near(v, cond): return v[cond(v)]
nas = np.concatenate([V['nasal_l'], V['nasal_r']])
pts, tgt, wts = [], [], []
def lm(p, idx, offset, w):
    pts.append(p + np.array(offset)); tgt.append(canon[idx]); wts.append(w)
nasion = pick(nas, lambda v: v[:, 1]); lm(nasion, 168, [0, 0, 6], 2)
mand = V['mandible']
mm = near(mand, lambda v: np.abs(v[:, 0]) < 8)
lm(pick(mm, lambda v: v[:, 2] - v[:, 1]*0.6), 152, [0, -6, 6], 1.5)
for side, eye_o, cheek, jaw in (('l', 263, 454, 397), ('r', 33, 234, 172)):
    sgn = 1 if side == 'l' else -1
    z = V['zygomatic_' + side]
    zz = near(z, lambda v: (v[:, 1] > nasion[1] - 18) & (v[:, 1] < nasion[1] - 2))
    lm(pick(zz, lambda v: v[:, 2] - sgn*v[:, 0]*0.15), eye_o, [-sgn*4, 0, 5], 2)
    t = V['temporal_' + side]
    tt = near(t, lambda v: (v[:, 1] > nasion[1] - 45) & (v[:, 1] < nasion[1] - 15))
    lm(pick(tt, lambda v: sgn*v[:, 0]), cheek, [sgn*8, 0, 4], 1)
    ang = near(mand, lambda v: sgn*v[:, 0] > 30)
    lm(pick(ang, lambda v: -v[:, 1] - v[:, 2]), jaw, [sgn*9, 0, 4], 0.6)
fr = near(V['frontal'], lambda v: (np.abs(v[:, 0]) < 6) & (np.abs(v[:, 1] - (nasion[1] + 55)) < 5))
lm(pick(fr, lambda v: v[:, 2]), 10, [0, 0, 6], 1)
P, Q, W = np.array(pts), np.array(tgt), np.array(wts)[:, None]
mp, mq = (P*W).sum(0)/W.sum(), (Q*W).sum(0)/W.sum()
H = ((P-mp)*W).T @ (Q-mq)
U, Sg, Vt = np.linalg.svd(H); D = np.diag([1, 1, np.sign(np.linalg.det(Vt.T @ U.T))])
R = Vt.T @ D @ U.T
scale = (Sg*np.diag(D)).sum() / (W*((P-mp)**2)).sum()
T = np.eye(4); T[:3, :3] = scale*R; T[:3, 3] = mq - scale*R @ mp
resid = np.linalg.norm((scale*(R @ P.T)).T + T[:3, 3] - Q, axis=1)
print('face fit scale', scale, 'rms cm', float(np.sqrt((resid**2).mean())))

# ---------------------------------------------------------------- MNI reference
base = glob.glob(f'{SRC}/**/mni_icbm152_t1_tal_nlin_sym_09c.nii', recursive=True)[0]
pre = os.path.dirname(base) + '/mni_icbm152_{}_tal_nlin_sym_09c{}.nii'
def mni(mod, sfx=''): return nib.load(pre.format(mod, sfx))
ref = mni('t1'); aff = ref.affine
mask = np.asanyarray(mni('t1', '_mask').dataobj) > 0.5
scaling = {}
for mod in ('t1', 't2'):
    d = mni(mod).get_fdata(dtype=np.float32)
    hi = float(np.percentile(d[mask], 99.7)); scaling[mod] = hi
    save_nii(np.clip(d/hi*235, 0, 255).astype(np.uint8), aff, f'{PUB}/volumes/mni_{mod}.nii.bin')
prob = np.stack([mni(k).get_fdata(dtype=np.float32) for k in ('csf', 'gm', 'wm')])
if prob.max() > 1.5: prob /= prob.max()
tissue = np.where((prob.max(0) > 0.4) & mask, prob.argmax(0) + 1, 0).astype(np.uint8)
save_nii(tissue, aff, f'{PUB}/volumes/mni_tissue.nii.bin')
brain = ndimage.gaussian_filter(((prob[1] + prob[2])*mask).astype(np.float32), 0.6)
v, f, _, _ = measure.marching_cubes(brain, 0.55)
vr = nib.affines.apply_affine(aff, v)
surf = trimesh.Trimesh(vr, f, process=False)
comps = surf.split(only_watertight=False)
surf = max(comps, key=lambda c: len(c.faces))
surf = simplify(surf, 90000); trimesh.repair.fix_normals(surf)
mv = np.stack([-surf.vertices[:, 0], surf.vertices[:, 2], surf.vertices[:, 1]], -1)
sc = trimesh.Scene(); out = trimesh.Trimesh(mv, surf.faces, process=False); _ = out.vertex_normals
sc.add_geometry(out, node_name='mni_cortex', geom_name='mni_cortex')
open(f'{PUB}/models/mni_cortex.raw.glb', 'wb').write(sc.export(file_type='glb', include_normals=True))

json.dump(dict(structures=records, originRAS=ORIGIN_RAS.tolist(),
    faceFit=dict(matrix=[round(float(x), 7) for x in T.T.flatten()], rmsCm=round(float(np.sqrt((resid**2).mean())), 3),
                 note='Column-major similarity transform: model mm -> MediaPipe canonical face cm. Approximate, population-average.')),
    open(f'{ROOT}/src/anatomy/structures.json', 'w'), indent=0, ensure_ascii=False)

# -------- validation slices from nibabel, used by unit tests
os.makedirs(f'{ROOT}/tests/fixtures', exist_ok=True)
t1 = nib.Nifti1Image.from_bytes(gzip.decompress(open(f'{PUB}/volumes/mni_t1.nii.bin', 'rb').read()))
arr = np.asanyarray(t1.dataobj); inv = np.linalg.inv(t1.affine)
samples = []
for world in RNG.uniform([-60, -90, -40], [60, 60, 60], (200, 3)):
    ijk = nib.affines.apply_affine(inv, world)
    samples.append([*np.round(world, 4).tolist(), float(ndimage.map_coordinates(arr.astype(float), ijk[:, None], order=1)[0])])
json.dump(dict(shape=arr.shape, affine=t1.affine.tolist(), samples=samples), open(f'{ROOT}/tests/fixtures/mni_reference_samples.json', 'w'))
open(f'{PUB}/licenses/MNI_ICBM152_COPYING.txt', 'wb').write(zipfile.ZipFile(f'{SRC}/mni_icbm152_nlin_sym_09c_nifti.zip').read(
    [n for n in zipfile.ZipFile(f'{SRC}/mni_icbm152_nlin_sym_09c_nifti.zip').namelist() if n.endswith('COPYING')][0]))
print('done')
