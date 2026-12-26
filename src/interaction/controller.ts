/** Spatial interaction state machine. Input adapters (hands, mouse, touch, keyboard, test fixtures)
 *  all produce `Pointer`s in render-canvas pixels; rendering is injected through `Scene`. */
import { Quaternion, Vector3 } from 'three';
import type { AppState } from '../app/store';
import { clampOffset } from '../slicing/slicer';
import { clonePose, type Pose } from '../tracking/filters';
import type { Pose as HandPose } from '../gestures/gestures';

export interface Pointer {
  id: string; x: number; y: number; pinch: boolean; source: 'hand' | 'mouse' | 'touch';
  /** apparent palm size in px: a noisy, relative depth cue */
  size: number; pose: HandPose; roll: number; tilt: number;
  /** pinch ended because tracking was lost or cancelled: never treat as a click */
  cancelled?: boolean;
}

export interface Scene {
  size(): { width: number; height: number };
  unproject(x: number, y: number, depth: number): Vector3;
  project(p: Vector3): { x: number; y: number };
  pick(x: number, y: number): string | null;
  group(id: string): string | null;
  /** move one separated part (exploded bone or extracted brain) by a world-space delta / rotation */
  movePart(id: string, worldDelta: Vector3, rotate: { x: number; y: number }): void;
  /** true when the extracted brain has been brought back over the skull */
  brainNearHome?(): boolean;
}

export interface Host {
  get(): AppState;
  set(p: Partial<AppState>): void;
  select(id: string | null): void;
  sound(name: 'pinch' | 'detach' | 'attach' | 'lock' | 'select'): void;
  /** visible gesture feedback */
  feedback?(kind: 'armed' | 'accepted' | 'rejected', text: string): void;
}

export const SCALE_LIMITS = { min: 0.45, max: 2.6 };
const BRAIN_GROUPS = ['cortex', 'cerebellum', 'brainstem', 'white', 'deep', 'ventricle'];
const BONE_GROUPS = ['bone', 'mandible', 'teeth'];
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);

interface Frame {
  ids: string;
  object: Pose;
  mid: { x: number; y: number };
  sep: number;
  angle: number;
  sizes: number[];
  tilt: number;
  anchorWorld: Vector3;
}
interface Press { x: number; y: number; t: number; lastX: number; lastY: number; moved: number; multi: boolean; part: string | null; frames: number }

export class Controller {
  /** world pose of the anatomy: cm, scale = cm per mm */
  object: Pose = { position: new Vector3(0, 0, -62), quaternion: new Quaternion(), scale: 0.1 };
  home: Pose = clonePose(this.object);
  head: Pose | null = null;
  private frame: Frame | null = null;
  private presses = new Map<string, Press>();
  private flat: { y: number; offset: number; roll: number; baseRoll: number; tilt: number; basePitch: number } | null = null;

  constructor(private scene: Scene, private host: Host) {}

  private baseScale() { return this.head?.scale ?? this.home.scale; }

  setHead(p: Pose | null) { this.head = p; }

  setHome(distance: number) {
    this.home.position.set(0, 0, -distance);
    if (this.host.get().attach !== 'free') return;
    // a resize (rotation of a phone, a panel opening) recentres but must not undo the user's turn and zoom
    this.object.position.copy(this.home.position);
  }

  attach() {
    this.host.set({ attach: this.head ? 'returning' : 'free', frozen: false, grabbing: 0 });
    this.frame = null;
    this.host.sound('attach');
  }

  detach() {
    if (this.host.get().attach === 'free') return;
    this.host.set({ attach: 'free' });
    this.host.sound('detach');
  }

  recenter() {
    const s = this.host.get();
    const o = this.home.position;
    if (s.attach === 'attached') this.detach();
    this.object = { position: o.clone(), quaternion: new Quaternion(), scale: this.home.scale };
    this.frame = null;
  }

  rotate(yaw: number, pitch: number, roll = 0) {
    const q = new Quaternion().setFromAxisAngle(Y, yaw)
      .multiply(new Quaternion().setFromAxisAngle(X, pitch))
      .multiply(new Quaternion().setFromAxisAngle(Z, roll));
    this.object.quaternion.premultiply(q).normalize();
    this.frame = null;
  }

  zoom(factor: number) {
    const b = this.baseScale();
    this.object.scale = clamp(this.object.scale * factor, b * SCALE_LIMITS.min, b * SCALE_LIMITS.max);
    this.frame = null;
  }

