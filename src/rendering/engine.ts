import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { MeshBVH, acceleratedRaycast } from 'three-mesh-bvh';
import { BY_ID, BY_LABEL, layerOf, type Structure } from '../anatomy';
import type { AppState } from '../app/store';
import type { Scene as InteractionScene } from '../interaction/controller';
import { BP3D_ORIGIN_RAS, MNI_ORIGIN_RAS, modelToRas, type Vec3 } from '../registration/transforms';
import { obliqueNormal, planeBasis, PLANE_NORMALS, renderSlice, windowLevel, type Layer, type SliceSpec } from '../slicing/slicer';
import type { Pose } from '../tracking/filters';
import { loadVolume, sampleNearest, type Volume } from '../volumes/nifti';
import { anatomyMaterial, capMaterial, holoMaterial, outlineMaterial, thicknessMaterial, xrayResolveMaterial, type SharedUniforms } from './materials';
import { asset } from '../utilities/asset';
import { HandOccluder, type OccluderHand } from './handOccluder';

export interface MriSettings { modality: 't1' | 't2'; window: number; level: number; overlay: boolean }
export const mri: MriSettings = { modality: 't1', window: 230, level: 115, overlay: false };

interface Item { s: Structure; mesh: THREE.Mesh; prepass: THREE.Mesh; std: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial; holo: THREE.ShaderMaterial; offset: THREE.Vector3; quat: THREE.Quaternion; opacity: number; home?: boolean }

const TISSUE_COLORS: Record<number, [number, number, number, number]> = { 1: [0, 180, 216, 0.45], 2: [238, 102, 119, 0.4], 3: [255, 209, 102, 0.35] };
const BRAIN = new Set(['cortex', 'cerebellum', 'brainstem', 'white', 'deep', 'ventricle']);

export function sliceNormal(s: AppState): Vec3 {
  return s.slice.kind === 'oblique' ? obliqueNormal(s.slice.pitch, s.slice.roll) : PLANE_NORMALS[s.slice.kind];
}
export function sliceSpec(s: AppState, size: number): SliceSpec {
  const isMri = s.mode === 'mri';
  return {
    normal: sliceNormal(s), offset: s.slice.offset, size, mmPerPixel: 250 / size,
    center: isMri ? [0, 5, -18] : [0, -8, -5], origin: isMri ? MNI_ORIGIN_RAS : BP3D_ORIGIN_RAS,
  };
}

