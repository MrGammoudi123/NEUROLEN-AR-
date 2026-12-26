import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from '../utils/cn';

export function Btn({ active, className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return <button type="button" aria-pressed={active} className={cn('nl-btn', active && 'nl-btn-on', className)} {...p} />;
}

export function Slider({ label, value, min, max, step = 1, onChange, format }: {
  label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; format?: (v: number) => string;
}) {
  return (
    <label className="block">
      <span className="flex justify-between text-[0.72em] text-slate-300">
        <span>{label}</span><span className="tabular-nums text-cyan-300">{format ? format(value) : value}</span>
      </span>
      <input type="range" aria-label={label} className="nl-range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

export function Section({ title, children, extra }: { title: string; children: ReactNode; extra?: ReactNode }) {
  return (
    <section className="border-t border-cyan-400/15 pt-2 first:border-0 first:pt-0">
      <h3 className="mb-1.5 flex items-center justify-between text-[0.68em] font-semibold uppercase tracking-[0.18em] text-cyan-300/80">{title}{extra}</h3>
      <div className="space-y-2">{children}</div>
    </section>
  );
}
export const pct = (v: number) => `${Math.round(v * 100)}%`;