  /** Screen-space grab regions at the two sides of the skull. */
  grabAnchors() {
    const make = (x: number) =>
      this.scene.project(new Vector3(x, -5, 0).multiplyScalar(this.object.scale).applyQuaternion(this.object.quaternion).add(this.object.position));
    const l = make(78), r = make(-78);
    // generous: hands are held beside the skull, not on top of it
    return { points: [l, r], radius: Math.max(90, Math.hypot(l.x - r.x, l.y - r.y) * 0.95) };
  }

  update(pointers: Pointer[], dt: number, now: number) {
    let s = this.host.get();
    if (s.attach === 'attached' && this.head) this.object = clonePose(this.head);
    if (s.attach === 'armed' && this.head) this.object = clonePose(this.head);
    if (s.attach === 'returning') {
      if (!this.head) this.host.set({ attach: 'free' });
      else {
        const k = s.settings.reducedMotion ? 1 : 1 - Math.exp(-dt * 7);
        this.object.position.lerp(this.head.position, k);
        this.object.quaternion.slerp(this.head.quaternion, k);
        this.object.scale += (this.head.scale - this.object.scale) * k;
        if (this.object.position.distanceTo(this.head.position) < 0.6 && this.object.quaternion.angleTo(this.head.quaternion) < 0.05)
          this.host.set({ attach: 'attached' });
      }
      s = this.host.get();
    }

    // press bookkeeping (tap = select)
    for (const p of pointers) {
      const press = this.presses.get(p.id);
      if (p.pinch && !press) {
        this.presses.set(p.id, { x: p.x, y: p.y, lastX: p.x, lastY: p.y, t: now, moved: 0, multi: false, part: this.partAt(p), frames: 0 });
        this.host.sound('pinch');
      } else if (press && p.pinch) {
        press.frames++;
        press.moved = Math.max(press.moved, Math.hypot(p.x - press.x, p.y - press.y));
      } else if (press && !p.pinch) {
        this.presses.delete(p.id);
        // drag the extracted brain back over the skull and let go to reinsert it
        if (!p.cancelled && press.part === 'brain' && press.moved > 20 && this.host.get().brainOut && this.scene.brainNearHome?.()) {
          this.host.set({ brainOut: false });
          this.host.sound('attach');
          this.host.feedback?.('accepted', 'Brain reinserted');
        }
        if (!p.cancelled && !press.multi && press.moved < 14 && (now - press.t < 700 || press.frames <= 1)) this.tap(p);
      }
    }
    for (const id of [...this.presses.keys()]) if (!pointers.some((p) => p.id === id)) this.presses.delete(id);

    // canonical order: the grab frame must not depend on the order the detector reports hands
    const grab = pointers.filter((p) => p.pinch).slice(0, 2).sort((a, b) => a.id.localeCompare(b.id));
    if (grab.length === 2) grab.forEach((g) => { const pr = this.presses.get(g.id); if (pr) pr.multi = true; });
    s = this.host.get();

    this.handleFlat(pointers, dt);

    if (s.frozen || s.attach === 'returning') { this.frame = null; this.setGrabbing(0); return; }

    if (s.attach === 'attached' || s.attach === 'armed') { this.handleExtraction(grab); this.trackPresses(grab); return; }

    this.setGrabbing(grab.length as 0 | 1 | 2);
    if (!grab.length) { this.frame = null; return; }
    const ids = grab.map((g) => g.id).join('+');
    if (!this.frame || this.frame.ids !== ids) this.frame = this.capture(grab, ids);
    if (grab.length === 2) this.twoHands(grab);
    else this.oneHand(grab[0]);
    this.trackPresses(grab);
  }

  private trackPresses(grab: Pointer[]) {
    for (const g of grab) { const pr = this.presses.get(g.id); if (pr) { pr.lastX = g.x; pr.lastY = g.y; } }
  }

  private setGrabbing(n: 0 | 1 | 2) { if (this.host.get().grabbing !== n) this.host.set({ grabbing: n }); }

  private partAt(p: Pointer): string | null {
    const s = this.host.get();
    if (!(s.explode > 0.05 || s.brainOut)) return null;
    const id = this.scene.pick(p.x, p.y);
    const g = id && this.scene.group(id);
    if (!id || !g) return null;
    if (s.explode > 0.05 && BONE_GROUPS.includes(g)) return id;
    if (s.brainOut && BRAIN_GROUPS.includes(g)) return 'brain';
    return null;
  }

