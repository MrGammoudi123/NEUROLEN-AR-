/** Linked three-plane viewer of the MNI reference MRI. The fourth quadrant shows the same plane in 3D. */
import { useEffect, useRef, useState } from 'react';
import type { Runtime } from '../app/runtime';
import { setState, useApp } from '../app/store';
import { loadMriVolumes, mri, mriVolume } from '../rendering/engine';
import { MNI_ORIGIN_RAS, modelToRas, type Vec3 } from '../registration/transforms';
import { clampOffset, directionLetter, modelToPixel, pixelToModel, planeBasis, PLANE_NORMALS, renderSlice, windowLevel, type Layer, type SliceSpec } from '../slicing/slicer';
import { sampleNearest } from '../volumes/nifti';
import { Btn, Slider } from './common';

type Plane = 'axial' | 'coronal' | 'sagittal';
const PLANES: [Plane, string][] = [['axial', 'Axial'], ['coronal', 'Coronal'], ['sagittal', 'Sagittal']];
const CENTER: Vec3 = [0, 5, -18];
const SIZE = 300;
const TISSUE: [number, number, number, number][] = [[0, 0, 0, 0], [0, 180, 216, 0.45], [238, 102, 119, 0.4], [255, 209, 102, 0.35]];
const NAMES = ['outside brain', 'cerebrospinal fluid', 'grey matter', 'white matter'];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export const planeSpec = (kind: Plane, p: Vec3): SliceSpec =>
  ({ normal: PLANE_NORMALS[kind], offset: dot(p, PLANE_NORMALS[kind]), size: SIZE, mmPerPixel: 250 / SIZE, center: CENTER, origin: MNI_ORIGIN_RAS });

