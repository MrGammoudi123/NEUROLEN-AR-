/** Frame loop and input adapters. All inputs (hands, mouse, touch, keyboard) drive the same Controller. */
import * as THREE from 'three';
import { BY_ID, FACE_FIT, layerOf } from '../anatomy';
import { play, unlockAudio } from '../audio/sfx';
import { cameraErrorMessage, openCamera, startVideo, stopStream } from '../camera/camera';
import { checkAnswer, PRESETS, QUESTIONS, shuffledOrder, TOUR } from '../education/content';
import { Dwell, features, HandGesture, thresholds, type HandFeatures } from '../gestures/gestures';
import { Controller, type Pointer } from '../interaction/controller';
import { mirrorX } from '../registration/transforms';
import { Engine, loadMriVolumes, mri } from '../rendering/engine';
import { FaceShape, PoseSmoother, type Pose } from '../tracking/filters';
import { HandTracker, type HandTrack } from '../tracking/handTracks';
import type { VisionResult } from '../tracking/visionCore';
import { VisionClient } from '../tracking/visionClient';
import { defaultSlice, FULL_OPACITY, getState, setState, type AppState, type Mode, type Tool } from './store';

const CONNECTIONS = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [0, 17], [17, 18], [18, 19], [19, 20]];

export const CALIBRATION = [
  'Center your face in the view', 'Move until your face fills about a quarter of the width', 'Look straight ahead and hold',
  'Turn your head slightly left', 'Now turn slightly right', 'Raise one hand', 'Raise your second hand', 'Pinch thumb and index finger once',
];

interface HandState { gesture: HandGesture; dwell: Dwell; owner: 'ui' | 'scene' | null; slider: HTMLInputElement | null; feat: HandFeatures; pts: { x: number; y: number }[]; cursor: { x: number; y: number }; score: number; hovered: Element | null; world?: { x: number; y: number; z: number }[] }
interface DomPointer { p: Pointer; release: boolean; seen: boolean }

export class Runtime {
  engine: Engine;
  controller: Controller;
  private vision: VisionClient | null = null;
  private stream: MediaStream | null = null;
  private tracker = new HandTracker();
  private hands = new Map<string, HandState>();
  private smoother = new PoseSmoother();
  private dom = new Map<string, DomPointer>();
  private raf = 0;
  private last = 0;
  private lastVideoTime = -1;
  private lastSubmit = 0;
  private lastResultAt = 0;
  private face: VisionResult['face'] = null;
  private palmDwell = new Dwell(900, 1500);
  private fistDwell = new Dwell(700, 1200);
  private resetDwell = new Dwell(1500, 2000);
  private calibSince = 0;
  private pixelRatio = 1;
  private frames = 0;
  private fpsAt = 0;
  private sizeKey = '';
  private results = 0;
  private session = 0;
  private deviceId: string | undefined;
  private restarts = 0;
  private frameAt = 0;
  private shape = new FaceShape();
  private feedbackTimer = 0;
  private dirtyUntil = 0;
  private renderedAt = 0;
  private drawn: unknown[] = [];
  private lod: 'high' | 'lite' | null = null;
  private quizReveal = '';
  private dead = false;
  private tick = 0;
  private interval = 40;
  private wasStart = true;
  private wasWork = false;
  private listeners = new AbortController();
  diag = { renders: 0, startMs: 0, fps: 0, faceMs: 0, handMs: 0, rate: 0, age: 0, res: '', calls: 0, triangles: 0, volume: '—', dropped: 0, heap: '', path: '' };