  private tap(p: Pointer) {
    const s = this.host.get();
    if (s.tool === 'slice' && s.slice.on && p.source === 'hand') {
      this.host.set({ slice: { ...s.slice, locked: !s.slice.locked } });
      this.host.sound('lock');
      return;
    }
    const id = this.scene.pick(p.x, p.y);
    this.host.select(id);
  }

  private capture(grab: Pointer[], ids: string): Frame {
    const [a, b = a] = grab;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    return {
      ids, object: clonePose(this.object), mid,
      sep: Math.max(40, Math.hypot(a.x - b.x, a.y - b.y)),
      angle: this.handAngle(a, b),
      sizes: [a.size, b.size],
      tilt: (a.tilt + b.tilt) / 2,
      anchorWorld: this.scene.unproject(mid.x, mid.y, -this.object.position.z),
    };
  }

  /** Angle of the left-to-right line between the two hands, independent of which hand is "first". */
  private handAngle(a: Pointer, b: Pointer) {
    const [l, r] = a.x <= b.x ? [a, b] : [b, a];
    return Math.atan2(-(r.y - l.y), r.x - l.x);
  }

  private handleExtraction(grab: Pointer[]) {
    const s = this.host.get();
    if (grab.length < 2) {
      if (s.attach === 'armed') { this.host.set({ attach: 'attached' }); this.host.feedback?.('rejected', 'Released before pulling'); }
      this.frame = null;
      return;
    }
    const [a, b] = grab;
    if (s.attach === 'attached') {
      const { points, radius } = this.grabAnchors();
      const near = (p: Pointer, q: { x: number; y: number }) => Math.hypot(p.x - q.x, p.y - q.y) < radius;
      const valid = (near(a, points[0]) && near(b, points[1])) || (near(a, points[1]) && near(b, points[0]));
      if (valid) {
        this.frame = this.capture(grab, grab.map((g) => g.id).join('+'));
        this.host.set({ attach: 'armed' });
        this.host.sound('lock');
        this.host.feedback?.('armed', 'Grabbed: now pull away');
      } else if (a.source === 'hand') this.host.feedback?.('rejected', 'Pinch beside the two dashed circles');
      return;
    }
    const f = this.frame;
    if (!f) return;
    const { height } = this.scene.size();
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const pulled = Math.hypot(mid.x - f.mid.x, mid.y - f.mid.y) > height * 0.09
      || Math.hypot(a.x - b.x, a.y - b.y) / f.sep > 1.18
      || (a.size + b.size) / (f.sizes[0] + f.sizes[1]) > 1.18;
    if (pulled) {
      // Preserve the current world transform: re-capture the frame so nothing jumps.
      this.frame = this.capture(grab, f.ids);
      this.host.set({ attach: 'free', grabbing: 2 });
      this.host.feedback?.('accepted', 'Skull detached');
      this.host.sound('detach');
    }
  }

  private twoHands([a, b]: Pointer[]) {
    const f = this.frame!;
    const base = this.baseScale();
    const sep = Math.hypot(a.x - b.x, a.y - b.y);
    const scale = clamp(f.object.scale * (Math.max(40, sep) / f.sep), base * SCALE_LIMITS.min, base * SCALE_LIMITS.max);
    const depth = -f.object.position.z;
    const mid = this.scene.unproject((a.x + b.x) / 2, (a.y + b.y) / 2, depth);
    this.object.position.copy(f.object.position).add(mid.sub(f.anchorWorld));
    this.object.scale = scale;
    let roll = this.handAngle(a, b) - f.angle;
    roll = Math.atan2(Math.sin(roll), Math.cos(roll));
    if (Math.abs(roll) > 1.6) roll = 0; // hands crossed: ambiguous
    let yaw = 0;
    if (a.source === 'hand') {
      // One hand appearing larger than the other (closer to the camera) turns the model. Dead-zoned.
      const ra = a.size / f.sizes[0], rb = b.size / f.sizes[1];
      let d = a.x <= b.x ? ra - rb : rb - ra;
      d = Math.sign(d) * Math.max(0, Math.abs(d) - 0.08);
      yaw = clamp(d * 1.8, -1.2, 1.2);
    }
    // Tipping both hands forward or back tips the model, like holding a box. Dead-zoned: finger depth is noisy.
    let tip = (a.tilt + b.tilt) / 2 - f.tilt;
    tip = Math.sign(tip) * Math.max(0, Math.abs(tip) - 0.15);
    const pitch = a.source === 'hand' ? clamp(-tip * 1.6, -1.2, 1.2) : 0;
    this.object.quaternion.copy(f.object.quaternion)
      .premultiply(new Quaternion().setFromAxisAngle(X, pitch))
      .premultiply(new Quaternion().setFromAxisAngle(Y, yaw))
      .premultiply(new Quaternion().setFromAxisAngle(Z, roll));
    this.clampWorkspace();
  }

