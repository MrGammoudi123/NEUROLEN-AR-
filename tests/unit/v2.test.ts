import { describe, expect, it, vi, afterEach } from 'vitest';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { Quaternion, Vector3 } from 'three';
import { cameraAllowedByPolicy, cameraErrorMessage, openCamera, startVideo } from '../../src/camera/camera';
import { loadTrackingFile, TRACKING_FILES, verify, type TrackingFile } from '../../src/tracking/assets';
import { VisionClient } from '../../src/tracking/visionClient';
import { CANONICAL_FACE_ASPECT, FaceShape, PoseSmoother } from '../../src/tracking/filters';
import { HandTracker, type HandDetection } from '../../src/tracking/handTracks';
import { HandGesture, thresholds, type HandFeatures } from '../../src/gestures/gestures';
import { estimateHandDepth, HandOccluder } from '../../src/rendering/handOccluder';
import { Controller, type Scene } from '../../src/interaction/controller';
import { initialState } from '../../src/app/store';
import { planeSpec } from '../../src/ui/Workstation';
import { modelToPixel, pixelToModel } from '../../src/slicing/slicer';
import { STRUCTURES as structures } from '../../src/anatomy';

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('tracking files', () => {
  it('ships every tracking binary with the pinned size and hash (V1 repository omitted them)', () => {
    for (const f of TRACKING_FILES) {
      expect(existsSync(`public/${f.path}`), f.path).toBe(true);
      expect(statSync(`public/${f.path}`).size).toBe(f.bytes);
      expect(createHash('sha256').update(readFileSync(`public/${f.path}`)).digest('hex')).toBe(f.sha256);
    }
  });
  const bytes = new TextEncoder().encode('model');
  const file: TrackingFile = { key: 'face', path: 'x.task', bytes: 5, sha256: createHash('sha256').update(bytes).digest('hex'), fallback: 'https://cdn.test/x' };
  it('rejects an HTML page served with HTTP 200 and uses the fallback', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', async (u: string) => { calls.push(u); return new Response(u.startsWith('https://cdn') ? 'model' : '<!doctype html>'); });
    const r = await loadTrackingFile(file, () => {}, ['https://app.test/x.task', file.fallback]);
    expect(calls).toHaveLength(2);
    expect(r.url).toBe(file.fallback);
    expect(await verify(new TextEncoder().encode('MODEL').buffer, file)).toBe(false);
  });
  it('names the missing file when no source works', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 404 }));
    await expect(loadTrackingFile(file, () => {}, ['a', 'b'])).rejects.toThrow('x.task');
  });
  it('never queues a frame before the model is ready (would block tracking forever)', async () => {
    const c = new VisionClient();
    const post = vi.fn();
    Object.assign(c, { worker: { postMessage: post, terminate: () => {} } });
    await c.submit({ videoWidth: 640, videoHeight: 360 } as HTMLVideoElement, 1, true);
    expect(post).not.toHaveBeenCalled();
    expect(c.dropped).toBe(0);
  });
});

describe('camera', () => {
  const secure = (getUserMedia: unknown) => { vi.stubGlobal('window', { isSecureContext: true }); vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } }); };
  it('relaxes constraints when a driver rejects them', async () => {
    const gum = vi.fn().mockRejectedValueOnce({ name: 'OverconstrainedError' }).mockResolvedValue('stream');
    secure(gum);
    expect(await openCamera(true)).toBe('stream');
    expect(gum.mock.calls[1][0].video).toBe(true);
  });
  it('does not re-prompt after a denial', async () => {
    const gum = vi.fn().mockRejectedValue({ name: 'NotAllowedError' });
    secure(gum);
    await expect(openCamera(true)).rejects.toMatchObject({ name: 'NotAllowedError' });
    expect(gum).toHaveBeenCalledTimes(1);
  });
  it('detects a frame policy that forbids the camera', () => {
    expect(cameraAllowedByPolicy({ permissionsPolicy: { allowsFeature: () => false } })).toBe(false);
    expect(cameraAllowedByPolicy({})).toBe(true);
  });
  it('reports a camera that never produces a picture instead of showing black', async () => {
    const video = { readyState: 0, videoWidth: 0, play: () => new Promise(() => {}) } as unknown as HTMLVideoElement;
    const e = await startVideo(video, {} as MediaStream, 120).catch((x) => x);
    expect(e.name).toBe('NoFrames');
    vi.stubGlobal('window', { self: 1, top: 1 });
    expect(cameraErrorMessage(e)).toMatch(/black or frozen/);
  });
});

