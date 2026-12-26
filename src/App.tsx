import { useEffect, useRef, useState } from 'react';
import { Runtime } from './app/runtime';
import { getState, interactionState, setState, useApp } from './app/store';
import { Btn } from './ui/common';
import { Calibration, Diagnostics, DISCLAIMER, extractBrain, Modal, RadialMenu } from './ui/Overlays';
import { MODES, RightPanel, ToolRail } from './ui/Panels';
import { asset } from './utilities/asset';
import { isEmbedded } from './camera/camera';
import { Feedback } from './ui/Feedback';
import { Workstation } from './ui/Workstation';

function StartScreen({ rt }: { rt: Runtime }) {
  const s = useApp();
  return (
    <div data-ui className="nl-start pointer-events-auto absolute inset-0 z-20 flex items-end overflow-y-auto sm:items-center">
      <div className="m-4 max-w-md sm:ml-[7vw]">
        <p className="text-xs uppercase tracking-[0.38em] text-cyan-300">Interactive AR anatomy lab</p>
        <h1 className="mt-2 text-4xl font-extralight tracking-[0.22em] text-white sm:text-5xl">NEURO<span className="font-semibold text-cyan-300">LENS</span></h1>
        <p className="mt-4 text-sm leading-relaxed text-slate-300">Wear a reference skull on your own head, lift it off with both hands, and cut through the brain inside it.</p>
        <div className="mt-6 flex flex-col gap-2">
          <Btn className="nl-primary" onClick={() => void rt.startCamera()}>Start AR Lab</Btn>
          <Btn className="!py-3" onClick={() => rt.explore()}>Explore without camera</Btn>
          <div className="grid grid-cols-3 gap-2">
            <Btn onClick={() => setState({ modal: 'help' })}>How to interact</Btn>
            <Btn onClick={() => setState({ modal: 'settings' })}>Settings</Btn>
            <Btn onClick={() => setState({ modal: 'about' })}>About &amp; data</Btn>
          </div>
        </div>
        <p className="mt-4 text-[11px] leading-relaxed text-slate-400">The camera is requested only when you press Start. Video is processed locally and never uploaded. {DISCLAIMER}</p>
        {isEmbedded() && <p className="mt-2 text-[11px] text-amber-300">Embedded preview: if the camera is blocked, <a className="underline" href={location.href} target="_blank" rel="noreferrer">open the standalone page</a>.</p>}
        {s.loading && <p className="mt-2 text-xs text-cyan-300">{s.loading.label} ({s.loading.done}/{s.loading.total})</p>}
      </div>
    </div>
  );
}

const HINTS: Record<string, string> = {
  HEAD_ATTACHED: 'Pinch both sides of the skull, then pull to detach',
  DETACH_ARMED: 'Grabbed. Pull away from your head',
  FREE_OBJECT: 'Pinch-drag to move · two hands to resize · hold an open palm for tools',
  ONE_HAND_GRAB: 'Release to leave it in place',
  TWO_HAND_MANIPULATION: 'Spread to enlarge · turn like a wheel to roll',
  SLICE_CONTROL: 'Flat hand moves the plane · pinch to lock',
  TRACKING_LOST: 'Face lost. Holding the last pose',
  CALIBRATION: 'Follow the calibration steps',
  QUIZ: 'Select the requested structure',
};

