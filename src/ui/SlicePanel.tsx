import { useEffect, useRef, useState } from 'react';
import { BY_LABEL } from '../anatomy';
import { setState, useApp } from '../app/store';
import { loadMriVolumes, mri, mriSliceImage, mriVolume, sliceSpec } from '../rendering/engine';
import type { Runtime } from '../app/runtime';
import { directionLetter, modelToPixel, pixelToModel, planeBasis, renderSlice, SLICE_RANGE, type PlaneKind } from '../slicing/slicer';
import { modelToRas, type Vec3 } from '../registration/transforms';
import { sampleNearest } from '../volumes/nifti';
import { Btn, Section, Slider } from './common';

const SIZE = 256;
const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));

export function SlicePanel({ rt }: { rt: Runtime }) {
  const s = useApp();
  const ref = useRef<HTMLCanvasElement>(null);
  const [cross, setCross] = useState<[number, number]>([128, 128]);
  const [mriRev, setMriRev] = useState(0);
  const [info, setInfo] = useState('');
  const isMri = s.mode === 'mri';
  const spec = sliceSpec(s, SIZE);
  const { u, v } = planeBasis(spec.normal);
  const neg = (d: Vec3) => d.map((x) => -x) as Vec3;

  useEffect(() => {
    if (isMri) void loadMriVolumes(['t1', 't2', 'tissue']).then(() => setMriRev((r) => r + 1)).catch(() => setInfo('MRI volume could not be loaded'));
  }, [isMri]);

  const ready = isMri ? !!mriVolume(mri.modality) : !!rt.engine.labelVolume;

  useEffect(() => {
    const g = ref.current?.getContext('2d');
    if (!g || !ready) return;
    const sp = sliceSpec(s, SIZE);
    const img = isMri
      ? mriSliceImage(s, SIZE)!
      : renderSlice(sp, [{
          volume: rt.engine.labelVolume!, interpolate: 'nearest',
          color: (l) => { const st = BY_LABEL.get(l); if (!st) return [4, 10, 18, 1]; const [r, gr, b] = hex(st.id === s.selected ? '#ffffff' : st.color); return [r, gr, b, 1]; },
        }]);
    g.putImageData(new ImageData(img, SIZE, SIZE), 0, 0);
    g.strokeStyle = 'rgba(100,255,218,.6)';
    g.beginPath();
    g.moveTo(cross[0], 0); g.lineTo(cross[0], cross[1] - 6); g.moveTo(cross[0], cross[1] + 6); g.lineTo(cross[0], SIZE);
    g.moveTo(0, cross[1]); g.lineTo(cross[0] - 6, cross[1]); g.moveTo(cross[0] + 6, cross[1]); g.lineTo(SIZE, cross[1]);
    g.stroke();
  }, [s.slice, s.mode, s.selected, cross, ready, mriRev, isMri, rt, s]);

  // the reading under the crosshair
  const model = pixelToModel(spec, cross[0], cross[1]);
  const ras = modelToRas(model, spec.origin);
  let value = '';
  if (ready) {
    if (isMri) {
      const tissue = mriVolume('tissue') ? ['outside brain', 'CSF', 'grey matter', 'white matter'][sampleNearest(mriVolume('tissue')!, ras)] : '';
      value = `intensity ${sampleNearest(mriVolume(mri.modality)!, ras)} (8-bit, arbitrary units) · ${tissue}`;
    } else value = BY_LABEL.get(sampleNearest(rt.engine.labelVolume!, ras))?.name ?? 'No modelled structure';
  }
  const coords = isMri
    ? `MNI152 RAS ${ras.map((x) => x.toFixed(0)).join(', ')} mm`
    : `Specimen RAS ${ras.map((x) => x.toFixed(0)).join(', ')} mm`;
  const vol = isMri ? mriVolume(mri.modality) : null;
  let index = '';
  if (vol && s.slice.kind !== 'oblique') {
    const axis = { sagittal: 0, coronal: 1, axial: 2 }[s.slice.kind];
    const vox = vol.inverse[axis].reduce((a, c, i) => a + c * (i < 3 ? ras[i] : 1), 0);
    index = ` · slice ${Math.round(vox)} of ${vol.dims[axis]}`;
  }
  const set = (p: Partial<typeof s.slice>) => setState({ slice: { ...s.slice, ...p } });
  const redraw = () => setMriRev((r) => r + 1);

  return (
    <Section title={isMri ? 'Reference MRI atlas' : 'Cross-section'} extra={<Btn className="!min-h-0 !py-0.5 text-[1em]" active={s.slice.on} onClick={() => set({ on: !s.slice.on })}>{s.slice.on ? 'On' : 'Off'}</Btn>}>
      {isMri && (
        <p className="rounded border border-violet-400/40 bg-violet-500/10 p-2 text-[0.7em] leading-snug text-violet-200">
          <b>REFERENCE MRI ATLAS</b> · Population-derived educational data · <b>Not a scan of you</b>.<br />
          Source: MNI ICBM152 2009c nonlinear symmetric, {mri.modality.toUpperCase()}-weighted template, 1 mm. Separate space from the specimen model.
        </p>
      )}
      <div className="grid grid-cols-4 gap-1">
        {(['axial', 'coronal', 'sagittal', 'oblique'] as PlaneKind[]).map((k) => (
          <Btn key={k} active={s.slice.kind === k} className="!px-1 capitalize" onClick={() => set({ kind: k, on: true, offset: k === 'sagittal' ? (s.slice.kind === k ? s.slice.offset : -12) : s.slice.offset })}>{k}</Btn>
        ))}
      </div>
      <div className="relative mx-auto aspect-square w-full max-w-[280px] border border-cyan-400/30 bg-[#040a12]">
        <canvas ref={ref} width={SIZE} height={SIZE} className="h-full w-full cursor-crosshair" aria-label={`${s.slice.kind} slice`}
          onPointerDown={(e) => { const r = e.currentTarget.getBoundingClientRect(); setCross([Math.floor(((e.clientX - r.left) / r.width) * SIZE), Math.floor(((e.clientY - r.top) / r.height) * SIZE)]); }} />
        {!ready && <span className="absolute inset-0 grid place-items-center text-xs text-slate-400">Loading volume…</span>}
        <span className="nl-orient left-1 top-1/2">{directionLetter(neg(u))}</span>
        <span className="nl-orient right-1 top-1/2">{directionLetter(u)}</span>
        <span className="nl-orient left-1/2 top-1">{directionLetter(v)}</span>
        <span className="nl-orient bottom-1 left-1/2">{directionLetter(neg(v))}</span>
      </div>
      <p className="text-[0.68em] leading-snug text-slate-300">{value}<br /><span className="text-slate-400">{coords}{index}</span></p>
      {info && <p className="text-amber-300">{info}</p>}
      <Slider label="Plane position (mm from centre)" value={Math.round(s.slice.offset)} min={SLICE_RANGE[s.slice.kind][0]} max={SLICE_RANGE[s.slice.kind][1]} onChange={(x) => set({ offset: x, on: true })} />
      <div className="grid grid-cols-4 gap-1">
        <Btn onClick={() => rt.nudgeSlice(-1)}>−1 mm</Btn><Btn onClick={() => rt.nudgeSlice(1)}>+1 mm</Btn>
        <Btn active={s.slice.locked} onClick={() => set({ locked: !s.slice.locked })}>{s.slice.locked ? 'Locked' : 'Lock'}</Btn>
        <Btn onClick={() => set({ offset: isMri ? 0 : 10, pitch: 0.4, roll: 0, locked: false, flip: false, kind: 'axial' })}>Reset</Btn>
      </div>
      {s.slice.kind === 'oblique' && (
        <>
          <Slider label="Oblique tilt front/back (°)" value={Math.round(s.slice.pitch * 57.3)} min={-80} max={80} onChange={(d) => set({ pitch: d / 57.3 })} />
          <Slider label="Oblique tilt left/right (°)" value={Math.round(s.slice.roll * 57.3)} min={-80} max={80} onChange={(d) => set({ roll: d / 57.3 })} />
        </>
      )}
      <div className="grid grid-cols-2 gap-1">
        <Btn active={s.slice.clip} onClick={() => set({ clip: !s.slice.clip })}>Clip 3D model</Btn>
        <Btn active={s.slice.flip} onClick={() => set({ flip: !s.slice.flip })}>Flip cut side</Btn>
      </div>
      {isMri ? (
        <>
          <div className="grid grid-cols-3 gap-1">
            <Btn active={mri.modality === 't1'} onClick={() => { mri.modality = 't1'; redraw(); rt.engine.state && setState({ slice: { ...s.slice } }); }}>T1</Btn>
            <Btn active={mri.modality === 't2'} onClick={() => { mri.modality = 't2'; redraw(); setState({ slice: { ...s.slice } }); }}>T2</Btn>
            <Btn active={mri.overlay} onClick={() => { mri.overlay = !mri.overlay; redraw(); }}>Tissue map</Btn>
          </div>
          <Slider label="Window" value={mri.window} min={20} max={300} onChange={(x) => { mri.window = x; redraw(); }} />
          <Slider label="Level" value={mri.level} min={0} max={255} onChange={(x) => { mri.level = x; redraw(); }} />
          {mri.overlay && <p className="text-[0.68em]"><span className="text-[#00b4d8]">■</span> CSF <span className="ml-2 text-[#ee6677]">■</span> Grey <span className="ml-2 text-[#ffd166]">■</span> White (probability-map argmax)</p>}
        </>
      ) : (
        <p className="text-[0.66em] leading-snug text-slate-400">
          Segmentation derived from the same specimen surfaces as the 3D model (1 mm voxels). It is not imaging data. Colours match the atlas. Neurological convention: patient&apos;s left on screen left.
          {s.selected && <> Selected position: <Btn className="!min-h-0 !py-0 text-[1em]" onClick={() => jumpTo(s.selected!, s.slice.kind, spec, setCross, set)}>go to selection</Btn></>}
        </p>
      )}
    </Section>
  );
}

import { BY_ID } from '../anatomy';
import type { SliceSpec } from '../slicing/slicer';
function jumpTo(id: string, kind: PlaneKind, spec: SliceSpec, setCross: (c: [number, number]) => void, set: (p: { offset: number; on: boolean }) => void) {
  const st = BY_ID.get(id);
  if (!st) return;
  const c = st.centroid as Vec3;
  const n = spec.normal;
  const offset = Math.round(c[0] * n[0] + c[1] * n[1] + c[2] * n[2]);
  set({ offset: Math.max(SLICE_RANGE[kind][0], Math.min(SLICE_RANGE[kind][1], offset)), on: true });
  const [x, y] = modelToPixel({ ...spec, offset }, c);
  setCross([Math.round(x), Math.round(y)]);
}