describe('head tracking', () => {
  const pose = (x: number) => ({ position: new Vector3(x, 0, -50), quaternion: new Quaternion(), scale: 0.1 });
  it('extrapolates a moving head, with a cap, and not a stale one', () => {
    const s = new PoseSmoother();
    for (let i = 0; i < 12; i++) s.push(pose(i), i * 50);
    const x = s.pose!.position.x;
    expect(s.predict(550 + 40)!.position.x).toBeGreaterThan(x);
    expect(s.predict(550 + 200)!.position.x - x).toBeLessThanOrEqual(60 * 0.09 + 1e-6);
    expect(s.predict(2000)!.position.x).toBe(x);
  });
  it('does not drift when the head is still', () => {
    const s = new PoseSmoother();
    for (let i = 0; i < 20; i++) s.push(pose(0.005 * (i % 2)), i * 50);
    expect(Math.abs(s.predict(1000)!.position.x - s.pose!.position.x)).toBeLessThan(0.01);
  });
  it('adapts to face proportions within +-8 % and only from frontal frames', () => {
    const f = new FaceShape();
    const wide = [{ x: 0.3, y: 0.5, z: 0 }, { x: 0.7, y: 0.5, z: 0 }, { x: 0.5, y: 0.3, z: 0 }, { x: 0.5, y: 0.6, z: 0 }];
    for (let i = 0; i < 10; i++) f.push(wide, 1000, 1000, 0.6, 0);
    expect(f.scale()).toEqual([1, 1]);
    for (let i = 0; i < 10; i++) f.push(wide, 1000, 1000, 0, 0);
    expect(f.scale()[0]).toBeCloseTo(1.08);
    expect(CANONICAL_FACE_ASPECT).toBeGreaterThan(0.7);
  });
});

describe('gestures and hands', () => {
  const feat = (pinchRatio: number) => ({ pinchRatio, extended: [true, true, true, true, true], spread: 0.6 }) as HandFeatures;
  it('survives one marginal frame but releases a clearly opened hand at once', () => {
    const g = new HandGesture(), t = thresholds();
    g.update(feat(0.1), 0, t); g.update(feat(0.1), 100, t);
    expect(g.pinching).toBe(true);
    g.update(feat(0.55), 133, t); expect(g.pinching).toBe(true);
    g.update(feat(0.2), 166, t); g.update(feat(0.55), 200, t); expect(g.pinching).toBe(true);
    g.update(feat(1.2), 233, t); expect(g.pinching).toBe(false);
  });
  it('keeps identities when two hands cross quickly', () => {
    const tr = new HandTracker();
    const det = (x: number, y: number): HandDetection => ({ landmarks: Array.from({ length: 21 }, (_, i) => ({ x, y: y - (i === 9 ? 0.1 : 0), z: 0 })), handedness: 'Left', score: 1 });
    let ids: string[] = [];
    for (let i = 0; i <= 8; i++) {
      const out = tr.update([det(0.2 + i * 0.08, 0.5), det(0.84 - i * 0.08, 0.53)], i * 40);
      const now = [...out].sort((a, b) => a.landmarks[0].y - b.landmarks[0].y).map((h) => h.id);
      if (i === 0) ids = now; else expect(now).toEqual(ids);
    }
  });
});

describe('hand occlusion', () => {
  const world = Array.from({ length: 21 }, (_, i) => ({ x: (i % 5) * 0.02, y: Math.floor(i / 4) * -0.03, z: 0 }));
  const focal = 600, depth = 40;
  const pts = world.map((w) => ({ x: 300 + (focal * w.x * 100) / depth, y: 300 + (focal * w.y * 100) / depth }));
  it('recovers distance from apparent palm size (pinhole model)', () => {
    expect(estimateHandDepth({ pts, world }, focal)).toBeCloseTo(depth, 3);
  });
  it('builds depth-only geometry and removes it when hands leave', () => {
    const o = new HandOccluder();
    o.update([{ pts, world }], focal, (x, y, d) => new Vector3(x, y, -d));
    expect(o.active).toBe(true);
    for (const c of o.group.children) expect(((c as unknown as { material: { colorWrite: boolean } }).material).colorWrite).toBe(false);
    o.update([], focal, () => new Vector3());
    expect(o.active).toBe(false);
  });
});

