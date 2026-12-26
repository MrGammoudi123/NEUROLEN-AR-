import { useEffect, useRef, useState } from 'react';
import { CALIBRATION, type Runtime } from '../app/runtime';
import { setState, useApp, type Quality, type Settings } from '../app/store';
import { GESTURES } from '../education/content';
import assets from '../anatomy/asset-manifest.json';
import { downloadForOffline, readManifest } from '../utilities/offline';
import { asset } from '../utilities/asset';
import { Btn, pct, Slider } from './common';
import { TOOLS } from './Panels';

export const DISCLAIMER = 'Educational anatomy visualization. The displayed anatomy is a reference model aligned approximately to your face. It is not a medical scan and cannot be used for diagnosis.';

function Offline() {
  const [status, setStatus] = useState('');
  const [size, setSize] = useState(0);
  const [progress, setProgress] = useState<number | null>(null);
  useEffect(() => { readManifest().then((m) => setSize(m.files.reduce((a, f) => a + f.bytes, 0))).catch(() => setStatus('Offline manifest not available in this preview.')); }, []);
  const run = async () => {
    setStatus(''); setProgress(0);
    try {
      await downloadForOffline((d, t) => setProgress(d / t));
      setStatus('✓ All files cached and verified. The lab will reopen without a network.');
    } catch (e) { setStatus(`Not offline-ready: ${(e as Error).message}`); }
    setProgress(null);
  };
  return (
    <div className="space-y-1">
      <Btn disabled={progress !== null} onClick={run}>Download for offline use ({(size / 1e6).toFixed(1)} MB)</Btn>
      {progress !== null && <div className="h-1.5 bg-white/10"><div className="h-full bg-cyan-400" style={{ width: pct(progress) }} /></div>}
      <p className="text-xs text-slate-300" aria-live="polite">{progress !== null ? `${pct(progress)} downloaded` : status}</p>
    </div>
  );
}