function isSoftwareGl(): boolean {
  const gl = document.createElement('canvas').getContext('webgl2');
  const info = gl?.getExtension('WEBGL_debug_renderer_info');
  const name = info ? String(gl!.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return /swiftshader|llvmpipe|software/i.test(name);
}
const cheapMaterial = () => new THREE.MeshLambertMaterial({ vertexColors: true });

export class Engine implements InteractionScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera = new THREE.PerspectiveCamera(35, 1, 1, 500);
  private scene = new THREE.Scene();
  private root = new THREE.Group();
  private mriRoot = new THREE.Group();
  private brain = new THREE.Group();
  private items = new Map<string, Item>();
  private shared: SharedUniforms = { uSpot: { value: new THREE.Vector3() }, uSpotOn: { value: 0 }, uSpotRadius: { value: 7 } };
  private clip = new THREE.Plane();
  private cap: THREE.Mesh;
  private frameLine: THREE.LineLoop;
  private explodeLines: THREE.LineSegments;
  private brainManual = new THREE.Vector3();
  private brainQuat = new THREE.Quaternion();
  private brainShift = new THREE.Vector3();
  private explodeNow = 0;
  private outlines: THREE.Mesh[] = [];
  private raycaster = new THREE.Raycaster();
  labelVolume: Volume | null = null;
  private thickness = [thicknessMaterial(1), thicknessMaterial(1.7), thicknessMaterial(0.22), thicknessMaterial(0.12)];
  private thickRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
  private quadScene = new THREE.Scene();
  private quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private resolve = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), xrayResolveMaterial());
  private lensRT = new THREE.WebGLRenderTarget(384, 384, { samples: 2 });
  private lens = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshBasicMaterial({ map: this.lensRT.texture, depthTest: false }));
  private lensScene = new THREE.Scene();
  private lensCam = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1);
  private width = 1;
  private height = 1;
  private mriPlane: THREE.Mesh | null = null;
  private mriKey = '';
  private mriCanvas = document.createElement('canvas');
  private mriMesh: THREE.Mesh | null = null;
  hover: string | null = null;
  lensAt: { x: number; y: number } | null = null;
  state!: AppState;
  stats = { calls: 0, triangles: 0 };
  /** non-uniform face-proportion correction applied to the worn model (x = width, y = height) */
  shape: [number, number] = [1, 1];
  /** bumped whenever assets arrive, so render-on-demand redraws */
  version = 0;
  /** no hardware GPU: every rendered pixel competes with tracking for the processor */
  readonly lowPower: boolean;
  private occluder = new HandOccluder();
  private erase = new THREE.ShaderMaterial({ vertexShader: '#include <common>\nvoid main(){ vec4 p = vec4(position,1.);\n#ifdef USE_INSTANCING\n p = instanceMatrix*p;\n#endif\n gl_Position = projectionMatrix*modelViewMatrix*p; }', fragmentShader: 'void main(){ gl_FragColor = vec4(0.); }', blending: THREE.NoBlending });

  constructor(readonly canvas: HTMLCanvasElement) {
    this.lowPower = isSoftwareGl();
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: !this.lowPower, premultipliedAlpha: true, preserveDrawingBuffer: false });
    this.renderer.localClippingEnabled = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.88;
    this.renderer.info.autoReset = false;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    const key = new THREE.DirectionalLight('#fff0da', 1.9); key.position.set(-35, 45, 35);
    const rim = new THREE.DirectionalLight('#4ad9ff', 1.1); rim.position.set(45, 10, -40);
    const fill = new THREE.HemisphereLight('#bcd8ff', '#1a1420', 0.15);
    this.scene.add(key, rim, fill, this.root, this.mriRoot, this.occluder.group);
    this.root.add(this.brain);

    this.cap = new THREE.Mesh(new THREE.PlaneGeometry(270, 270), capMaterial());
    this.cap.renderOrder = 0;
    this.cap.visible = false;
    const square = [[-118, -118], [118, -118], [118, 118], [-118, 118]].map(([x, y]) => new THREE.Vector3(x, y, 0));
    this.frameLine = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(square), new THREE.LineBasicMaterial({ color: '#64ffda', transparent: true, opacity: 0.65 }));
    this.cap.matrixAutoUpdate = false;
    this.frameLine.matrixAutoUpdate = false;
    this.explodeLines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#00e5ff', transparent: true, opacity: 0.35 }));
    this.root.add(this.cap, this.frameLine, this.explodeLines);
    this.quadScene.add(this.resolve);
    const ring = new THREE.Mesh(new THREE.RingGeometry(1, 1.035, 48), new THREE.MeshBasicMaterial({ color: '#64ffda', depthTest: false }));
    this.lens.add(ring);
    this.lensScene.add(this.lens);
    THREE.Mesh.prototype.raycast = acceleratedRaycast;
  }

  setHands(hands: OccluderHand[], offset = 0) {
    const video = this.camera.view;
    // focal length in canvas px, from the same intrinsics that place the head
    const focal = (video?.enabled ? video.fullHeight : this.height) / 2 / Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
    this.occluder.update(hands, focal, (x, y, d) => this.unproject(x, y, d), offset);
  }

  /** After a restored WebGL context, render-target derived textures must be rebuilt. */
  restore() {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment?.dispose();
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.version++;
  }

  private async loadGlb(url: string, onBytes: () => void) {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const gltf = await loader.loadAsync(url);
    onBytes();
    gltf.scene.updateMatrixWorld(true);
    const out: { name: string; geometry: THREE.BufferGeometry }[] = [];
    gltf.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      // De-quantise into plain float attributes in model millimetres.
      const g = new THREE.BufferGeometry();
      for (const name of ['position', 'color'] as const) {
        const a = m.geometry.getAttribute(name);
        if (!a) continue;
        const f = new Float32Array(a.count * 3);
        for (let i = 0; i < a.count; i++) f.set([a.getX(i), a.getY(i), a.getZ(i)], i * 3);
        g.setAttribute(name, new THREE.BufferAttribute(f, 3));
      }
      g.setIndex(m.geometry.index!.clone());
      g.applyMatrix4(m.matrixWorld);
      g.computeVertexNormals();
      g.computeBoundingSphere();
      out.push({ name: m.name || m.parent!.name, geometry: g });
    });
    return out;
  }

  async load(lod: 'high' | 'lite', progress: (label: string, done: number, total: number) => void) {
    const files = ['skull', 'brain', 'deep', 'skin'];
    let done = 0;
    const total = files.length + 1;
    const step = (label: string) => progress(label, ++done, total);
    progress('Loading anatomy', 0, total);
    const [vol, ...sets] = await Promise.all([
      loadVolume(asset('volumes/anatomy_labels.nii.bin')).then((v) => (step('Label volume decoded'), v)),
      ...files.map((f) => this.loadGlb(asset(`models/${f}_${lod}.glb`), () => step(`${f} geometry loaded`))),
    ]);
    this.disposeItems();
    this.labelVolume = vol as Volume;
    for (const set of sets as { name: string; geometry: THREE.BufferGeometry }[][]) {
      for (const { name, geometry } of set) {
        const s = BY_ID.get(name);
        if (!s) continue;
        geometry.boundsTree = new MeshBVH(geometry, { indirect: true });
        const std = this.lowPower && this.state?.settings.quality !== 'high' ? cheapMaterial() : anatomyMaterial(this.shared, s.group === 'bone' || s.group === 'mandible' ? 0.68 : s.group === 'teeth' ? 0.35 : 0.55, BRAIN.has(s.group) || s.group === 'skin' ? 1 : 0);
        const mesh = new THREE.Mesh(geometry, std);
        mesh.userData.id = s.id;
        const prepass = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true }));
        prepass.visible = false;
        prepass.raycast = () => {};
        mesh.add(prepass);
        (BRAIN.has(s.group) ? this.brain : this.root).add(mesh);
        this.items.set(s.id, { s, mesh, prepass, std, holo: holoMaterial(), offset: new THREE.Vector3(), quat: new THREE.Quaternion(), opacity: 1 });
      }
    }
    this.setupCap(vol as Volume);
    this.version++;
    return [...this.items.keys()].length;
  }

  private disposeItems() {
    for (const it of this.items.values()) {
      it.mesh.removeFromParent(); it.mesh.geometry.dispose(); it.std.dispose(); it.holo.dispose();
    }
    this.items.clear();
    this.outlines.forEach((o) => o.removeFromParent());
    this.outlines = [];
  }

  private setupCap(vol: Volume) {
    const tex = new THREE.Data3DTexture(vol.data as Uint8Array<ArrayBuffer>, ...vol.dims);
    tex.format = THREE.RedFormat;
    tex.unpackAlignment = 1;
    tex.minFilter = tex.magFilter = THREE.NearestFilter;
    tex.needsUpdate = true;
    const palette = new THREE.DataTexture(new Uint8Array(256 * 2 * 4), 256, 2);
    const u = (this.cap.material as THREE.ShaderMaterial).uniforms;
    u.uLabels.value = tex;
    u.uPalette.value = palette;
    u.uDims.value.set(...vol.dims);
    const o = BP3D_ORIGIN_RAS;
    const modelToRasM = new THREE.Matrix4().set(-1, 0, 0, o[0], 0, 0, 1, o[1], 0, 1, 0, o[2], 0, 0, 0, 1);
    const inv = vol.inverse.flat() as unknown as Parameters<THREE.Matrix4['set']>;
    u.uModelToVoxel.value.set(...inv).multiply(modelToRasM);
  }

  /** Camera intrinsics. In AR the MediaPipe metric space (vertical FOV 63 deg) is matched and the object-fit:cover crop reproduced. */
  setView(width: number, height: number, pixelRatio: number, video: { w: number; h: number } | null, shiftUp = 0, quadrant = false) {
    this.width = width; this.height = height;
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height, false);
    const db = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.thickRT.setSize(Math.max(4, db.x), Math.max(4, db.y));
    this.camera.clearViewOffset();
    this.camera.zoom = quadrant ? 0.5 : 1;
    if (video) {
      const k = Math.max(width / video.w, height / video.h);
      const dw = video.w * k, dh = video.h * k;
      this.camera.fov = 63;
      this.camera.aspect = video.w / video.h;
      this.camera.setViewOffset(dw, dh, (dw - width) / 2, (dh - height) / 2, width, height);
    } else {
      this.camera.fov = 35;
      this.camera.aspect = width / height;
      // MRI workstation: the model is centred in the lower right quadrant
      if (quadrant) this.camera.setViewOffset(width, height, width > 700 ? -width * 0.14 : -width / 4, -height / 4 + 20, width, height);
      else if (shiftUp) this.camera.setViewOffset(width, height, 0, shiftUp, width, height);
    }
    this.camera.updateProjectionMatrix();
    this.lensCam.right = width; this.lensCam.top = height;
    this.lensCam.updateProjectionMatrix();
  }

  // ---- InteractionScene
  size() { return { width: this.width, height: this.height }; }
  project(p: THREE.Vector3) {
    const v = p.clone().project(this.camera);
    return { x: ((v.x + 1) / 2) * this.width, y: ((1 - v.y) / 2) * this.height };
  }
  unproject(x: number, y: number, depth: number) {
    const v = new THREE.Vector3((x / this.width) * 2 - 1, 1 - (y / this.height) * 2, 0.5).unproject(this.camera);
    return v.multiplyScalar(depth / -v.z);
  }
  group(id: string) { return this.items.get(id)?.s.group ?? null; }

  movePart(id: string, worldDelta: THREE.Vector3, rot: { x: number; y: number }) {
    const inv = this.root.quaternion.clone().invert();
    const local = worldDelta.clone().applyQuaternion(inv).divideScalar(this.root.scale.x || 1);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rot.x, rot.y, 0));
    const worldQ = inv.clone().multiply(q).multiply(this.root.quaternion);
    if (id === 'brain') { this.brainManual.add(local); this.brainQuat.premultiply(worldQ); }
    else { const it = this.items.get(id); if (it) { it.offset.add(local); it.quat.premultiply(worldQ); } }
  }

  brainNearHome() {
    const pivot = new THREE.Vector3(0, 10, -5);
    this.scene.updateMatrixWorld();
    const home = this.project(this.root.localToWorld(pivot.clone()));
    const brain = this.project(this.brain.localToWorld(pivot.clone()));
    // within about 6 cm of anatomy scale on screen
    const reach = Math.hypot(home.x - this.project(this.root.localToWorld(pivot.clone().add(new THREE.Vector3(60, 0, 0)))).x, 0);
    return Math.hypot(brain.x - home.x, brain.y - home.y) < Math.max(40, reach);
  }

  resetPart(id: string) {
    const it = this.items.get(id);
    if (!it) return;
    // cancel the explosion displacement for this one bone
    it.home = true; this.version++;
  }

  resetParts() {
    this.items.forEach((it) => (it.home = false));
    this.version++;
    this.brainManual.set(0, 0, 0);
    this.brainQuat.identity();
    this.items.forEach((it) => { it.offset.set(0, 0, 0); it.quat.identity(); });
  }

  /** Ray pick. Returns a structure id from the visible mesh or, on a cut surface, from the label voxel. */
  pick(x: number, y: number): string | null { return this.hit(x, y)?.id ?? null; }

  hit(x: number, y: number): { id: string; point: THREE.Vector3 } | null {
    const s = this.state;
    if (!s || s.mode === 'mri') return null;
    this.scene.updateMatrixWorld();
    this.raycaster.setFromCamera(new THREE.Vector2((x / this.width) * 2 - 1, 1 - (y / this.height) * 2), this.camera);
    const meshes = [...this.items.values()].filter((i) => i.mesh.visible).map((i) => i.mesh);
    let hits = this.raycaster.intersectObjects(meshes, false).map((h) => ({ id: h.object.userData.id as string, point: h.point, d: h.distance }));
    const clipping = s.slice.on && s.slice.clip;
    if (clipping) hits = hits.filter((h) => this.clip.distanceToPoint(h.point) >= 0);
    let best = hits.find((h) => (this.items.get(h.id)?.opacity ?? 0) > 0.5) ?? hits[0];
    if (s.slice.on && this.labelVolume) {
      const p = this.raycaster.ray.intersectPlane(this.clip, new THREE.Vector3());
      if (p && (!best || p.distanceTo(this.raycaster.ray.origin) <= best.d)) {
        const local = this.root.worldToLocal(p.clone());
        const inBrain = local.clone().applyMatrix4(this.brain.matrix.clone().invert());
        for (const q of [inBrain, local]) {
          const st = BY_LABEL.get(sampleNearest(this.labelVolume, modelToRas(q.toArray() as Vec3)));
          if (st && this.items.get(st.id)?.mesh.visible && BRAIN.has(st.group) === (q === inBrain)) return { id: st.id, point: p };
        }
      }
    }
    return best ? { id: best.id, point: best.point } : null;
  }

  labelPoint(id: string): { x: number; y: number } | null {
    const it = this.items.get(id);
    if (!it || !it.mesh.visible || this.state.mode === 'mri') return null;
    const c = it.mesh.geometry.boundingSphere!.center;
    const p = it.mesh.localToWorld(c.clone());
    if (this.state.slice.on && this.state.slice.clip && this.clip.distanceToPoint(p) < -2) return null;
    return this.project(p);
  }

  /** Apply application state to the scene graph. */
  sync(state: AppState, pose: Pose, dt: number) {
    this.state = state;
    const isMri = state.mode === 'mri';
    const compare = state.brainRef && !isMri;
    this.root.visible = !isMri;
    this.mriRoot.visible = isMri || compare;
    for (const g of [this.root, this.mriRoot]) { g.position.copy(pose.position); g.quaternion.copy(pose.quaternion); g.scale.setScalar(pose.scale); }
    this.root.scale.set(pose.scale * this.shape[0], pose.scale * this.shape[1], pose.scale);
    // comparison: two references side by side, each in its own coordinates, never overlaid
    if (compare) {
      const side = new THREE.Vector3(88 * pose.scale, 0, 0).applyQuaternion(pose.quaternion);
      this.root.position.sub(side);
      this.mriRoot.position.add(side);
      this.loadReferenceBrain();
    }
    // a clip plane left over from MRI mode must not cut the comparison surface
    if (compare && this.mriMesh) (this.mriMesh.material as THREE.Material).clippingPlanes = [];
    if (this.mriPlane && compare) this.mriPlane.visible = false;
    this.root.updateMatrixWorld();
    const k = state.settings.reducedMotion ? 1 : 1 - Math.exp(-dt * 8);

    this.explodeNow += (state.explode - this.explodeNow) * k;
    const target = state.brainOut ? new THREE.Vector3(165, 5, 35) : new THREE.Vector3();
    if (!state.brainOut) { this.brainManual.multiplyScalar(1 - k); this.brainQuat.slerp(new THREE.Quaternion(), k); }
    this.brainShift.lerp(target, k);
    // rotate the extracted brain about its own centre
    const pivot = new THREE.Vector3(0, 10, -5);
    this.brain.quaternion.copy(this.brainQuat);
    this.brain.position.copy(this.brainShift).add(this.brainManual).add(pivot).sub(pivot.clone().applyQuaternion(this.brainQuat));
    this.brain.updateMatrix();

    const sliceOn = state.slice.on;
    const n = new THREE.Vector3(...sliceNormal(state)).multiplyScalar(state.slice.flip ? -1 : 1);
    const local = new THREE.Plane().setFromNormalAndCoplanarPoint(n.clone().negate(), new THREE.Vector3(...sliceNormal(state)).multiplyScalar(state.slice.offset));
    this.clip.copy(local).applyMatrix4(this.root.matrixWorld);
    const planes = sliceOn && state.slice.clip ? [this.clip] : [];

    const lineVerts: number[] = [];
    const palette = (this.cap.material as THREE.ShaderMaterial).uniforms.uPalette.value as THREE.DataTexture | null;
    const atlas = state.mode === 'atlas';
    // Internal anatomy cannot be seen through a closed, opaque skull: skip drawing it.
    const enclosed = state.opacity.skull > 0.99 && state.opacity.mandible > 0.99 && !sliceOn && !state.brainOut && !state.isolated
      && this.explodeNow < 0.02 && (state.mode === 'realistic' || state.mode === 'atlas') && !state.hidden.some((h) => BY_ID.get(h)?.group === 'bone');
    for (const it of this.items.values()) {
      const { s, mesh, std, holo, prepass } = it;
      const key = layerOf(s.group);
      let op = state.opacity[key];
      if (state.hidden.includes(s.id)) op = 0;
      if (state.isolated) op = s.id === state.isolated ? 1 : 0;
      if (compare) op = BRAIN.has(s.group) ? (s.group === 'cortex' || s.group === 'cerebellum' || s.group === 'brainstem' ? 1 : 0) : 0;
      it.opacity = op;
      mesh.visible = op > 0.015 && !(enclosed && s.id !== state.selected && (s.group === 'white' || s.group === 'deep' || s.group === 'ventricle'));

      // exploded view: displacement away from the cranial centre, original transform preserved
      const bone = s.group === 'bone' || s.group === 'mandible' || s.group === 'teeth';
      const c = mesh.geometry.boundingSphere!.center;
      const dir = bone ? new THREE.Vector3(c.x, c.y - 5, c.z + 8).normalize() : new THREE.Vector3();
      if (s.group === 'mandible' || s.id === 'teeth_lower') dir.set(0, -1, 0.45).normalize();
      if (s.id === 'teeth_upper') dir.set(0, -0.35, 1).normalize();
      if (!state.explode) { it.offset.multiplyScalar(1 - k); it.quat.slerp(new THREE.Quaternion(), k); }
      if (bone) {
        if (state.explode < 0.02) it.home = false;
        const shift = it.home ? new THREE.Vector3() : dir.multiplyScalar(this.explodeNow * (s.group === 'bone' ? 75 : 60)).add(it.offset);
        mesh.quaternion.copy(it.quat);
        mesh.position.copy(shift).add(c).sub(c.clone().applyQuaternion(it.quat));
        if (this.explodeNow > 0.02 && mesh.visible) lineVerts.push(c.x, c.y, c.z, c.x + shift.x, c.y + shift.y, c.z + shift.z);
      }

      const selected = state.selected === s.id;
      const dim = state.selected && !selected && !state.quiz.active ? 0.55 : 1;
      const natural = s.group === 'bone' || s.group === 'mandible' ? '#d9c296' : s.group === 'teeth' ? '#f4efe0'
        : s.group === 'white' || s.id === 'callosum' ? '#e6dac3' : s.group === 'ventricle' ? '#6fb6cc'
        : s.group === 'brainstem' ? '#d8b6a0' : s.group === 'cerebellum' ? '#c8857c' : s.group === 'skin' ? '#d2a18a'
        : s.group === 'deep' ? '#bd8a86' : '#d79d94';
      std.color.set(atlas ? s.color : natural).multiplyScalar(dim);
      std.emissive.set(selected ? '#0f7a60' : this.hover === s.id ? '#075566' : '#000000');
      holo.uniforms.uColor.value.set(selected ? '#64ffda' : this.hover === s.id ? '#a78bfa' : bone ? '#00b8e6' : '#3df5ff');
      holo.uniforms.uOpacity.value = op * (bone ? 0.55 : s.group === 'cortex' ? 0.2 : 0.28) * (selected ? 2 : 1);
      std.clippingPlanes = planes;
      holo.clippingPlanes = planes;
      const transparent = op < 0.99;
      if (std.transparent !== transparent) { std.transparent = transparent; std.needsUpdate = true; }
      std.opacity = op;
      std.depthWrite = !transparent;
      // depth prepass: only the nearest surface of a translucent structure is blended
      const layerRank = s.group === 'skin' ? 4 : bone ? 3 : s.group === 'cortex' ? 2 : 1;
      prepass.visible = transparent && state.mode !== 'holo';
      prepass.renderOrder = layerRank * 2;
      (prepass.material as THREE.Material).clippingPlanes = planes;
      mesh.renderOrder = transparent ? layerRank * 2 + 1 : 0;
      mesh.material = state.mode === 'holo' ? holo : std;

      if (palette && s.label) {
        const data = palette.image.data as Uint8Array;
        const col = new THREE.Color(atlas || selected ? (selected ? '#64ffda' : s.color) : s.group === 'bone' || s.group === 'mandible' ? '#f4e8c8' : s.group === 'white' || s.id === 'callosum' ? '#d9d2c4' : s.group === 'cortex' || s.group === 'cerebellum' ? '#a9736f' : natural);
        col.convertLinearToSRGB();
        data.set([col.r * 255, col.g * 255, col.b * 255, mesh.visible && op > 0.05 ? 255 : 0], s.label * 4);
        data.set([BRAIN.has(s.group) ? 255 : 0, 0, 0, 255], (256 + s.label) * 4);
      }
    }
    if (palette) palette.needsUpdate = true;
    const lg = this.explodeLines.geometry;
    lg.setAttribute('position', new THREE.Float32BufferAttribute(lineVerts, 3));
    this.syncOutlines(state, planes);

    // cross-section plane, expressed in model space so it follows rotation and scaling
    const spec = sliceSpec(state, 256);
    const { u, v } = planeBasis(spec.normal);
    const nn = new THREE.Vector3(...spec.normal).normalize();
    const c = new THREE.Vector3(...spec.center!);
    c.addScaledVector(nn, spec.offset - c.dot(nn));
    const pm = new THREE.Matrix4().makeBasis(new THREE.Vector3(...u), new THREE.Vector3(...v), nn).setPosition(c);
    this.cap.matrix.copy(pm);
    this.frameLine.matrix.copy(pm);
    this.cap.visible = sliceOn && !!this.labelVolume;
    this.frameLine.visible = sliceOn;
    (this.frameLine.material as THREE.LineBasicMaterial).color.set(state.slice.locked ? '#ffb454' : '#64ffda');
    const cu = (this.cap.material as THREE.ShaderMaterial).uniforms;
    cu.uPlane.value.copy(pm);
    cu.uBrainInv.value.copy(this.brain.matrix).invert();
    cu.uBones.value = this.explodeNow > 0.02 ? 0 : 1;

    this.shared.uSpotOn.value = state.tool === 'spotlight' ? 1 : 0;
    if (isMri) this.syncMri(state, pm, planes);
    else if (this.mriPlane) this.mriPlane.visible = false;
  }

  setSpot(point: THREE.Vector3 | null) { if (point) this.shared.uSpot.value.copy(point); this.shared.uSpotRadius.value = 70 * this.root.scale.x; }

  private syncOutlines(state: AppState, planes: THREE.Plane[]) {
    const wanted = [state.selected, this.hover !== state.selected ? this.hover : null];
    wanted.forEach((id, i) => {
      let o = this.outlines[i];
      if (!o) {
        o = this.outlines[i] = new THREE.Mesh(new THREE.BufferGeometry(), outlineMaterial(i ? '#00e5ff' : '#64ffda'));
        o.raycast = () => {};
      }
      const it = id ? this.items.get(id) : null;
      if (!it || !it.mesh.visible) { o.removeFromParent(); return; }
      o.geometry = it.mesh.geometry;
      (o.material as THREE.ShaderMaterial).clippingPlanes = planes;
      if (o.parent !== it.mesh) it.mesh.add(o);
      o.renderOrder = 20;
    });
  }

  private referenceRequested = false;
  private loadReferenceBrain() {
    if (this.referenceRequested) return;
    this.referenceRequested = true;
    this.loadGlb(asset('models/mni_cortex.glb'), () => {}).then(([m]) => {
      this.mriMesh = new THREE.Mesh(m.geometry, new THREE.MeshStandardMaterial({ color: '#b9a3a8', roughness: 0.7, side: THREE.DoubleSide }));
      this.mriRoot.add(this.mriMesh);
      this.version++;
    }).catch((e) => { this.referenceRequested = false; console.error('MNI surface failed', e); });
  }

  private syncMri(state: AppState, pm: THREE.Matrix4, planes: THREE.Plane[]) {
    if (!this.mriPlane) {
      this.mriCanvas.width = this.mriCanvas.height = 256;
      const tex = new THREE.CanvasTexture(this.mriCanvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      this.mriPlane = new THREE.Mesh(new THREE.PlaneGeometry(250, 250), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, toneMapped: false, alphaTest: 0.5, transparent: true }));
      this.mriPlane.matrixAutoUpdate = false;
      this.mriRoot.add(this.mriPlane);
      this.loadReferenceBrain();
    }
    this.mriPlane.visible = state.slice.on;
    this.mriPlane.matrix.copy(pm);
    if (this.mriMesh) (this.mriMesh.material as THREE.Material).clippingPlanes = planes;
    const key = JSON.stringify([state.slice.kind, state.slice.offset.toFixed(1), state.slice.pitch.toFixed(2), state.slice.roll.toFixed(2), mri]);
    if (key === this.mriKey || !state.slice.on) return;
    const img = mriSliceImage(state, 256);
    if (!img) return;
    this.mriKey = key;
    // make empty background transparent in 3D
    for (let i = 0; i < img.length; i += 4) if (img[i] + img[i + 1] + img[i + 2] < 45) img[i + 3] = 0;
    this.mriCanvas.getContext('2d')!.putImageData(new ImageData(img, 256, 256), 0, 0);
    (this.mriPlane.material as THREE.MeshBasicMaterial).map!.needsUpdate = true;
  }

  render() {
    const r = this.renderer;
    r.info.reset();
    const s = this.state;
    r.setRenderTarget(null);
    r.setClearColor(0x000000, 0);
    r.clear();
    if (s.mode === 'xray') this.renderXray();
    else r.render(this.scene, this.camera);
    if (s.tool === 'magnifier' && this.lensAt && s.mode !== 'xray') this.renderLens(this.lensAt);
    this.stats = { calls: r.info.render.calls, triangles: r.info.render.triangles };
  }

  private renderXray() {
    const r = this.renderer;
    const swapped: [THREE.Mesh, THREE.Material | THREE.Material[]][] = [];
    const hidden: THREE.Object3D[] = [];
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      const id = m.userData?.id as string | undefined;
      if (id && m.visible) {
        const it = this.items.get(id)!;
        const g = it.s.group;
        const mat = this.thickness[g === 'teeth' ? 1 : g === 'bone' || g === 'mandible' ? 0 : g === 'skin' ? 3 : 2];
        mat.clippingPlanes = it.std.clippingPlanes;
        swapped.push([m, m.material]);
        m.material = mat;
      } else if ((o as THREE.Line).isLine || (m.isMesh && !id)) { if (o.visible) { o.visible = false; hidden.push(o); } }
    });
    r.setRenderTarget(this.thickRT);
    r.setClearColor(0x000000, 0);
    r.clear();
    r.render(this.scene, this.camera);
    swapped.forEach(([m, mat]) => (m.material = mat));
    hidden.forEach((o) => (o.visible = true));
    r.setRenderTarget(null);
    (this.resolve.material as THREE.ShaderMaterial).uniforms.tThick.value = this.thickRT.texture;
    r.render(this.quadScene, this.quadCam);
    // hands in front: erase those pixels again so the real hand shows through
    if (this.occluder.active) {
      const others = this.scene.children.filter((c) => c !== this.occluder.group && c.visible);
      others.forEach((c) => (c.visible = false));
      this.scene.overrideMaterial = this.erase;
      r.autoClear = false; r.clearDepth(); r.render(this.scene, this.camera); r.autoClear = true;
      this.scene.overrideMaterial = null;
      others.forEach((c) => (c.visible = true));
    }
  }

  /** A real second rendering pass of the same scene through a narrowed view frustum. */
  private renderLens(at: { x: number; y: number }) {
    const r = this.renderer;
    const radius = Math.min(110, this.width * 0.2);
    const span = (radius * 2) / 2.6;
    const cam = this.camera.clone();
    const v = this.camera.view?.enabled ? this.camera.view : null;
    const fw = v ? v.fullWidth : this.width, fh = v ? v.fullHeight : this.height;
    cam.setViewOffset(fw, fh, (v?.offsetX ?? 0) + at.x - span / 2, (v?.offsetY ?? 0) + at.y - span / 2, span, span);
    r.setRenderTarget(this.lensRT);
    r.setClearColor(0x071421, 1);
    r.clear();
    r.render(this.scene, cam);
    r.setRenderTarget(null);
    this.lens.position.set(at.x, this.height - at.y, 0);
    this.lens.scale.setScalar(radius);
    r.autoClear = false;
    r.clearDepth();
    r.render(this.lensScene, this.lensCam);
    r.autoClear = true;
  }

  dispose() { this.disposeItems(); this.renderer.dispose(); this.thickRT.dispose(); this.lensRT.dispose(); }
}

/** Reference MRI (or label) slice for the current plane. Returns null until volumes are loaded. */
const volumes: Record<string, Volume> = {};
export async function loadMriVolumes(keys: ('t1' | 't2' | 'tissue')[]) {
  await Promise.all(keys.map(async (k) => { volumes[k] = await loadVolume(asset(`volumes/mni_${k}.nii.bin`)); }));
}
export const mriVolume = (k: string): Volume | undefined => volumes[k];

export function mriSliceImage(state: AppState, size: number) {
  const vol = volumes[mri.modality];
  if (!vol) return null;
  const layers: Layer[] = [{ volume: vol, interpolate: 'linear', color: (v) => { const g = windowLevel(v, mri.window, mri.level); return [g, g, g, 1]; } }];
  if (mri.overlay && volumes.tissue)
    layers.push({ volume: volumes.tissue, interpolate: 'nearest', color: (v) => TISSUE_COLORS[v] ?? [0, 0, 0, 0] });
  return renderSlice(sliceSpec(state, size), layers);
}