export function Workstation({ rt }: { rt: Runtime }) {
  const s = useApp();
  const [point, setPoint] = useState<Vec3>(CENTER);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [, setRev] = useState(0);
  const canvases = useRef<Partial<Record<Plane, HTMLCanvasElement | null>>>({});
  const open = s.workstation && s.mode === 'mri';

  useEffect(() => {
    if (!open) return;
    loadMriVolumes(['t1', 't2', 'tissue']).then(() => setReady(true)).catch((e) => setError((e as Error).message));
  }, [open]);

  // the 3D plane (also moved by hand gestures and keys) drives its matching 2D view
  const kind = s.slice.kind;
  let p = point;
  if (kind !== 'oblique') {
    const n = PLANE_NORMALS[kind], d = s.slice.offset - dot(point, n);
    p = point.map((v, i) => v + d * n[i]) as Vec3;
  }
  const key = `${p.map((v) => v.toFixed(1))}|${mri.modality}|${mri.window}|${mri.level}|${mri.overlay}|${ready}`;

  useEffect(() => {
    if (!open || !ready) return;
    const layers: Layer[] = [{ volume: mriVolume(mri.modality)!, interpolate: 'linear', color: (v) => { const g = windowLevel(v, mri.window, mri.level); return [g, g, g, 1]; } }];
    if (mri.overlay) layers.push({ volume: mriVolume('tissue')!, interpolate: 'nearest', color: (v) => TISSUE[v] ?? TISSUE[0] });
    for (const [plane] of PLANES) {
      const g = canvases.current[plane]?.getContext('2d');
      if (!g) continue;
      const spec = planeSpec(plane, p);
      g.putImageData(new ImageData(renderSlice(spec, layers), SIZE, SIZE), 0, 0);
      // crosshair = intersection with the two other planes
      const [x, y] = modelToPixel(spec, p);
      g.strokeStyle = 'rgba(100,255,218,.75)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x, y - 8); g.moveTo(x, y + 8); g.lineTo(x, SIZE); g.moveTo(0, y); g.lineTo(x - 8, y); g.moveTo(x + 8, y); g.lineTo(SIZE, y); g.stroke();
    }
  }, [open, ready, key]);

  if (!open) return null;

  const go = (plane: Plane, next: Vec3) => {
    setPoint(next);
    setState({ slice: { ...s.slice, on: true, kind: plane, offset: clampOffset(plane, dot(next, PLANE_NORMALS[plane])) } });
  };
  const pickAt = (plane: Plane, e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    // object-fit: contain keeps the image square inside the cell
    const side = Math.min(r.width, r.height);
    const x = ((e.clientX - r.left - (r.width - side) / 2) / side) * SIZE, y = ((e.clientY - r.top - (r.height - side) / 2) / side) * SIZE;
    if (x >= 0 && y >= 0 && x < SIZE && y < SIZE) go(plane, pixelToModel(planeSpec(plane, p), x - 0.5, y - 0.5));
  };
  const set = (patch: Partial<typeof mri>) => { Object.assign(mri, patch); setRev((r) => r + 1); setState({ slice: { ...s.slice } }); };
  const ras = modelToRas(p, MNI_ORIGIN_RAS);

  return (
    <div className="nl-work">
      {PLANES.map(([plane, name]) => {
        const { u, v } = planeBasis(PLANE_NORMALS[plane]);
        const neg = (a: Vec3) => a.map((x) => -x) as Vec3;
        return (
          <figure key={plane} data-ui className={`nl-cell pointer-events-auto ${kind === plane ? 'nl-cell-on' : ''}`}>
            <figcaption>{name} · {Math.round(dot(p, PLANE_NORMALS[plane]))} mm</figcaption>
            <canvas ref={(c) => { canvases.current[plane] = c; }} width={SIZE} height={SIZE} aria-label={`${name} reference MRI slice`}
              onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); pickAt(plane, e); }}
              onPointerMove={(e) => e.buttons && pickAt(plane, e)}
              onWheel={(e) => { const n = PLANE_NORMALS[plane]; go(plane, p.map((q, i) => q - Math.sign(e.deltaY) * 2 * n[i]) as Vec3); }} />
            <i className="l">{directionLetter(neg(u))}</i><i className="r">{directionLetter(u)}</i><i className="t">{directionLetter(v)}</i><i className="b">{directionLetter(neg(v))}</i>
          </figure>
        );
      })}
      <div className="nl-cell nl-cell-3d">
        <div data-ui className="nl-panel nl-scroll nl-work-info pointer-events-auto space-y-1 overflow-y-auto p-2 text-[0.72em]">
          {error && <p className="text-amber-300">{error}</p>}
          <p className="text-violet-200">MNI ICBM152 average of many adults: a reference, not your scan, and not registered to the specimen.</p>
          <p className="text-slate-300">{ready ? `MNI RAS ${ras.map((x) => x.toFixed(0)).join(', ')} mm · ${NAMES[sampleNearest(mriVolume('tissue')!, ras)] ?? ''} · ${mri.modality.toUpperCase()} ${sampleNearest(mriVolume(mri.modality)!, ras)}` : 'Loading volumes…'}</p>
          <div className="flex flex-wrap gap-1">
            <Btn active={mri.modality === 't1'} onClick={() => set({ modality: 't1' })}>T1</Btn>
            <Btn active={mri.modality === 't2'} onClick={() => set({ modality: 't2' })}>T2</Btn>
            <Btn active={mri.overlay} onClick={() => set({ overlay: !mri.overlay })}>Tissues</Btn>
            <Btn onClick={() => set({ window: 230, level: 115 })}>Reset contrast</Btn>
            <Btn onClick={() => { setState({ workstation: false }); rt.controller.recenter(); rt.controller.rotate(-0.55, 0); }}>Close</Btn>
          </div>
          <Slider label="Window (contrast)" value={mri.window} min={20} max={255} step={1} format={String} onChange={(x) => set({ window: x })} />
          <Slider label="Level (brightness)" value={mri.level} min={0} max={255} step={1} format={String} onChange={(x) => set({ level: x })} />
        </div>
      </div>
    </div>
  );
}