export function Modal() {
  const s = useApp();
  if (!s.modal) return null;
  const st = s.settings;
  const set = (p: Partial<Settings>) => setState({ settings: { ...st, ...p } });
  const toggle = (k: 'mirror' | 'skeleton' | 'confidence' | 'leftHanded' | 'reducedMotion' | 'highContrast' | 'muted' | 'diagnostics' | 'frontCamera' | 'occlusion' | 'faceFit', name: string) =>
    <Btn active={st[k]} onClick={() => set({ [k]: !st[k] })}>{name}: {st[k] ? 'on' : 'off'}</Btn>;
  return (
    <div data-ui className="pointer-events-auto absolute inset-0 z-40 grid place-items-center bg-[#030911]/75 p-3" onClick={(e) => e.target === e.currentTarget && setState({ modal: null })}>
      <div role="dialog" aria-modal="true" className="nl-panel nl-scroll flex max-h-full w-full max-w-2xl flex-col gap-3 overflow-y-auto p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-[0.2em] text-cyan-300">{s.modal === 'help' ? 'How to interact' : s.modal === 'settings' ? 'Settings' : 'About and data sources'}</h2>
          <Btn autoFocus onClick={() => setState({ modal: null })}>Close ✕</Btn>
        </div>
        {s.modal === 'help' && (
          <>
            <table className="text-left text-xs"><tbody>
              {GESTURES.map(([g, how, what]) => <tr key={g} className="border-t border-cyan-400/10 align-top"><th className="py-1.5 pr-3 font-semibold text-emerald-300">{g}</th><td className="pr-3 text-slate-300">{how}</td><td className="text-slate-100">{what}</td></tr>)}
            </tbody></table>
            <p className="text-xs text-slate-300"><b>Without a camera:</b> drag to turn · right-drag or Shift-drag to move · wheel or two-finger pinch to resize · click or tap to select. Keys: arrows turn, +/− size, [ ] slice, L labels, F freeze, C recenter, R reset, P presentation, Esc close.</p>
          </>
        )}
        {s.modal === 'settings' && (
          <>
            <div className="flex flex-wrap items-center gap-1 text-xs">Quality:
              {(['auto', 'performance', 'balanced', 'high'] as Quality[]).map((q) => <Btn key={q} active={st.quality === q} onClick={() => set({ quality: q })}>{q}</Btn>)}
              <span className="text-slate-400">(geometry detail applies after reload)</span>
            </div>
            <div className="grid grid-cols-2 gap-1 sm:grid-cols-3">
              {toggle('mirror', 'Mirror view')}{toggle('skeleton', 'Hand skeleton')}{toggle('confidence', 'Hand scores')}{toggle('leftHanded', 'Left-handed')}
              {toggle('reducedMotion', 'Reduced motion')}{toggle('highContrast', 'High contrast')}{toggle('muted', 'Mute')}{toggle('diagnostics', 'Diagnostics')}{toggle('frontCamera', 'Front camera')}{toggle('occlusion', 'Hand occlusion')}{toggle('faceFit', 'Adapt to face shape')}
            </div>
            <Slider label="Text size" value={st.textScale} min={0.9} max={1.35} step={0.05} format={pct} onChange={(v) => set({ textScale: v })} />
            <Slider label="Pinch sensitivity" value={st.sensitivity} min={0.7} max={1.4} step={0.05} format={pct} onChange={(v) => set({ sensitivity: v })} />
            <Slider label="Dwell time" value={st.dwellMs} min={500} max={2000} step={100} format={(v) => `${v} ms`} onChange={(v) => set({ dwellMs: v })} />
            <Slider label="Volume" value={st.volume} min={0} max={1} step={0.05} format={pct} onChange={(v) => set({ volume: v })} />
            <p className="text-xs text-slate-400">Head fit (approximate alignment to your face)</p>
            <Slider label="Skull size" value={st.fitScale} min={0.8} max={1.25} step={0.01} format={pct} onChange={(v) => set({ fitScale: v })} />
            <Slider label="Height (cm, face model)" value={st.fitHeight} min={-4} max={4} step={0.1} format={(v) => v.toFixed(1)} onChange={(v) => set({ fitHeight: v })} />
            <Slider label="Depth (cm, face model)" value={st.fitDepth} min={-4} max={4} step={0.1} format={(v) => v.toFixed(1)} onChange={(v) => set({ fitDepth: v })} />
            <Slider label="Hand depth correction (+ = farther)" value={st.occlusionOffset} min={-10} max={10} step={0.5} format={(v) => `${v} cm`} onChange={(v) => set({ occlusionOffset: v })} />
            <p className="text-xs text-slate-400">Hand depth is estimated from one camera. Adjust if fingers hide the skull too much or too little.</p>
            <Offline />
          </>
        )}
        {s.modal === 'about' && (
          <div className="space-y-3 text-xs leading-relaxed text-slate-200">
            <p>{DISCLAIMER}</p>
            <p>Camera frames are processed on this device only. Nothing is uploaded, recorded or used to identify anyone; turning the camera off stops the media tracks. The tracking engine and models ship with the app; only if a bundled copy is missing or damaged is the same file fetched from jsDelivr or Google storage and checked by SHA-256 (a download only: no video or usage data is sent).</p>
            {assets.assets.map((a) => (
              <div key={a.name} className="border-t border-cyan-400/15 pt-2">
                <p className="font-semibold text-white">{a.name} <span className="font-normal text-slate-400">· {a.version}</span></p>
                <p>{a.attribution}</p>
                <p><a className="underline" href={a.source} target="_blank" rel="noreferrer">Source</a> · <a className="underline" href={a.licenseUrl} target="_blank" rel="noreferrer">{a.license}</a></p>
                <p className="text-slate-400">Changes: {a.modifications}</p>
              </div>
            ))}
            <p className="text-slate-400">Head fit residual to the face model: about 13 mm RMS. Left and right always refer to the specimen/patient.</p>
            <a className="nl-btn inline-block" href={asset('downloads/neurolens-source.zip')} download>Download source code (ZIP)</a>
          </div>
        )}
      </div>
    </div>
  );
}

