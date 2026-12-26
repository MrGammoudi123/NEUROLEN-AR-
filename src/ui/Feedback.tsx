import { useApp } from '../app/store';

const STYLE = { armed: 'border-cyan-300 text-cyan-200', accepted: 'border-emerald-300 text-emerald-200', rejected: 'border-amber-300 text-amber-200' };
const ICON = { armed: '◎', accepted: '✓', rejected: '✕' };

export function Feedback() {
  const s = useApp();
  return (
    <div aria-live="polite" className="absolute left-1/2 top-24 z-20 -translate-x-1/2">
      {s.feedback && <p className={`nl-panel whitespace-nowrap border px-4 py-1.5 text-sm ${STYLE[s.feedback.kind]}`}>{ICON[s.feedback.kind]} {s.feedback.text}</p>}
    </div>
  );
}