  private oneHand(p: Pointer) {
    const f = this.frame!;
    const press = this.presses.get(p.id);
    if (!press) return;
    const dx = p.x - press.lastX, dy = p.y - press.lastY;
    const { height } = this.scene.size();
    const s = this.host.get();
    if (press.part) {
      const depth = -this.object.position.z;
      const delta = this.scene.unproject(p.x, p.y, depth).sub(this.scene.unproject(press.lastX, press.lastY, depth));
      const turning = s.tool === 'rotate';
      this.scene.movePart(press.part, turning ? new Vector3() : delta, turning ? { x: (dy / height) * 5, y: (dx / height) * 5 } : { x: 0, y: 0 });
      return;
    }
    if (press.moved < 6) return; // jitter dead zone
    if (s.tool === 'rotate' || (p.source !== 'hand' && s.tool !== 'slice')) {
      this.rotateDrag(dx / height, dy / height);
      this.frame = this.capture([p], p.id);
      return;
    }
    if (s.tool === 'slice' && s.slice.on) {
      if (!s.slice.locked || p.source !== 'hand')
        this.host.set({ slice: { ...s.slice, offset: clampOffset(s.slice.kind, s.slice.offset - (dy / height) * 220) } });
      return;
    }
    const world = this.scene.unproject(p.x, p.y, -f.object.position.z);
    this.object.position.copy(f.object.position).add(world.sub(f.anchorWorld));
    this.clampWorkspace();
  }

  private rotateDrag(dx: number, dy: number) {
    const q = new Quaternion().setFromAxisAngle(Y, dx * 5).multiply(new Quaternion().setFromAxisAngle(X, dy * 5));
    this.object.quaternion.premultiply(q).normalize();
  }

  /** Flat hand moves the slicing plane (relative, smoothed). Palm tilt steers the oblique plane. */
  private handleFlat(pointers: Pointer[], dt: number) {
    const s = this.host.get();
    const hand = pointers.find((p) => p.pose === 'flat' && !p.pinch);
    if (!hand || !s.slice.on || s.tool !== 'slice' || s.slice.locked) { this.flat = null; return; }
    if (!this.flat) {
      this.flat = { y: hand.y, offset: s.slice.offset, roll: hand.roll, baseRoll: s.slice.roll, tilt: hand.tilt, basePitch: s.slice.pitch };
      return;
    }
    const f = this.flat;
    const k = 1 - Math.exp(-dt * 8);
    const target = f.offset + ((f.y - hand.y) / this.scene.size().height) * 220;
    const next = { ...s.slice, offset: clampOffset(s.slice.kind, s.slice.offset + (target - s.slice.offset) * k) };
    if (s.slice.kind === 'oblique') {
      next.roll += (clamp(f.baseRoll + (hand.roll - f.roll), -1.4, 1.4) - next.roll) * k;
      next.pitch += (clamp(f.basePitch + (hand.tilt - f.tilt) * 1.5, -1.4, 1.4) - next.pitch) * k;
    }
    if (Math.abs(next.offset - s.slice.offset) > 0.15 || Math.abs(next.roll - s.slice.roll) > 0.004 || Math.abs(next.pitch - s.slice.pitch) > 0.004)
      this.host.set({ slice: next });
  }

  private clampWorkspace() {
    const p = this.object.position;
    p.z = clamp(p.z, -150, -25);
    const { width, height } = this.scene.size();
    const q = this.scene.project(p);
    const x = clamp(q.x, width * 0.06, width * 0.94), y = clamp(q.y, height * 0.08, height * 0.92);
    if (x !== q.x || y !== q.y) p.copy(this.scene.unproject(x, y, -p.z));
  }
}