function Lab({ rt }: { rt: Runtime }) {
  const s = useApp();
  const state = interactionState(s);
  const live = s.camera === 'live';
  // status messages replace the hint for a few seconds
  useEffect(() => { if (!s.message) return; const t = setTimeout(() => setState({ message: '' }), 6000); return () => clearTimeout(t); }, [s.message]);
  const touch = matchMedia('(pointer: coarse)').matches;
  const hint = live ? HINTS[state] : touch ? 'Drag to turn · two fingers to move and resize · tap to select' : 'Drag to turn · Shift-drag to move · wheel to zoom · click to select';
  if (s.presentation) return <Btn data-ui className="pointer-events-auto absolute right-3 top-3 z-20 opacity-60" onClick={() => setState({ presentation: false })}>Exit presentation</Btn>;
  return (
    <>
      <header data-ui className="nl-top pointer-events-auto">
        <p className="shrink-0 text-sm font-light tracking-[0.25em] text-white">NEURO<b className="text-cyan-300">LENS</b></p>
        <div className="nl-scroll flex min-w-0 gap-1 overflow-x-auto" role="group" aria-label="Visualization mode">
          {MODES.map(([m, n]) => <Btn key={m} active={s.mode === m} onClick={() => rt.setMode(m)}>{n}</Btn>)}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2 text-[11px] text-slate-300">
          <span className="nl-status"><i className={live ? 'bg-emerald-300' : s.camera === 'off' ? 'bg-slate-500' : 'bg-amber-300'} />Camera {s.camera}</span>
          {live && <span className="nl-status"><i className={s.faceTracked ? 'bg-emerald-300' : 'bg-amber-300'} />Face</span>}
          {live && <span className="nl-status"><i className={s.handCount ? 'bg-emerald-300' : 'bg-slate-500'} />Hands {s.handCount}</span>}
          <Btn onClick={() => setState({ modal: 'help' })} aria-label="Help">?</Btn>
          <Btn onClick={() => setState({ modal: 'settings' })} aria-label="Settings">⚙</Btn>
          <Btn onClick={() => setState({ modal: 'about' })} aria-label="About, data sources and disclaimer">ⓘ</Btn>
        </div>
      </header>

      {(s.mode === 'xray' || s.mode === 'mri' || s.mode === 'holo') && (
        <p className={`nl-banner ${s.mode === 'mri' ? 'text-violet-200' : 'text-cyan-100'}`}>
          {s.mode === 'xray' && <><b>SIMULATED X-RAY</b> · Educational visualization, not an acquired radiograph</>}
          {s.mode === 'mri' && <><b>REFERENCE MRI ATLAS</b> · Population-derived educational data · Not a scan of you</>}
          {s.mode === 'holo' && <><b>HOLOGRAPHIC</b> · Stylised rendering of the reference model</>}
        </p>
      )}

      {!(s.workstation && s.mode === 'mri') && <ToolRail rt={rt} />}
      <RightPanel rt={rt} />

      <footer data-ui className="nl-bottom pointer-events-auto">
        <div className="min-w-0 flex-1">
          <p className="text-[10px] tracking-[0.16em] text-emerald-300" data-testid="state">{state.replace(/_/g, ' ')}{s.frozen ? ' · FROZEN' : ''}</p>
          <p className="truncate text-[11px] text-slate-300" aria-live="polite">{s.message || hint}</p>
        </div>
        <div className="nl-scroll flex gap-1 overflow-x-auto">
          {live && s.attach === 'attached' && <Btn onClick={() => rt.controller.detach()}>Detach</Btn>}
          {live && s.attach === 'free' && <Reattach rt={rt} />}
          <Btn active={s.brainOut} onClick={() => extractBrain(rt)}>{s.brainOut ? 'Return brain' : 'Extract brain'}</Btn>
          <Btn onClick={() => rt.controller.recenter()}>Recenter</Btn>
          <Btn active={s.frozen} onClick={() => setState({ frozen: !s.frozen })}>Freeze</Btn>
          <Btn active={s.labels} onClick={() => setState({ labels: !s.labels })}>Labels</Btn>
          <Btn onClick={() => rt.restore()}>Restore</Btn>
          <Btn onClick={() => setState({ radial: true })}>Menu</Btn>
          <Btn onClick={() => setState({ presentation: true })}>Present</Btn>
          {s.mode === 'mri' && <Btn active={s.workstation} onClick={() => setState({ workstation: !s.workstation })}>MRI workstation</Btn>}
          {s.mode !== 'mri' && !live && <Btn active={s.brainRef} onClick={() => { rt.controller.recenter(); setState({ brainRef: !s.brainRef, selected: null, isolated: null, explode: 0, brainOut: false }); }}>Compare brains</Btn>}
          {live ? <><Btn onClick={() => void rt.switchCamera()}>Switch camera</Btn><Btn onClick={() => setState({ calibrating: true, calibStep: 0 })}>Recalibrate</Btn><Btn onClick={() => rt.stopCamera()}>Camera off</Btn></>
            : <Btn disabled={s.camera === 'requesting' || s.camera === 'loading'} onClick={() => void rt.startCamera()}>Camera on</Btn>}
        </div>
      </footer>
    </>
  );
}

/** Reattaching needs a deliberate second press. */
function Reattach({ rt }: { rt: Runtime }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => { if (!armed) return; const t = setTimeout(() => setArmed(false), 10000); return () => clearTimeout(t); }, [armed]);
  return <Btn active={armed} onClick={() => { if (armed) { setState({ brainOut: false, explode: 0 }); rt.controller.attach(); } setArmed(!armed); }}>{armed ? 'Confirm reattach' : 'Reattach'}</Btn>;
}