  constructor(private canvas: HTMLCanvasElement, private overlay: HTMLCanvasElement, private video: HTMLVideoElement, private stage: HTMLElement) {
    this.engine = new Engine(canvas);
    this.engine.state = getState();
    this.controller = new Controller(this.engine, {
      get: getState,
      set: (p) => setState(p),
      select: (id) => this.select(id),
      sound: (n) => this.sound(n),
      feedback: (kind, text) => this.feedback(kind, text),
    });
    this.pixelRatio = this.engine.lowPower ? 0.5 : Math.min(window.devicePixelRatio || 1, 1.5);
    this.bindDom();
    this.resize();
    this.fpsAt = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  sound(name: Parameters<typeof play>[0]) {
    const s = getState().settings;
    if (!s.muted) play(name, s.volume);
  }

  // ------------------------------------------------------------ assets
  async loadAnatomy() {
    const q = getState().settings.quality;
    const small = Math.min(window.innerWidth, window.innerHeight) < 700;
    const lod = q === 'performance' || (q === 'auto' && (small || this.engine.lowPower)) ? 'lite' : 'high';
    if (lod === this.lod) return;
    this.lod = lod;
    setState({ loadError: '' });
    try {
      await this.engine.load(lod, (label, done, total) => setState({ loading: done < total ? { label, done, total } : null }));
      this.diag.volume = `${this.engine.labelVolume!.dims.join('×')} @ 1 mm`;
      setState({ loading: null });
    } catch (e) {
      console.error(e);
      this.lod = null;
      setState({ loading: null, loadError: `Anatomy could not be loaded: ${(e as Error).message}` });
    }
  }

  // ------------------------------------------------------------ camera
  async startCamera() {
    unlockAudio();
    const session = ++this.session;
    const t0 = performance.now();
    this.releaseCamera();
    setState({ screen: 'lab', camera: 'requesting', cameraError: '', cameraNote: 'Waiting for camera permission' });
    void this.loadAnatomy();
    try {
      // tracking files start downloading while the permission prompt is open
      const vision = (this.vision = new VisionClient());
      let note = '';
      vision.onResult = (r) => { if (session === this.session && getState().camera === 'live') this.onVision(r); };
      vision.onFailure = (m) => { if (session === this.session) this.recover(`Tracking stopped: ${m}`); };
      vision.onProgress = (l) => { note = l; if (session === this.session && getState().camera === 'loading') setState({ cameraNote: l }); };
      const ready = vision.init();
      ready.catch(() => {});
      await this.openStream(session);
      if (session !== this.session) return;
      setState({ camera: 'loading', cameraNote: note || 'Preparing tracking' });
      await ready;
      if (session !== this.session) return;
      this.diag.path = vision.path;
      this.diag.startMs = performance.now() - t0;
      this.smoother.reset();
      this.shape.reset();
      this.lastResultAt = 0;
      setState({ camera: 'live', cameraNote: '', calibrating: true, calibStep: 0, attach: 'attached', brainRef: false, workstation: false, mode: getState().mode === 'mri' ? 'realistic' : getState().mode, opacity: { ...FULL_OPACITY, ...PRESETS['Complete skull'].opacity, cortex: 1, cerebellum: 1, brainstem: 1 } });
      this.sizeKey = '';
    } catch (e) {
      if (session === this.session) this.cameraFailed(e);
    }
  }

  private async openStream(session: number) {
    const stream = await openCamera(getState().settings.frontCamera, this.deviceId);
    if (this.dead || session !== this.session) return stopStream(stream);
    this.stream = stream;
    stream.getVideoTracks()[0].addEventListener('ended', () => { if (this.stream === stream) this.recover('The camera was disconnected.'); });
    await startVideo(this.video, stream);
    this.frameAt = performance.now();
    this.lastVideoTime = -1;
    this.sizeKey = '';
  }

  /** One automatic restart after a disconnect, frozen picture or tracker crash; then report it. */
  private recover(reason: string) {
    if (getState().camera !== 'live' || this.restarts >= 1) return this.cameraFailed(new Error(reason));
    this.restarts++;
    setState({ message: `${reason} Restarting the camera…` });
    this.releaseCamera();
    void this.startCamera().then(() => { if (getState().camera === 'live') setState({ calibrating: false, message: 'Camera restored.' }); });
  }

  async switchCamera() {
    const devices = (await navigator.mediaDevices?.enumerateDevices?.() ?? []).filter((d) => d.kind === 'videoinput');
    const current = this.stream?.getVideoTracks()[0]?.getSettings().deviceId;
    const s = getState().settings;
    if (devices.length > 1) {
      this.deviceId = devices[(devices.findIndex((d) => d.deviceId === current) + 1) % devices.length].deviceId;
    } else {
      this.deviceId = undefined;
      setState({ settings: { ...s, frontCamera: !s.frontCamera } });
    }
    const session = this.session;
    stopStream(this.stream); this.stream = null;
    try {
      await this.openStream(session);
      const track = (this.stream as MediaStream | null)?.getVideoTracks()[0];
      const facing = track?.getSettings().facingMode;
      // a rear camera must not be mirrored
      if (facing) setState({ settings: { ...getState().settings, frontCamera: facing !== 'environment', mirror: facing !== 'environment' } });
      this.smoother.reset();
    } catch (e) { this.deviceId = undefined; this.cameraFailed(e); }
  }

  private feedback(kind: 'armed' | 'accepted' | 'rejected', text: string) {
    clearTimeout(this.feedbackTimer);
    setState({ feedback: { kind, text } });
    this.feedbackTimer = window.setTimeout(() => setState({ feedback: null }), 1800);
  }

  private cameraFailed(e: unknown) {
    console.warn('camera', e);
    this.stopCamera();
    setState({ screen: 'lab', camera: 'error', cameraError: cameraErrorMessage(e) });
  }

  private releaseCamera() {
    this.vision?.close();
    this.vision = null;
    stopStream(this.stream);
    this.stream = null;
    this.video.srcObject = null;
    this.hands.forEach((h) => h.hovered?.classList.remove('gesture-hover'));
    this.hands.clear();
    this.tracker.reset();
  }

  stopCamera() {
    this.session++;
    this.releaseCamera();
    this.controller.setHead(null);
    this.hands.clear();
    this.tracker.reset();
    this.engine.setHands([]);
    this.engine.shape = [1, 1];
    this.sizeKey = '';
    this.face = null;
    setState({ camera: 'off', cameraNote: '', feedback: null, faceTracked: false, handCount: 0, calibrating: false, attach: 'free', grabbing: 0 });
    this.controller.recenter();
  }

  explore() {
    unlockAudio();
    setState({ screen: 'lab', camera: 'off', attach: 'free' });
    this.sizeKey = '';
    void this.loadAnatomy();
  }

  // ------------------------------------------------------------ vision results
  /** MediaPipe normalised image coordinates -> render-canvas pixels (object-fit: cover). */
  private toCanvas(x: number, y: number) {
    const { width, height } = this.engine.size();
    const vw = this.video.videoWidth || width, vh = this.video.videoHeight || height;
    const k = Math.max(width / vw, height / vh);
    return { x: x * vw * k - (vw * k - width) / 2, y: y * vh * k - (vh * k - height) / 2, k: vw * k };
  }

  private headPose(matrix: number[]): Pose {
    const s = getState().settings;
    const calib = new THREE.Matrix4().makeTranslation(0, s.fitHeight, s.fitDepth).multiply(new THREE.Matrix4().makeScale(s.fitScale, s.fitScale, s.fitScale));
    const m = new THREE.Matrix4().fromArray(matrix).multiply(calib).multiply(new THREE.Matrix4().fromArray(FACE_FIT.matrix));
    const position = new THREE.Vector3(), quaternion = new THREE.Quaternion(), scale = new THREE.Vector3();
    m.decompose(position, quaternion, scale);
    return { position, quaternion, scale: scale.x };
  }

  private onVision(r: VisionResult) {
    const now = performance.now();
    this.results++;
    if (this.lastResultAt) this.interval += (Math.min(4000, now - this.lastResultAt) - this.interval) * 0.3;
    this.lastResultAt = now;
    if (r.faceMs >= 0) this.diag.faceMs = r.faceMs;
    this.diag.handMs = r.handMs;
    this.diag.age = now - r.ts;
    this.restarts = 0;
    if (r.face) {
      this.face = r.face;
      const pose = this.smoother.push(this.headPose(r.face.matrix), now);
      this.controller.setHead(pose);
      if (r.face.shape) {
        const e = new THREE.Euler().setFromQuaternion(pose.quaternion, 'YXZ');
        this.shape.push(r.face.shape, this.video.videoWidth, this.video.videoHeight, e.y, e.x);
      }
    }
    const t = thresholds(getState().settings.sensitivity);
    const tracks: HandTrack[] = this.tracker.update(r.hands, now);
    for (const tr of tracks) {
      if (tr.lost) continue;
      const pts = tr.landmarks.map((l) => this.toCanvas(l.x, l.y));
      const f = features(pts.map((p, i) => ({ x: p.x, y: p.y, z: tr.landmarks[i].z * p.k })));
      let h = this.hands.get(tr.id);
      if (!h) {
        h = { gesture: new HandGesture(), dwell: new Dwell(getState().settings.dwellMs), owner: null, slider: null, feat: f, pts, cursor: f.indexTip, score: tr.score, hovered: null };
        this.hands.set(tr.id, h);
      }
      h.feat = f; h.pts = pts; h.score = tr.score; h.world = tr.world;
      // an uncertain detection may continue a grab but not start one
      if (tr.score >= 0.6 || h.gesture.pinching) h.gesture.update(f, now, t);
      const target = h.gesture.pinching || f.pinchRatio < 0.7 ? f.pinchPoint : f.indexTip;
      // adaptive cursor smoothing: heavy when still, light when moving
      const a = Math.min(1, 0.25 + Math.hypot(target.x - h.cursor.x, target.y - h.cursor.y) / 60);
      h.cursor = { x: h.cursor.x + (target.x - h.cursor.x) * a, y: h.cursor.y + (target.y - h.cursor.y) * a };
    }
    const alive = new Set(tracks.map((x) => x.id));
    for (const [id, h] of this.hands) if (!alive.has(id)) { h.gesture.cancel(); h.hovered?.classList.remove('gesture-hover'); this.hands.delete(id); }
    if (getState().handCount !== tracks.filter((x) => !x.lost).length) setState({ handCount: tracks.filter((x) => !x.lost).length });
  }

  /** UI ownership: a pinch that starts on a control stays with that control. */
  private routeHands(now: number): Pointer[] {
    const out: Pointer[] = [];
    const s = getState();
    const rect = this.stage.getBoundingClientRect();
    const width = this.engine.size().width;
    let palm: string | null = null, fists = 0, fistScene = false;
    for (const [id, h] of this.hands) {
      const dx = mirrorX(h.cursor.x, width, s.settings.mirror), dy = h.cursor.y;
      const el = document.elementFromPoint(rect.left + dx, rect.top + dy);
      const ui = el?.closest('[data-ui]') ? el : null;
      const control = ui?.closest('button, input[type=range], a, [role=button]') ?? null;
      const pinching = h.gesture.pinching;
      if (!pinching) { h.owner = null; h.slider = null; }
      if (pinching && !h.owner) {
        h.owner = ui ? 'ui' : 'scene';
        if (ui) {
          if (control instanceof HTMLInputElement) h.slider = control;
          else if (control) { (control as HTMLElement).click(); this.sound('select'); }
        }
      }
      if (h.slider) setRange(h.slider, rect.left + dx);
      const hover = !pinching && control && !(control instanceof HTMLInputElement) ? control : null;
      if (h.hovered !== hover) { h.hovered?.classList.remove('gesture-hover'); hover?.classList.add('gesture-hover'); h.hovered = hover; }
      h.dwell.ms = s.settings.dwellMs;
      if (h.dwell.update(hover ? elementKey(hover) : null, now)) { (hover as HTMLElement).click(); this.sound('select'); }
      if (h.gesture.pose === 'fist') { fists++; if (!ui) fistScene = true; }
      if (h.owner === 'ui' || (ui && !pinching)) continue;
      const still = Math.hypot(h.cursor.x - h.feat.indexTip.x, h.cursor.y - h.feat.indexTip.y) < h.feat.palm * 0.3;
      if (h.gesture.pose === 'open' && !pinching && still) palm = id;
      out.push({ id, x: h.cursor.x, y: h.cursor.y, pinch: pinching, source: 'hand', size: h.feat.palm, pose: h.gesture.pose, roll: h.feat.roll, tilt: h.feat.tilt });
    }
    // open palm (hold) -> radial menu
    const palmBlocked = s.radial || s.calibrating || s.grabbing > 0 || s.attach === 'armed' || (s.slice.on && s.tool === 'slice');
    if (this.palmDwell.update(palm && !palmBlocked ? 'palm' : null, now)) { setState({ radial: true }); this.sound('select'); }
    if (this.fistDwell.update(fists === 1 && fistScene && (s.tool === 'rotate' || s.tool === 'slice') ? 'fist' : null, now)) {
      const cur = getState();
      if (cur.tool === 'slice') setState({ slice: { ...cur.slice, locked: !cur.slice.locked } });
      else setState({ frozen: !cur.frozen });
      this.sound('lock');
    }
    if (this.resetDwell.update(fists === 2 ? 'reset' : null, now)) this.restore();
    return out;
  }

  private calibrate(now: number) {
    const s = getState();
    if (!s.calibrating) return;
    const f = this.face, pose = this.smoother.pose;
    const fresh = f && this.smoother.age(now) < Math.max(300, this.interval * 1.8);
    const e = pose ? new THREE.Euler().setFromQuaternion(pose.quaternion, 'YXZ') : null;
    const ok = [
      fresh && Math.abs(f.cx - 0.5) < 0.16 && Math.abs(f.cy - 0.5) < 0.22,
      fresh && f.w > 0.14 && f.w < 0.5,
      fresh && e && Math.abs(e.y) < 0.18 && Math.abs(e.x) < 0.35,
      // yaw is in camera space: the user's own left is positive Y rotation
      fresh && e && e.y > 0.22,
      fresh && e && e.y < -0.22,
      s.handCount >= 1, s.handCount >= 2, [...this.hands.values()].some((h) => h.gesture.pinching),
    ][s.calibStep];
    if (!ok) { this.calibSince = now; return; }
    if (now - this.calibSince > (s.calibStep === 2 ? 700 : 250)) {
      this.calibSince = now;
      this.sound('ready');
      if (s.calibStep + 1 >= CALIBRATION.length) setState({ calibrating: false, message: 'Calibration complete. Pinch both sides of the skull and pull to detach it.' });
      else setState({ calibStep: s.calibStep + 1 });
    }
  }

  // ------------------------------------------------------------ DOM adapters
  private local(e: { clientX: number; clientY: number }) {
    const r = this.stage.getBoundingClientRect();
    const s = getState();
    return { x: mirrorX(e.clientX - r.left, r.width, s.settings.mirror && s.camera === 'live'), y: e.clientY - r.top };
  }

  private bindDom() {
    const c = this.canvas;
    // removed together on dispose (React mounts twice in development)
    const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void, options: AddEventListenerOptions = {}) =>
      c.addEventListener(type, fn, { ...options, signal: this.listeners.signal });
    on('pointerdown', (e) => {
      unlockAudio();
      c.setPointerCapture(e.pointerId);
      const translate = e.button === 2 || e.shiftKey;
      this.dom.set(`dom${e.pointerId}`, {
        p: { id: `dom${e.pointerId}`, ...this.local(e), pinch: true, size: 100, pose: 'pinch', roll: 0, tilt: 0, source: translate ? 'hand' : e.pointerType === 'touch' ? 'touch' : 'mouse' },
        release: false, seen: false,
      });
    });
    on('pointermove', (e) => {
      const d = this.dom.get(`dom${e.pointerId}`);
      const at = this.local(e);
      this.engine.lensAt = at;
      if (d) Object.assign(d.p, at);
      else if (e.pointerType === 'mouse') this.mouse = at;
    });
    const up = (cancelled: boolean) => (e: PointerEvent) => {
      const d = this.dom.get(`dom${e.pointerId}`);
      if (d) { d.release = true; d.p.cancelled = cancelled; Object.assign(d.p, this.local(e)); }
    };
    on('pointerup', up(false));
    on('pointercancel', up(true));
    on('pointerleave', () => { this.mouse = null; });
    on('contextmenu', (e) => e.preventDefault());
    on('wheel', (e) => {
      e.preventDefault();
      const s = getState();
      if (s.tool === 'slice' && s.slice.on) this.nudgeSlice(-Math.sign(e.deltaY) * 2);
      else this.controller.zoom(Math.exp(-e.deltaY * 0.001));
    }, { passive: false });
    on('webglcontextlost' as keyof HTMLElementEventMap, (e) => { e.preventDefault(); setState({ message: 'Graphics context lost. Restoring…' }); });
    on('webglcontextrestored' as keyof HTMLElementEventMap, () => { this.engine.restore(); this.sizeKey = ''; setState({ message: '3D view restored.' }); });
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('resize', this.onResize);
    document.addEventListener('visibilitychange', this.onVisibility);
  }
  private mouse: { x: number; y: number } | null = null;
  private onResize = () => { this.sizeKey = ''; };
  private onVisibility = () => {
    this.stream?.getVideoTracks().forEach((t) => (t.enabled = !document.hidden));
    if (!document.hidden && this.stream) { this.frameAt = performance.now(); this.lastResultAt = performance.now(); this.vision?.resume(); void this.video.play().catch(() => {}); }
    if (document.hidden) { this.hands.forEach((h) => h.gesture.cancel()); this.hands.clear(); this.tracker.reset(); }
  };

