import { useState } from 'react';
import { BY_ID, LAYERS, REFERENCES, STRUCTURES } from '../anatomy';
import type { Runtime } from '../app/runtime';
import { setState, useApp, type Mode, type Tool } from '../app/store';
import { PRESETS, QUESTIONS, TOUR } from '../education/content';
import { Btn, pct, Section, Slider } from './common';
import { SlicePanel } from './SlicePanel';

export const TOOLS: [Tool, string, string][] = [
  ['explore', 'Explore', '◎'], ['layers', 'Layers', '≋'], ['opacity', 'Opacity', '◐'], ['rotate', 'Turn', '⟳'], ['explode', 'Explode', '✳'],
  ['slice', 'Slice', '⌁'], ['magnifier', 'Lens', '⌕'], ['spotlight', 'Spotlight', '✦'], ['learn', 'Learn', '✎'],
];
export const MODES: [Mode, string][] = [['realistic', 'Anatomy'], ['xray', 'X-ray'], ['atlas', 'Atlas'], ['holo', 'Holo'], ['mri', 'MRI ref']];

export function ToolRail({ rt }: { rt: Runtime }) {
  const s = useApp();
  return (
    <nav data-ui aria-label="Tools" className="nl-panel nl-rail pointer-events-auto">
      {TOOLS.map(([id, name, icon]) => (
        <Btn key={id} active={s.tool === id} className="nl-tool" onClick={() => rt.setTool(id)}><span aria-hidden className="text-lg leading-none">{icon}</span><span>{name}</span></Btn>
      ))}
    </nav>
  );
}

function InfoCard({ rt }: { rt: Runtime }) {
  const s = useApp();
  const st = s.selected ? BY_ID.get(s.selected) : null;
  if (!st || (s.quiz.active && !s.quiz.answered)) return null;
  return (
    <Section title="Selected structure" extra={<button className="nl-x" onClick={() => setState({ selected: null })} aria-label="Clear selection">✕</button>}>
      <div>
        <p className="flex items-center gap-2 text-[1em] font-medium text-white"><i className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: st.color }} />{st.name}</p>
        <p className="text-[0.7em] italic text-slate-400">{st.latin} · {st.parent} · {st.side}</p>
      </div>
      <p className="text-[0.8em] leading-relaxed text-slate-200">{st.description}</p>
      <div className="grid grid-cols-3 gap-1">
        <Btn active={s.isolated === st.id} onClick={() => setState({ isolated: s.isolated === st.id ? null : st.id })}>Isolate</Btn>
        <Btn onClick={() => setState({ hidden: [...s.hidden, st.id], selected: null })}>Hide</Btn>
        <Btn onClick={() => { setState({ isolated: null, hidden: [] }); }}>Restore all</Btn>
        {s.explode > 0 && ['bone', 'mandible', 'teeth'].includes(st.group) && <Btn className="col-span-3" onClick={() => rt.engine.resetPart(st.id)}>Put this bone back</Btn>}
        <Btn className="col-span-3" onClick={() => { rt.setTool('rotate'); setState({ isolated: st.id }); }}>Inspect on its own</Btn>
      </div>
      <p className="text-[0.62em] leading-snug text-slate-500">Geometry: {st.source}. Text reference: <a className="underline" href={REFERENCES[2].url} target="_blank" rel="noreferrer">OpenStax A&amp;P 2e</a> (summary).</p>
    </Section>
  );
}

function Layers({ rt }: { rt: Runtime }) {
  const s = useApp();
  return (
    <Section title="Layers">
      <div className="grid grid-cols-2 gap-1">{Object.keys(PRESETS).map((p) => <Btn key={p} onClick={() => rt.preset(p)}>{p}</Btn>)}</div>
      {LAYERS.map((l) => <Slider key={l.key} label={l.name} value={s.opacity[l.key]} min={0} max={1} step={0.01} format={pct} onChange={(v) => setState({ opacity: { ...s.opacity, [l.key]: v } })} />)}
    </Section>
  );
}