export default function App() {
  const s = useApp();
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [rt, setRt] = useState<Runtime | null>(null);

  useEffect(() => {
    let r: Runtime;
    try {
      r = new Runtime(canvas.current!, overlay.current!, video.current!, stage.current!);
    } catch (e) {
      setState({ loadError: `3D rendering is unavailable (WebGL 2 required): ${(e as Error).message}` });
      return;
    }
    setRt(r);
    void r.loadAnatomy();
    (window as unknown as { __neurolens: unknown }).__neurolens = { rt: r, getState, setState };
    if ('serviceWorker' in navigator && import.meta.env.PROD && window.isSecureContext)
      navigator.serviceWorker.register(asset('sw.js')).catch(() => {});
    return () => r.dispose();
  }, []);

  const mirrored = s.settings.mirror && s.camera === 'live';
  return (
    <main ref={stage} style={{ fontSize: `${14 * s.settings.textScale}px` }}
      className={`nl-stage ${s.settings.highContrast ? 'nl-contrast' : ''} ${s.settings.leftHanded ? 'nl-left' : ''} ${s.settings.reducedMotion ? 'nl-still' : ''} ${s.camera === 'live' ? 'nl-live' : ''}`}>
      <video ref={video} playsInline muted className="absolute inset-0 h-full w-full object-cover" style={{ transform: mirrored ? 'scaleX(-1)' : undefined, visibility: s.camera === 'live' || s.camera === 'loading' ? 'visible' : 'hidden' }} />
      <canvas ref={canvas} data-testid="scene" aria-label="3D anatomy view" className="absolute inset-0 h-full w-full touch-none" style={{ transform: mirrored ? 'scaleX(-1)' : undefined }} />
      <canvas ref={overlay} className="pointer-events-none absolute inset-0 h-full w-full" />
      <div className="pointer-events-none absolute inset-0">
        {rt && (s.screen === 'start' ? <StartScreen rt={rt} /> : <Lab rt={rt} />)}
        {rt && s.screen === 'lab' && <Workstation rt={rt} />}
        <Feedback />
        {s.brainRef && s.mode !== 'mri' && s.screen === 'lab' && (
          <p role="note" className="nl-panel absolute bottom-16 left-1/2 w-[min(94vw,560px)] -translate-x-1/2 px-3 py-1.5 text-center text-xs">Two different references, not registered to each other. One side: single-specimen BodyParts3D lobes. Other side: MNI ICBM152 population-average surface (complete, not parcellated).</p>
        )}
        {rt && <RadialMenu rt={rt} />}
        <Calibration />
        <Modal />
        {rt && s.settings.diagnostics && <Diagnostics rt={rt} />}
        {s.screen === 'lab' && (s.loading || s.camera === 'loading' || s.camera === 'requesting') && (
          <div className="nl-panel absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 px-5 py-3 text-center text-sm" role="status">
            {s.camera === 'requesting' && <p>Waiting for camera permission…</p>}
            {s.camera === 'loading' && <><p>{s.cameraNote || 'Initialising face and hand models…'}</p><Btn className="pointer-events-auto mt-2" data-ui onClick={() => rt?.stopCamera()}>Cancel</Btn></>}
            {s.loading && <p className="text-cyan-300">{s.loading.label} · {s.loading.done}/{s.loading.total} files</p>}
          </div>
        )}
        {(s.cameraError && s.camera === 'error') && (
          <div data-ui role="alert" className="nl-panel pointer-events-auto absolute left-1/2 top-16 z-30 w-[min(92vw,420px)] -translate-x-1/2 border-amber-300/50 p-4 text-sm">
            <p className="text-amber-200">{s.cameraError}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Btn onClick={() => rt?.explore()}>Explore without camera</Btn>
              <Btn onClick={() => void rt?.startCamera()}>Retry</Btn>
              <a className="nl-btn" href={location.href} target="_blank" rel="noreferrer">Open standalone</a>
            </div>
          </div>
        )}
        {s.loadError && (
          <div data-ui role="alert" className="nl-panel pointer-events-auto absolute bottom-24 left-1/2 z-30 w-[min(92vw,420px)] -translate-x-1/2 border-amber-300/50 p-3 text-sm text-amber-200">
            {s.loadError} <Btn onClick={() => void rt?.loadAnatomy()}>Retry</Btn> <Btn onClick={() => setState({ loadError: '' })}>Dismiss</Btn>
          </div>
        )}
      </div>
    </main>
  );
}
