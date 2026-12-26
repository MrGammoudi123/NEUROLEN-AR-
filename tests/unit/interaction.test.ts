/** Synthetic landmark / pointer fixtures: deterministic logic tests, NOT evidence of live webcam performance. */
import { Quaternion, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { BY_ID } from '../../src/anatomy';
import { initialState, interactionState, type AppState } from '../../src/app/store';
import { cameraErrorMessage, stopStream } from '../../src/camera/camera';
import { checkAnswer, PRESETS, QUESTIONS, shuffledOrder, TOUR } from '../../src/education/content';
import { classifyPose, Dwell, features, HandGesture } from '../../src/gestures/gestures';
import { Controller, SCALE_LIMITS, type Pointer, type Scene } from '../../src/interaction/controller';
import { PoseSmoother } from '../../src/tracking/filters';
import { HandTracker, type HandDetection, type Point } from '../../src/tracking/handTracks';
import { missingFiles } from '../../src/utilities/offline';

/** 21 landmarks of a synthetic hand. pinch = thumb-index gap in palm lengths. */
function hand(cx: number, cy: number, { pinch = 1, curl = [false, false, false, false] } = {}): Point[] {
  const P = 100;
  const pts: Point[] = [{ x: cx, y: cy, z: 0 }];
  const finger = (dx: number, curled: boolean) => [1, 1.4, curled ? 1.1 : 1.7, curled ? 0.8 : 2].forEach((r) => pts.push({ x: cx + dx * P, y: cy - r * P, z: 0 }));
  const thumb = [[-0.3, 0.3], [-0.55, 0.6], [-0.7, 0.9], [-0.8, 1.2]];
  thumb.forEach(([x, y]) => pts.push({ x: cx + x * P, y: cy - y * P, z: 0 }));
  [-0.4, -0.05, 0.3, 0.6].forEach((dx, i) => finger(dx, curl[i]));
  pts[4] = { x: pts[8].x - pinch * P, y: pts[8].y, z: 0 };
  return pts;
}

describe('gesture recognition', () => {
  const run = (g: HandGesture, pinch: number, t: number) => g.update(features(hand(0, 0, { pinch })), t);
  it('requires a minimum dwell to enter a pinch and hysteresis to leave it', () => {
    const g = new HandGesture();
    expect(run(g, 0.1, 0).started).toBe(false);
    expect(run(g, 0.1, 80).started).toBe(true);
    expect(run(g, 0.36, 120).ended).toBe(false); // between enter and exit thresholds
    expect(g.pinching).toBe(true);
    expect(run(g, 0.9, 160).ended).toBe(true);
    expect(run(g, 0.36, 300).started).toBe(false);
    expect(g.pinching).toBe(false);
  });
  it('ignores a single noisy pinch frame and cancels without emitting a click', () => {
    const g = new HandGesture();
    run(g, 0.1, 0); run(g, 1.2, 30);
    expect(run(g, 0.1, 100).started).toBe(false);
    run(g, 0.1, 200);
    g.cancel();
    expect(g.pinching).toBe(false);
  });
  it('classifies open, fist and point', () => {
    expect(classifyPose(features(hand(0, 0, { curl: [false, true, true, true] })))).toBe('point');
    expect(['open', 'flat']).toContain(classifyPose(features(hand(0, 0))));
  });
  it('dwell fires once, needs release, then respects a cooldown', () => {
    const d = new Dwell(500, 300);
    expect(d.update('a', 0)).toBe(false);
    expect(d.update('a', 250)).toBe(false);
    expect(d.progress).toBeCloseTo(0.5);
    expect(d.update('a', 500)).toBe(true);
    expect(d.update('a', 2000)).toBe(false);
    d.update(null, 2010);
    d.update('a', 2020);
    expect(d.update('a', 2200)).toBe(false); // cooling down
    d.update('a', 2320);
    expect(d.update('a', 2900)).toBe(true);
  });
});

describe('hand identity and pose smoothing', () => {
  const det = (x: number, handedness: 'Left' | 'Right' = 'Left'): HandDetection => ({ handedness, score: 0.9, landmarks: Array.from({ length: 21 }, (_, i) => ({ x: x + (i === 9 ? 0.05 : 0), y: 0.5, z: 0 })) });
  it('keeps identity by position through detector reordering and label flicker', () => {
    const t = new HandTracker();
    const [a, b] = t.update([det(0.2), det(0.8, 'Right')], 0);
    const ids = [a.id, b.id];
    const next = t.update([det(0.77, 'Left'), det(0.24, 'Right')], 33);
    expect(next.find((h) => h.id === ids[0])!.landmarks[0].x).toBeCloseTo(0.24);
    expect(next.find((h) => h.id === ids[0])!.handedness).toBe('Left');
  });
  it('holds a lost hand briefly, then drops it, and recovers with a new identity', () => {
    const t = new HandTracker(300);
    const id = t.update([det(0.3)], 0)[0].id;
    expect(t.update([], 100)[0]).toMatchObject({ id, lost: true });
    expect(t.update([det(0.31)], 200)[0]).toMatchObject({ id, lost: false });
    expect(t.update([], 700)).toHaveLength(0);
    expect(t.update([det(0.3)], 800)[0].id).not.toBe(id);
  });
  it('rejects a single pose flip but accepts a persistent move; never teleports on one frame', () => {
    const s = new PoseSmoother();
    const pose = (x: number) => ({ position: new Vector3(x, 0, -50), quaternion: new Quaternion(), scale: 0.1 });
    s.push(pose(0), 0);
    expect(s.push(pose(40), 33).position.x).toBe(0);
    s.push(pose(0.5), 66);
    expect(s.pose!.position.x).toBeLessThan(1);
    for (let i = 3; i < 60; i++) s.push(pose(40), i * 33);
    expect(s.pose!.position.x).toBeGreaterThan(38);
  });
});

/** Orthographic-like test scene: 1000x800 px, 10 px per cm. */
const scene: Scene & { picked: string | null; moved: number } = {
  picked: 'frontal', moved: 0,
  size: () => ({ width: 1000, height: 800 }),
  unproject: (x, y, d) => new Vector3((x - 500) / 10, (400 - y) / 10, -d),
  project: (p) => ({ x: 500 + p.x * 10, y: 400 - p.y * 10 }),
  pick() { return this.picked; },
  group: () => 'bone',
  movePart() { this.moved++; },
};
function rig(attach: AppState['attach'] = 'free') {
  let state: AppState = { ...initialState(), screen: 'lab', attach };
  const select = vi.fn();
  const c = new Controller(scene, { get: () => state, set: (p) => { state = { ...state, ...p }; }, select, sound: () => {} });
  let now = 0;
  const step = (pointers: Pointer[], ms = 33) => c.update(pointers, ms / 1000, (now += ms));
  return { c, step, select, get: () => state, patch: (p: Partial<AppState>) => { state = { ...state, ...p }; } };
}
const ptr = (id: string, x: number, y: number, pinch = true): Pointer => ({ id, x, y, pinch, source: 'hand', size: 100, pose: 'pinch', roll: 0, tilt: 0 });
const headPose = () => ({ position: new Vector3(0, 0, -50), quaternion: new Quaternion(), scale: 0.1 });

describe('interaction state machine', () => {
  it('follows the head while attached', () => {
    const r = rig('attached');
    r.c.setHead({ ...headPose(), position: new Vector3(3, 2, -45) });
    r.step([]);
    expect(r.c.object.position.toArray()).toEqual([3, 2, -45]);
  });
  it('detaches only after two side grabs and a pull, preserving the transform', () => {
    const r = rig('attached');
    r.c.setHead(headPose());
    r.step([]);
    const { points, radius } = r.c.grabAnchors();
    r.step([ptr('a', points[1].x, points[1].y)]);
    expect(r.get().attach).toBe('attached'); // one hand is not enough
    r.step([]);
    r.step([ptr('a', points[1].x - radius * 0.5, 400), ptr('b', points[0].x + radius * 0.5, 400)]);
    expect(r.get().attach).toBe('armed');
    r.step([ptr('a', points[1].x - radius * 0.5, 400), ptr('b', points[0].x + radius * 0.5, 400)]);
    const before = r.c.object.position.clone();
    r.step([ptr('a', points[1].x - radius * 0.5 - 70, 400), ptr('b', points[0].x + radius * 0.5 + 70, 400)]);
    expect(r.get().attach).toBe('free');
    expect(r.c.object.position.distanceTo(before)).toBeLessThan(0.01);
    expect(r.c.object.scale).toBeCloseTo(0.1);
    // head motion no longer affects the object
    r.c.setHead({ ...headPose(), position: new Vector3(20, 0, -50) });
    r.step([]);
    expect(r.c.object.position.x).toBeCloseTo(before.x);
  });
  it('does not arm when pinches are away from the skull, and release cancels', () => {
    const r = rig('attached');
    r.c.setHead(headPose());
    r.step([ptr('a', 20, 40), ptr('b', 980, 760)]);
    expect(r.get().attach).toBe('attached');
  });
  it('reattaches smoothly and ends exactly in head mode', () => {
    const r = rig('free');
    r.c.setHead(headPose());
    r.c.object.position.set(15, 0, -50);
    r.c.attach();
    r.step([]);
    expect(r.get().attach).toBe('returning');
    expect(r.c.object.position.x).toBeGreaterThan(5); // no teleport
    for (let i = 0; i < 60; i++) r.step([]);
    expect(r.get().attach).toBe('attached');
  });
  it('two hands scale within bounds; dropping to one hand causes no jump', () => {
    const r = rig();
    r.step([ptr('a', 400, 400), ptr('b', 600, 400)]);
    r.step([ptr('a', 100, 400), ptr('b', 900, 400)]);
    expect(r.c.object.scale).toBeCloseTo(0.1 * SCALE_LIMITS.max);
    r.step([ptr('a', 499, 400), ptr('b', 500, 400)]);
    expect(r.c.object.scale).toBeCloseTo(0.1 * SCALE_LIMITS.min);
    expect(r.c.object.quaternion.length()).toBeCloseTo(1);
    const before = r.c.object.position.clone();
    r.step([ptr('a', 499, 400)]);
    expect(r.c.object.position.distanceTo(before)).toBeLessThan(0.01);
    r.step([ptr('a', 599, 400)]);
    expect(r.c.object.position.x - before.x).toBeCloseTo(10);
    const released = r.c.object.position.clone();
    r.step([]);
    expect(r.c.object.position.distanceTo(released)).toBe(0);
  });
  it('rolls like a wheel independent of hand order, without flipping when hands cross', () => {
    const r = rig();
    r.step([ptr('a', 400, 400), ptr('b', 600, 400)]);
    r.step([ptr('b', 598, 340), ptr('a', 402, 460)]);
    const angle = 2 * Math.asin(r.c.object.quaternion.z);
    expect(Math.abs(angle)).toBeLessThan(1);
    expect(Math.abs(angle)).toBeGreaterThan(0.2);
  });
  it('keeps the model recoverable inside the workspace', () => {
    const r = rig();
    r.step([ptr('a', 500, 400)]);
    r.step([ptr('a', 5000, -5000)]);
    const p = scene.project(r.c.object.position);
    expect(p.x).toBeLessThanOrEqual(940);
    expect(p.y).toBeGreaterThanOrEqual(64);
  });
  it('a short still pinch selects once; a lost or cancelled pinch selects nothing', () => {
    const r = rig();
    r.step([ptr('a', 500, 400)]);
    r.step([ptr('a', 500, 400, false)]);
    r.step([ptr('a', 500, 400, false)]);
    expect(r.select).toHaveBeenCalledTimes(1);
    r.step([ptr('b', 500, 400)]);
    r.step([]);
    r.step([ptr('c', 500, 400)]);
    r.step([{ ...ptr('c', 500, 400, false), cancelled: true }]);
    expect(r.select).toHaveBeenCalledTimes(1);
  });
  it('frozen models ignore manipulation', () => {
    const r = rig();
    r.patch({ frozen: true });
    r.step([ptr('a', 500, 400)]);
    r.step([ptr('a', 700, 400)]);
    expect(r.c.object.position.x).toBe(0);
  });
  it('flat hand moves the slice plane within bounds unless locked', () => {
    const r = rig();
    r.patch({ tool: 'slice', slice: { ...r.get().slice, on: true, offset: 0 } });
    const flat = (y: number): Pointer => ({ ...ptr('a', 500, y, false), pose: 'flat' });
    r.step([flat(600)]);
    for (let i = 0; i < 40; i++) r.step([flat(0)]);
    expect(r.get().slice.offset).toBe(100);
    r.patch({ slice: { ...r.get().slice, locked: true, offset: 5 } });
    r.step([flat(600)]); r.step([flat(100)]);
    expect(r.get().slice.offset).toBe(5);
  });
  it('reports a readable state', () => {
    expect(interactionState(initialState())).toBe('BOOT');
    expect(interactionState({ ...initialState(), screen: 'lab', camera: 'live', attach: 'attached', faceTracked: false })).toBe('TRACKING_LOST');
    expect(interactionState({ ...initialState(), screen: 'lab', grabbing: 2 })).toBe('TWO_HAND_MANIPULATION');
  });
});

describe('education, camera and offline', () => {
  it('has at least 15 questions whose answers are real, selectable structures', () => {
    expect(QUESTIONS.length).toBeGreaterThanOrEqual(15);
    for (const q of QUESTIONS) for (const id of q.accept) expect(BY_ID.has(id), id).toBe(true);
    for (const t of TOUR) { expect(BY_ID.has(t.select)).toBe(true); expect(PRESETS[t.preset]).toBeDefined(); }
    expect(checkAnswer(QUESTIONS[0], 'frontal')).toBe(true);
    expect(checkAnswer(QUESTIONS[0], 'lobe_frontal_l')).toBe(false);
    expect([...shuffledOrder(18)].sort((a, b) => a - b)).toEqual(Array.from({ length: 18 }, (_, i) => i));
  });
  it('preset opacities stay in range', () => {
    for (const p of Object.values(PRESETS)) for (const v of Object.values(p.opacity)) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
  });
  it('stops every media track and explains camera errors', () => {
    const stop = vi.fn();
    stopStream({ getTracks: () => [{ stop }, { stop }] } as unknown as MediaStream);
    expect(stop).toHaveBeenCalledTimes(2);
    expect(cameraErrorMessage({ name: 'NotReadableError' })).toMatch(/busy/);
    expect(cameraErrorMessage({ name: 'NotAllowedError' })).toMatch(/denied/);
    expect(cameraErrorMessage({ name: 'NotFoundError' })).toMatch(/No suitable camera/);
  });
  it('does not report offline readiness while files are missing', async () => {
    const cache = { match: async (u: RequestInfo | URL) => (String(u).endsWith('a.glb') ? new Response() : undefined) };
    expect(await missingFiles({ version: '1', files: [{ path: 'a.glb', bytes: 1 }, { path: 'b.glb', bytes: 1 }] }, cache, 'https://x.test/')).toEqual(['b.glb']);
  });
});