describe('interaction', () => {
  const scene: Scene = { size: () => ({ width: 1000, height: 600 }), unproject: (x, y, d) => new Vector3(x, y, -d), project: (p) => ({ x: 500 + p.x * 10, y: 300 }), pick: () => null, group: () => null, movePart: () => {} };
  const make = () => {
    const state = { ...initialState(), attach: 'attached' as const };
    const feedback: string[] = [];
    const c = new Controller(scene, { get: () => state, set: (p) => Object.assign(state, p), select: () => {}, sound: () => {}, feedback: (k) => feedback.push(k) });
    return { c, state, feedback };
  };
  const hand = (id: string, x: number, y = 300) => ({ id, x, y, pinch: true, source: 'hand' as const, size: 100, pose: 'pinch' as const, roll: 0, tilt: 0 });
  it('says why a grab was rejected', () => {
    const { c, feedback } = make();
    c.update([hand('a', 10, 20), hand('b', 990, 20)], 0.03, 0);
    expect(feedback).toContain('rejected');
  });
  it('reinserts the brain only when it is dropped back over the skull', () => {
    for (const near of [false, true]) {
      const state = { ...initialState(), attach: 'free' as const, brainOut: true };
      const s2: Scene = { ...scene, pick: () => 'pons', group: () => 'brainstem', brainNearHome: () => near };
      const c = new Controller(s2, { get: () => state, set: (p) => Object.assign(state, p), select: () => {}, sound: () => {} });
      c.update([hand('a', 200)], 0.03, 0);
      c.update([hand('a', 400)], 0.03, 100);
      c.update([{ ...hand('a', 400), pinch: false }], 0.03, 1000);
      expect(state.brainOut).toBe(!near);
    }
  });
  it('tips the held model when both hands tip, and ignores small finger-depth noise', () => {
    const { c, state } = make();
    Object.assign(state, { attach: 'free' });
    const both = (tilt: number) => [{ ...hand('a', 300), tilt }, { ...hand('b', 700), tilt }];
    c.update(both(0), 0.03, 0);
    c.update(both(0.1), 0.03, 30);
    expect(c.object.quaternion.angleTo(new Quaternion())).toBeLessThan(1e-6);
    c.update(both(-0.5), 0.03, 60);
    expect(new Vector3(0, 1, 0).applyQuaternion(c.object.quaternion).z).toBeGreaterThan(0.3); // top comes toward the viewer
  });
  it('keeps the user turn and zoom when the view is resized', () => {
    const { c, state } = make();
    Object.assign(state, { attach: 'free' });
    c.rotate(0.7, 0); c.zoom(1.3);
    const q = c.object.quaternion.clone(), s = c.object.scale;
    c.setHome(70);
    expect(c.object.quaternion.angleTo(q)).toBeLessThan(1e-9);
    expect(c.object.scale).toBe(s);
    expect(c.object.position.z).toBe(-70);
  });
});

describe('anatomy and MRI', () => {
  it('contains the previously missing inferior frontal cortex on the correct sides', () => {
    const nii = gunzipSync(readFileSync('public/volumes/anatomy_labels.nii.bin'));
    for (const [id, sign] of [['orbital_l', 1], ['orbital_r', -1]] as const) {
      const s = structures.find((x) => x.id === id)!;
      expect(s.voxels).toBeGreaterThan(5000);
      expect(Math.sign(s.centroid[0])).toBe(sign);
      expect(nii.subarray(352).includes(s.label)).toBe(true);
    }
    expect(new Set(structures.map((s) => s.label).filter(Boolean)).size).toBe(structures.filter((s) => s.label).length);
  });
  it('workstation planes all pass through the crosshair point', () => {
    const p: [number, number, number] = [12, -7, 20];
    for (const k of ['axial', 'coronal', 'sagittal'] as const) {
      const spec = planeSpec(k, p);
      const [x, y] = modelToPixel(spec, p);
      pixelToModel(spec, x, y).forEach((v, i) => expect(v).toBeCloseTo(p[i], 6));
    }
  });
});
