/** Tiny procedural interface sounds (original, no assets). */
let ctx: AudioContext | null = null;
export function unlockAudio() {
  ctx ??= typeof AudioContext !== 'undefined' ? new AudioContext() : null;
  void ctx?.resume();
}
const TONES: Record<string, [number, number, number]> = {
  pinch: [660, 880, 0.05], select: [520, 780, 0.09], detach: [220, 660, 0.3], attach: [660, 330, 0.28],
  lock: [900, 900, 0.07], success: [520, 1040, 0.3], wrong: [240, 160, 0.22], ready: [392, 784, 0.35],
};
export function play(name: keyof typeof TONES, volume: number) {
  if (!ctx || ctx.state !== 'running' || volume <= 0) return;
  const [f0, f1, dur] = TONES[name];
  const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
  o.type = 'sine';
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(volume * 0.12, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}