function AnatomyIndex({ rt }: { rt: Runtime }) {
  const s = useApp();
  const [q, setQ] = useState('');
  const list = STRUCTURES.filter((x) => `${x.name} ${x.latin} ${x.parent}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <Section title={`Anatomy index (${STRUCTURES.length})`}>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search structures" aria-label="Search structures" className="w-full rounded border border-cyan-400/25 bg-black/30 px-2 py-1.5 text-[0.8em]" />
      <ul className="nl-scroll max-h-44 overflow-y-auto">
        {list.map((x) => (
          <li key={x.id} className="flex items-center">
            <button className={`flex-1 py-1 text-left text-[0.76em] hover:text-cyan-200 ${s.selected === x.id ? 'text-emerald-300' : 'text-slate-300'}`} onClick={() => rt.focus(x.id)}>
              <i className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: x.color }} />{x.name}
            </button>
            {s.hidden.includes(x.id) && <button className="text-[0.7em] text-amber-300" onClick={() => setState({ hidden: s.hidden.filter((h) => h !== x.id) })}>show</button>}
          </li>
        ))}
      </ul>
    </Section>
  );
}

function Learn({ rt }: { rt: Runtime }) {
  const s = useApp();
  const { quiz } = s;
  if (quiz.active) {
    const done = quiz.index >= quiz.order.length;
    const q = done ? null : QUESTIONS[quiz.order[quiz.index]];
    return (
      <Section title="Anatomy quiz" extra={<button className="nl-x" onClick={() => setState({ quiz: { ...quiz, active: false }, selected: null })}>Exit</button>}>
        {done ? (
          <>
            <p className="text-lg text-white">Score: {quiz.score} / {quiz.order.length}</p>
            <p className="text-[0.75em] text-slate-300">Points count only first-try answers. {quiz.attempts} selections made.</p>
            <Btn onClick={() => rt.startQuiz()}>Try again</Btn>
          </>
        ) : (
          <>
            <p className="text-[0.7em] text-slate-400">Question {quiz.index + 1} of {quiz.order.length} · score {quiz.score}</p>
            <p className="text-[1.05em] font-medium text-white">{q!.prompt}</p>
            <p className="text-[0.7em] text-slate-400">Point and pinch (or click) the structure on the model. Turn it to reach hidden parts.</p>
            <div aria-live="polite">
              {quiz.answered === 'correct' && <p className="text-emerald-300">✓ Correct. {q!.explain}</p>}
              {quiz.answered === 'wrong' && <p className="text-amber-300">✗ That is the {BY_ID.get(s.selected!)?.name.toLowerCase()}. Try again.</p>}
            </div>
            <div className="grid grid-cols-2 gap-1">
              <Btn disabled={!quiz.answered} active={quiz.answered === 'correct'} onClick={() => rt.nextQuestion()}>Next</Btn>
              <Btn onClick={() => rt.nextQuestion()}>Skip</Btn>
            </div>
          </>
        )}
      </Section>
    );
  }
  if (s.tour !== null) {
    const t = TOUR[s.tour];
    return (
      <Section title={`Guided tour ${s.tour + 1}/${TOUR.length}`} extra={<button className="nl-x" onClick={() => rt.tourStep(null)}>Exit</button>}>
        <p className="font-medium text-white">{t.title}</p>
        <p className="text-[0.82em] text-slate-200">{t.text}</p>
        <div className="grid grid-cols-2 gap-1">
          <Btn disabled={s.tour === 0} onClick={() => rt.tourStep(s.tour! - 1)}>Back</Btn>
          <Btn active onClick={() => rt.tourStep(s.tour! + 1)}>{s.tour === TOUR.length - 1 ? 'Finish' : 'Next'}</Btn>
        </div>
      </Section>
    );
  }
  return (
    <Section title="Learn">
      <Btn className="w-full" onClick={() => rt.tourStep(0)}>Start guided tour ({TOUR.length} stops)</Btn>
      <Btn className="w-full" onClick={() => rt.startQuiz()}>Start quiz ({QUESTIONS.length} questions)</Btn>
    </Section>
  );
}

export function RightPanel({ rt }: { rt: Runtime }) {
  const s = useApp();
  const [open, setOpen] = useState(true);
  const t = s.tool;
  const content = t !== 'explore' || s.selected || s.quiz.active || s.tour !== null;
  if (s.workstation && s.mode === 'mri') return null;
  if (!content && s.mode !== 'atlas') return null;
  return (
    <aside data-ui className={`nl-panel nl-right pointer-events-auto ${open ? '' : 'nl-collapsed'}`}>
      <button className="nl-x self-end" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Hide panel ▾' : 'Show panel ▴'}</button>
      {open && (
        <div className="nl-scroll min-h-0 space-y-3 overflow-y-auto pr-1">
          {(s.quiz.active || s.tour !== null || t === 'learn') && <Learn rt={rt} />}
          {(t === 'slice' || s.mode === 'mri') && <SlicePanel rt={rt} />}
          {t === 'opacity' && (
            <Section title="Skull opacity">
              <Slider label="Skull and jaw" value={s.opacity.skull} min={0} max={1} step={0.01} format={pct} onChange={(v) => setState({ opacity: { ...s.opacity, skull: v, mandible: v, teeth: Math.max(v, 0.35) } })} />
              <p className="text-[0.7em] text-slate-400">Pinch the slider and drag sideways to reveal the brain.</p>
              <div className="grid grid-cols-3 gap-1">{[1, 0.3, 0].map((v) => <Btn key={v} onClick={() => setState({ opacity: { ...s.opacity, skull: v, mandible: v, teeth: v ? 1 : 0 } })}>{v === 1 ? 'Restore' : pct(v)}</Btn>)}</div>
            </Section>
          )}
          {t === 'layers' && <><Layers rt={rt} /><AnatomyIndex rt={rt} /></>}
          {t === 'explode' && s.mode !== 'mri' && (
            <Section title="Exploded skull">
              <Slider label="Separation" value={s.explode} min={0} max={1} step={0.01} format={pct} onChange={(v) => setState({ explode: v, opacity: { ...s.opacity, skull: 1, mandible: 1, teeth: 1 } })} />
              <p className="text-[0.7em] text-slate-400">Pinch a separated bone to move it. Choose the Turn tool to rotate it instead.</p>
              <Btn className="w-full" onClick={() => { setState({ explode: 0, isolated: null }); rt.engine.resetParts(); }}>Reassemble skull</Btn>
            </Section>
          )}
          {t === 'rotate' && (
            <Section title="Turn and size">
              <div className="grid grid-cols-3 gap-1">
                <span /><Btn onClick={() => rt.controller.rotate(0, -0.3)}>Tilt ↑</Btn><span />
                <Btn onClick={() => rt.controller.rotate(-0.3, 0)}>↶ Turn</Btn><Btn onClick={() => rt.controller.recenter()}>Front</Btn><Btn onClick={() => rt.controller.rotate(0.3, 0)}>Turn ↷</Btn>
                <Btn onClick={() => rt.controller.zoom(1 / 1.15)}>Smaller</Btn><Btn onClick={() => rt.controller.rotate(0, 0.3)}>Tilt ↓</Btn><Btn onClick={() => rt.controller.zoom(1.15)}>Larger</Btn>
              </div>
              {s.attach === 'attached' && <p className="text-[0.72em] text-amber-300">Detach the skull from your head to turn it freely.</p>}
            </Section>
          )}
          {t === 'magnifier' && <p className="text-[0.75em] text-slate-300">Point at the model: the lens shows a second, 2.6× rendering pass of that spot. (Not available in X-ray mode.)</p>}
          {t === 'spotlight' && <p className="text-[0.75em] text-slate-300">Point at a region to illuminate it and dim its surroundings.</p>}
          <InfoCard rt={rt} />
          {s.mode === 'atlas' && (
            <Section title="Atlas legend">
              <ul className="nl-scroll grid max-h-36 grid-cols-2 gap-x-2 overflow-y-auto">
                {STRUCTURES.filter((x) => !['skin', 'teeth'].includes(x.group) && (s.opacity.skull > 0.5 ? ['bone', 'mandible'].includes(x.group) : !['bone', 'mandible'].includes(x.group))).map((x) => (
                  <li key={x.id}><button className="py-0.5 text-left text-[0.66em] leading-tight text-slate-300" onClick={() => rt.focus(x.id)}><i className="mr-1 inline-block h-2 w-2" style={{ background: x.color }} />{x.name}</button></li>
                ))}
              </ul>
            </Section>
          )}
        </div>
      )}
    </aside>
  );
}