  private onKey = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (t.tagName === 'INPUT' || t.tagName === 'SELECT' || e.metaKey || e.ctrlKey) return;
    const s = getState();
    if (s.screen !== 'lab') return;
    const move: Record<string, () => void> = {
      ArrowLeft: () => this.controller.rotate(-0.15, 0), ArrowRight: () => this.controller.rotate(0.15, 0),
      ArrowUp: () => this.controller.rotate(0, -0.15), ArrowDown: () => this.controller.rotate(0, 0.15),
      '+': () => this.controller.zoom(1.1), '=': () => this.controller.zoom(1.1), '-': () => this.controller.zoom(1 / 1.1),
      '[': () => this.nudgeSlice(-2), ']': () => this.nudgeSlice(2),
      r: () => this.restore(), c: () => this.controller.recenter(), f: () => setState({ frozen: !s.frozen }),
      p: () => setState({ presentation: !s.presentation }), l: () => setState({ labels: !s.labels }),
      Escape: () => setState({ radial: false, modal: null, selected: null, presentation: false }),
    };
    if (move[e.key]) { e.preventDefault(); move[e.key](); }
  };

  private resize() {
    const r = this.stage.getBoundingClientRect();
    const s = getState();
    const live = s.camera === 'live' && this.video.videoWidth > 0;
    // On narrow screens the bottom sheet covers the workspace: centre the model in what remains visible.
    const sheet = !live && r.width <= 760 ? this.stage.querySelector<HTMLElement>('.nl-right') : null;
    const shift = sheet ? Math.round(sheet.offsetHeight / 2) : 0;
    const key = `${r.width}x${r.height}x${this.pixelRatio}x${live ? `${this.video.videoWidth}x${this.video.videoHeight}` : 0}x${shift}x${s.workstation && s.mode === 'mri' && !live}`;
    if (key === this.sizeKey || !r.width) return;
    this.sizeKey = key;
    this.engine.setView(r.width, r.height, this.pixelRatio, live ? { w: this.video.videoWidth, h: this.video.videoHeight } : null, shift, s.workstation && s.mode === 'mri' && !live);
    this.overlay.width = r.width; this.overlay.height = r.height;
    this.diag.res = `${Math.round(r.width * this.pixelRatio)}×${Math.round(r.height * this.pixelRatio)}`;
    // Studio framing: keep the whole skull visible in portrait and landscape.
    const fit = Math.max(1, 0.66 / (r.width / r.height));
    this.controller.setHome(live ? 55 : 53 * fit);
    // workstation quadrant: three-quarter view from above so the cut face is visible
    const work = s.workstation && s.mode === 'mri' && !live;
    if (work && !this.wasWork) { this.controller.recenter(); this.controller.rotate(-0.5, 0); this.controller.rotate(0, 0.55); }
    this.wasWork = work;
  }

  private loop = (now: number) => {
    if (this.dead) return;
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.1, (now - this.last) / 1000 || 0.016);
    this.last = now;
    if (document.hidden) return;
    this.resize();
    let s = getState();
    if (s.screen !== 'lab') { if (this.engine.labelVolume) this.studioIdle(dt); }
    // frozen-picture watchdog
    if (s.camera === 'live' && this.stream) {
      if (this.video.currentTime !== this.lastVideoTime) this.frameAt = now;
      else if (now - this.frameAt > 5000) { this.frameAt = now; if (this.video.paused) void this.video.play().catch(() => {}); else this.recover('The camera picture froze.'); }
    }

    if (this.vision && this.video.readyState >= 2 && this.video.currentTime !== this.lastVideoTime) {
      const interval = s.settings.quality === 'performance' ? 66 : 33;
      if (now - this.lastSubmit >= interval) {
        this.lastVideoTime = this.video.currentTime;
        this.lastSubmit = now;
        // On slow machines run the face model every other frame to keep hands responsive.
        const slow = this.diag.faceMs + this.diag.handMs > 55;
        void this.vision.submit(this.video, now, !slow || (this.tick ^= 1) === 1);
      }
    }

    let pointers: Pointer[] = [];
    if (s.camera === 'live') {
      const head = this.smoother.predict(now);
      if (head) this.controller.setHead(head);
      // eased, so detaching or re-attaching never makes the model jump in proportion
      const goal = s.settings.faceFit && s.attach !== 'free' ? this.shape.scale() : [1, 1];
      const ease = 1 - Math.exp(-dt * 6);
      this.engine.shape = [this.engine.shape[0] + (goal[0] - this.engine.shape[0]) * ease, this.engine.shape[1] + (goal[1] - this.engine.shape[1]) * ease];
      this.engine.setHands(s.settings.occlusion ? [...this.hands].filter(([, h]) => h.world).map(([id, h]) => ({ id, pts: h.pts, world: h.world! })) : [], s.settings.occlusionOffset);
      const tracked = this.smoother.pose !== null && this.smoother.age(now) < Math.max(600, this.interval * 4.5);
      if (tracked !== s.faceTracked) { setState({ faceTracked: tracked }); if (tracked) this.sound('ready'); }
      // a stalled tracker must not leave a grab latched
      if (now - this.lastResultAt > Math.max(700, this.interval * 3)) this.hands.forEach((h) => h.gesture.cancel());
      pointers = this.routeHands(now);
      this.calibrate(now);
    }
    for (const d of this.dom.values()) {
      if (d.release && d.seen) d.p.pinch = false;
      pointers.push(d.p);
    }
    s = getState();
    this.controller.update(s.radial || s.modal || s.screen !== 'lab' ? [] : pointers, dt, now);
    for (const [id, d] of this.dom) { if (!d.p.pinch) this.dom.delete(id); d.seen = true; }

    s = getState();
    this.syncQuizReveal(s);
    // on the landing page the model sits beside the title
    const o = this.controller.object;
    if (s.screen === 'start' && this.engine.size().width > 900) o.position.x = 9;
    else if (this.wasStart && s.screen === 'lab') this.controller.recenter();
    this.wasStart = s.screen === 'start';
    this.engine.sync(s, this.controller.object, dt);
    this.hoverPass(now, pointers, s);
    // Tracking loss: keep the last pose and fade rather than teleport.
    const lost = s.camera === 'live' && s.attach === 'attached' && !s.faceTracked;
    this.canvas.style.opacity = lost ? (this.smoother.pose ? '0.3' : '0') : '1';
    if (this.needsRender(now, s, pointers)) {
      this.engine.render();
      this.drawOverlay(s, pointers);
      this.diag.renders++;
    }
    this.measure(now);
  };

  /** Render on demand when the view is static (saves battery); always render with a live camera. */
  private needsRender(now: number, s: AppState, pointers: Pointer[]) {
    const o = this.controller.object, l = this.engine.lensAt;
    const next: unknown[] = [s, this.sizeKey, this.engine.hover, o.position.x, o.position.y, o.position.z, o.quaternion.x, o.quaternion.y, o.quaternion.z, o.quaternion.w, o.scale,
      s.tool === 'magnifier' ? l?.x : 0, s.tool === 'magnifier' ? l?.y : 0, mri.modality, mri.window, mri.level, mri.overlay, this.engine.version];
    const changed = next.some((v, i) => v !== this.drawn[i]);
    this.drawn = next;
    if (changed || pointers.length || s.camera === 'live') this.dirtyUntil = now + 2500;
    // weak devices: leave the processor to tracking by drawing less often
    const slow = this.diag.faceMs + this.diag.handMs > 250;
    if (s.camera === 'live' && s.settings.quality !== 'high' && (slow || this.engine.lowPower) && now - this.renderedAt < (this.engine.lowPower ? 300 : 110)) return false;
    if (now >= this.dirtyUntil) return false;
    this.renderedAt = now;
    return true;
  }

  private studioIdle(dt: number) {
    if (!getState().settings.reducedMotion) this.controller.rotate(dt * 0.12, 0);
  }

  private hoverAt = 0;
  private hoverPass(now: number, pointers: Pointer[], s: AppState) {
    if (now - this.hoverAt < 70) return;
    this.hoverAt = now;
    const p = pointers.find((q) => q.source === 'hand' && (q.pose === 'point' || q.pose === 'pinch')) ?? null;
    const at = p ?? this.mouse;
    if (p) this.engine.lensAt = { x: p.x, y: p.y };
    else if (s.tool === 'magnifier' && !this.engine.lensAt) this.engine.lensAt = { x: this.engine.size().width / 2, y: this.engine.size().height / 2 };
    const hit = at && s.screen === 'lab' && !s.grabbing && !s.radial ? this.engine.hit(at.x, at.y) : null;
    this.engine.hover = hit?.id ?? null;
    this.engine.setSpot(hit?.point ?? null);
  }

  private syncQuizReveal(s: AppState) {
    if (!s.quiz.active) { this.quizReveal = ''; return; }
    const q = QUESTIONS[s.quiz.order[s.quiz.index]];
    const key = `${s.quiz.index}:${q?.reveal}`;
    if (!q || key === this.quizReveal) return;
    this.quizReveal = key;
    this.preset(q.reveal === 'skull' ? 'Complete skull' : q.reveal === 'brain' ? 'Brain only' : 'Internal anatomy');
  }

  private drawOverlay(s: AppState, pointers: Pointer[]) {
    const g = this.overlay.getContext('2d')!;
    const { width, height } = this.engine.size();
    g.clearRect(0, 0, width, height);
    const X = (x: number) => mirrorX(x, width, s.settings.mirror && s.camera === 'live');
    g.font = `${12 * s.settings.textScale}px ui-sans-serif, system-ui`;
    g.lineWidth = 1;

    if (s.settings.skeleton && s.camera === 'live') {
      for (const h of this.hands.values()) {
        g.strokeStyle = 'rgba(0,229,255,.6)'; g.lineWidth = 1.5; g.shadowColor = '#00e5ff'; g.shadowBlur = 8;
        g.beginPath();
        CONNECTIONS.forEach(([a, b]) => { g.moveTo(X(h.pts[a].x), h.pts[a].y); g.lineTo(X(h.pts[b].x), h.pts[b].y); });
        g.stroke();
        g.shadowBlur = 0; g.lineWidth = 1;
        h.pts.forEach((p, i) => {
          const tip = i === 4 || i === 8;
          g.fillStyle = tip ? (h.gesture.pinching ? '#64ffda' : '#e6f4ff') : '#00e5ff';
          g.beginPath(); g.arc(X(p.x), p.y, tip ? 4 : 2, 0, 7); g.fill();
        });
        const palm = h.feat.centre;
        g.strokeStyle = 'rgba(100,255,218,.4)';
        g.beginPath(); g.arc(X(palm.x), palm.y, h.feat.palm * 0.25, 0, 7); g.stroke();
        if (s.settings.confidence) { g.fillStyle = '#e6f4ff'; g.fillText(`handedness score ${h.score.toFixed(2)}`, X(palm.x) + 8, palm.y + 24); }
      }
    }
    // cursors and dwell rings
    for (const h of this.hands.values()) {
      const x = X(h.cursor.x), y = h.cursor.y;
      g.strokeStyle = h.gesture.pinching ? '#64ffda' : '#00e5ff';
      g.lineWidth = 2;
      g.beginPath(); g.arc(x, y, h.gesture.pinching ? 8 : 13, 0, 7); g.stroke();
      const prog = Math.max(h.dwell.progress, h.gesture.pose === 'open' ? this.palmDwell.progress : 0, h.gesture.pose === 'fist' ? Math.max(this.fistDwell.progress, this.resetDwell.progress) : 0);
      const word = h.gesture.pinching ? 'pinch ✓' : h.gesture.pose === 'other' ? '' : h.gesture.pose === 'open' ? 'open palm' : h.gesture.pose;
      if (word) { g.fillStyle = h.gesture.pinching ? '#64ffda' : '#e6f4ff'; g.textAlign = 'center'; g.fillText(word, x, y - 26); g.textAlign = 'left'; }
      if (prog > 0) { g.strokeStyle = '#ffb454'; g.lineWidth = 4; g.beginPath(); g.arc(x, y, 19, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2); g.stroke(); }
    }
    if (s.screen !== 'lab' || s.mode === 'mri') return;

    // grab targets while attached
    if (s.camera === 'live' && (s.attach === 'attached' || s.attach === 'armed') && s.faceTracked && pointers.some((p) => p.source === 'hand')) {
      const { points, radius } = this.controller.grabAnchors();
      points.forEach((p) => {
        const near = pointers.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < radius);
        g.strokeStyle = s.attach === 'armed' ? '#64ffda' : near ? '#00e5ff' : 'rgba(0,229,255,.25)';
        g.lineWidth = near ? 2 : 1;
        g.setLineDash([4, 6]); g.beginPath(); g.arc(X(p.x), p.y, radius * 0.4, 0, 7); g.stroke(); g.setLineDash([]);
      });
    }
    // re-attachment target
    if (s.camera === 'live' && s.attach === 'free' && this.controller.head) {
      const p = this.engine.project(this.controller.head.position);
      g.strokeStyle = 'rgba(100,255,218,.6)'; g.lineWidth = 1.5; g.setLineDash([3, 7]);
      g.beginPath(); g.arc(X(p.x), p.y, 46, 0, 7); g.stroke(); g.setLineDash([]);
      g.fillStyle = '#64ffda'; g.textAlign = 'center'; g.fillText('reattach target', X(p.x), p.y + 62); g.textAlign = 'left';
    }

    // laterality markers follow the model
    const o = this.controller.object;
    const axis = new THREE.Vector3(1, 0, 0).applyQuaternion(o.quaternion);
    for (const [x, text] of !s.brainRef && Math.abs(axis.z) < 0.8 ? ([[108, 'L'], [-108, 'R']] as const) : []) {
      const w = new THREE.Vector3(x, 0, 0).multiplyScalar(o.scale).applyQuaternion(o.quaternion).add(o.position);
      const p = this.engine.project(w);
      g.fillStyle = 'rgba(230,244,255,.65)'; g.textAlign = 'center';
      g.fillText(text, X(p.x), p.y);
    }
    g.textAlign = 'left';

    // labels with collision avoidance
    const ids: string[] = [];
    if (s.selected) ids.push(s.selected);
    if (this.engine.hover && this.engine.hover !== s.selected && !s.quiz.active) ids.push(this.engine.hover);
    if (s.labels && !s.quiz.active) {
      const inner = s.opacity.skull < 0.5 || s.opacity.skull === 0;
      const major = inner ? ['lobe_frontal_l', 'lobe_parietal_l', 'lobe_temporal_l', 'lobe_occipital_l', 'cerebellum_l', 'pons', 'callosum', 'thalamus_l'] : ['frontal', 'parietal_l', 'temporal_l', 'occipital', 'zygomatic_l', 'maxilla_l', 'mandible', 'nasal_l'];
      major.forEach((id) => !ids.includes(id) && ids.push(id));
    }
    const placed: { x: number; y: number; w: number }[] = [];
    for (const id of ids) {
      const at = this.engine.labelPoint(id), st = BY_ID.get(id);
      if (!at || !st || s.quiz.active) continue;
      const text = st.name;
      const w = g.measureText(text).width + 14;
      const ax = X(at.x), right = ax > width / 2;
      const x = Math.min(width - w - 6, Math.max(6, right ? ax + 44 : ax - 44 - w));
      let y = Math.min(height - 24, Math.max(70, at.y - 22));
      for (let n = 0; n < 14 && placed.some((b) => Math.abs(b.y - y) < 22 && x < b.x + b.w && x + w > b.x); n++) y += 23;
      placed.push({ x, y, w });
      const sel = id === s.selected;
      g.strokeStyle = sel ? '#64ffda' : 'rgba(0,229,255,.55)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(ax, at.y); g.lineTo(right ? x : x + w, y); g.stroke();
      g.fillStyle = 'rgba(8,21,34,.88)'; g.fillRect(x, y - 10, w, 21);
      g.strokeRect(x, y - 10, w, 21);
      g.fillStyle = sel ? '#64ffda' : '#e6f4ff'; g.fillText(text, x + 7, y + 5);
      g.fillStyle = sel ? '#64ffda' : '#00e5ff'; g.beginPath(); g.arc(ax, at.y, 2.5, 0, 7); g.fill();
    }
  }

  private measure(now: number) {
    this.frames++;
    if (now - this.fpsAt < 1000) return;
    const sec = (now - this.fpsAt) / 1000;
    this.diag.fps = this.frames / sec;
    this.diag.rate = this.results / sec;
    this.frames = 0; this.results = 0; this.fpsAt = now;
    this.diag.calls = this.engine.stats.calls;
    this.diag.triangles = this.engine.stats.triangles;
    this.diag.dropped = this.vision?.dropped ?? 0;
    const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    this.diag.heap = mem ? `${(mem.usedJSHeapSize / 1048576).toFixed(0)} MB JS heap` : 'not exposed by browser';
    const q = getState().settings.quality, dpr = window.devicePixelRatio || 1;
    if (this.engine.lowPower && q !== 'high') { this.pixelRatio = 0.5; return; }
    if (q === 'auto') {
      // only adapt while the view is being redrawn, otherwise idle frames make the resolution oscillate
      if (now >= this.dirtyUntil) return;
      const floor = this.diag.faceMs + this.diag.handMs > 250 ? 0.5 : 0.75;
      // idle frames are not rendered, so fps here is the display loop rate
      if (this.diag.fps < 27 && this.pixelRatio > floor) this.pixelRatio = Math.max(floor, this.pixelRatio - 0.25);
      else if (this.diag.fps > 56 && this.pixelRatio < Math.min(dpr, 1.5)) this.pixelRatio = Math.min(dpr, this.pixelRatio + 0.25);
    } else this.pixelRatio = q === 'performance' ? Math.min(dpr, 1) : q === 'balanced' ? Math.min(dpr, 1.25) : Math.min(dpr, 2);
  }

  // ------------------------------------------------------------ commands
  setTool(tool: Tool) {
    const s = getState();
    const patch: Partial<AppState> = { tool, radial: false };
    if (tool === 'slice') patch.slice = { ...s.slice, on: true };
    if (tool === 'learn') patch.selected = null;
    setState(patch);
  }

  setMode(mode: Mode) {
    const s = getState();
    if (mode === 'mri') {
      setState({ mode, brainRef: false, radial: false, selected: null, tool: 'slice', slice: { ...s.slice, on: true, offset: 0, locked: false }, quiz: { ...s.quiz, active: false }, tour: null });
      // The reference MRI is never shown anchored to the user's face.
      this.controller.recenter();
      // three-quarter view from above so that the cut face is visible
      this.controller.rotate(-0.55, 0);
      this.controller.rotate(0, 0.5);
      void loadMriVolumes(['t1', 't2', 'tissue']).then(() => setState({ message: 'Reference MRI atlas loaded' })).catch((e) => setState({ loadError: `MRI volume failed: ${e.message}` }));
    } else setState({ mode, radial: false });
  }

  preset(name: string) {
    const p = PRESETS[name];
    if (p) setState({ opacity: { ...FULL_OPACITY, ...p.opacity }, isolated: null, hidden: [] });
  }

  nudgeSlice(d: number) {
    const s = getState();
    setState({ slice: { ...s.slice, on: true, offset: Math.max(-135, Math.min(105, s.slice.offset + d)) } });
  }

  restore() {
    const s = getState();
    this.engine.resetParts();
    setState({
      opacity: { ...FULL_OPACITY }, hidden: [], isolated: null, selected: null, explode: 0, brainOut: false,
      slice: { ...defaultSlice }, frozen: false, tool: 'explore', mode: 'realistic', radial: false, labels: false, workstation: false, brainRef: false, tour: null, quiz: { ...s.quiz, active: false, answered: null },
    });
    if (s.attach === 'free') this.controller.recenter();
    this.sound('lock');
  }

  select(id: string | null) {
    const s = getState();
    if (s.quiz.active) {
      if (!id || s.quiz.answered === 'correct') return;
      const right = checkAnswer(QUESTIONS[s.quiz.order[s.quiz.index]], id);
      setState({ selected: id, quiz: { ...s.quiz, attempts: s.quiz.attempts + 1, answered: right ? 'correct' : 'wrong', score: s.quiz.score + (right && s.quiz.answered === null ? 1 : 0) } });
      this.sound(right ? 'success' : 'wrong');
      return;
    }
    if (id) this.sound('select');
    setState({ selected: id });
  }

  /** Make a structure visible and select it (anatomy index, tour). */
  focus(id: string) {
    const s = getState();
    const st = BY_ID.get(id);
    if (!st) return;
    const key = layerOf(st.group);
    const opacity = { ...s.opacity, [key]: 1 };
    if (['cortex', 'cerebellum', 'brainstem', 'white', 'deep', 'ventricle'].includes(st.group)) {
      opacity.skull = Math.min(opacity.skull, 0.12); opacity.mandible = Math.min(opacity.mandible, 0.2);
      if (['deep', 'ventricle', 'white'].includes(st.group)) { opacity.cortex = Math.min(opacity.cortex, 0.12); opacity.white = st.group === 'white' ? 1 : 0.07; }
    }
    setState({ selected: id, opacity, hidden: s.hidden.filter((h) => h !== id) });
  }

  startQuiz() {
    this.engine.resetParts();
    setState({ quiz: { active: true, order: shuffledOrder(QUESTIONS.length), index: 0, score: 0, attempts: 0, answered: null }, tour: null, selected: null, isolated: null, hidden: [], explode: 0, brainOut: false, slice: { ...defaultSlice }, tool: 'learn', mode: getState().mode === 'mri' ? 'realistic' : getState().mode });
    if (getState().attach === 'attached') this.controller.recenter();
  }

  nextQuestion() {
    const q = getState().quiz;
    setState({ quiz: { ...q, index: q.index + 1, answered: null }, selected: null });
  }

  tourStep(i: number | null) {
    if (i === null || i < 0 || i >= TOUR.length) { setState({ tour: null, selected: null }); return; }
    const t = TOUR[i];
    const s = getState();
    if (s.mode === 'mri') setState({ mode: 'realistic' });
    this.preset(t.preset);
    this.engine.resetParts();
    setState({ tour: i, tool: 'learn', explode: 0, brainOut: false, slice: { ...defaultSlice }, quiz: { ...s.quiz, active: false } });
    this.focus(t.select);
    this.controller.recenter();
    this.controller.rotate(t.yaw, 0);
    this.controller.rotate(0, t.pitch);
  }

  dispose() {
    this.dead = true;
    this.listeners.abort();
    cancelAnimationFrame(this.raf);
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.vision?.close();
    stopStream(this.stream);
    this.engine.dispose();
  }
}

let keyCounter = 0;
const keys = new WeakMap<Element, string>();
function elementKey(el: Element) {
  let k = keys.get(el);
  if (!k) keys.set(el, (k = `el${keyCounter++}`));
  return k;
}

function setRange(input: HTMLInputElement, clientX: number) {
  const r = input.getBoundingClientRect();
  const min = Number(input.min || 0), max = Number(input.max || 100), step = Number(input.step || 1);
  const v = min + Math.min(1, Math.max(0, (clientX - r.left) / r.width)) * (max - min);
  const next = String(Math.round(v / step) * step);
  if (input.value === next) return;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, next);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}