export function RadialMenu({ rt }: { rt: Runtime }) {
  const s = useApp();
  if (!s.radial) return null;
  const items: [string, () => void][] = [
    ...TOOLS.filter(([t]) => t !== 'explore').map(([t, name]) => [name, () => rt.setTool(t)] as [string, () => void]),
    ...(s.camera === 'live' ? [[s.attach === 'free' ? 'Reattach' : 'Detach', () => { if (s.attach === 'free') rt.controller.attach(); else rt.controller.detach(); setState({ radial: false }); }] as [string, () => void]] : []),
    [s.brainOut ? 'Return brain' : 'Extract brain', () => { extractBrain(rt); setState({ radial: false }); }],
    ['Next view', () => { const order = ['realistic', 'atlas', 'xray', 'holo', 'mri'] as const; rt.setMode(order[(order.indexOf(s.mode) + 1) % 5]); }],
    ['Reset all', () => rt.restore()],
  ];
  return (
    <div data-ui className="pointer-events-auto absolute inset-0 z-30 grid place-items-center bg-[#030911]/40" onClick={(e) => e.target === e.currentTarget && setState({ radial: false })}>
      <div className="relative h-[min(86vw,420px)] w-[min(86vw,420px)] rounded-full border border-cyan-400/25">
        {items.map(([name, run], i) => {
          const a = (i / items.length) * Math.PI * 2 - Math.PI / 2;
          return <button key={name} className="nl-radial" style={{ left: `${50 + 43 * Math.cos(a)}%`, top: `${50 + 43 * Math.sin(a)}%` }} onClick={run}>{name}</button>;
        })}
        <button className="nl-radial !border-amber-300/60 !text-amber-200" style={{ left: '50%', top: '50%' }} onClick={() => setState({ radial: false })}>Close</button>
      </div>
    </div>
  );
}

export function extractBrain(rt: Runtime) {
  const brainOut = !rt.engine.state.brainOut;
  if (brainOut) {
    if (rt.engine.state.attach === 'attached') rt.controller.detach();
    rt.controller.recenter();
    rt.controller.zoom(0.72);
    rt.controller.object.position.x -= 4;
  }
  setState((s) => ({ brainOut, opacity: { ...s.opacity, cortex: 1, cerebellum: 1, brainstem: 1 } }));
}

export function Calibration() {
  const s = useApp();
  if (!s.calibrating) return null;
  return (
    <div data-ui className="nl-panel pointer-events-auto absolute bottom-20 left-1/2 z-20 w-[min(92vw,380px)] -translate-x-1/2 p-3 text-center">
      <p className="text-[0.68em] uppercase tracking-[0.2em] text-cyan-300">Calibration · step {s.calibStep + 1} of {CALIBRATION.length}</p>
      <p className="my-1 text-white" aria-live="polite">{CALIBRATION[s.calibStep]}</p>
      <div className="mb-2 flex gap-1">{CALIBRATION.map((c, i) => <i key={c} className={`h-1 flex-1 ${i < s.calibStep ? 'bg-emerald-300' : i === s.calibStep ? 'bg-cyan-400' : 'bg-white/10'}`} />)}</div>
      <p className="mb-2 text-[0.68em] text-slate-400">{s.faceTracked ? '● face tracked' : '○ looking for a face (check lighting)'} · hands {s.handCount}</p>
      <div className="flex justify-center gap-2">
        <Btn onClick={() => setState({ calibStep: Math.min(s.calibStep + 1, CALIBRATION.length - 1), calibrating: s.calibStep + 1 < CALIBRATION.length })}>Skip step</Btn>
        <Btn onClick={() => setState({ calibrating: false })}>Skip calibration</Btn>
      </div>
    </div>
  );
}

export function Diagnostics({ rt }: { rt: Runtime }) {
  const ref = useRef<HTMLPreElement>(null);
  useEffect(() => {
    const id = setInterval(() => {
      const d = rt.diag;
      const live = rt.engine.state.camera === 'live';
      if (ref.current) ref.current.textContent = [
        `render       ${d.fps.toFixed(0)} fps`, `face infer   ${live ? d.faceMs.toFixed(1) + ' ms' : '—'}`, `hand infer   ${live ? d.handMs.toFixed(1) + ' ms' : '—'}`,
        `infer rate   ${live ? d.rate.toFixed(1) + ' /s' : '—'}`, `result age   ${live ? d.age.toFixed(0) + ' ms' : '—'}`, `dropped      ${d.dropped}`,
        `pipeline     ${d.path || '—'}`, `resolution   ${d.res}`, `draw calls   ${d.calls}`, `triangles    ${d.triangles.toLocaleString()}`, `labels vol   ${d.volume}`, `memory       ${d.heap}`,
      ].join('\n');
    }, 500);
    return () => clearInterval(id);
  }, [rt]);
  return <pre ref={ref} data-testid="diagnostics" className="nl-panel pointer-events-none absolute bottom-24 left-24 z-10 p-2 text-[10px] leading-snug text-emerald-200" />;
}
