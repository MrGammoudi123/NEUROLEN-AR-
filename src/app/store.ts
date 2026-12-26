import { useSyncExternalStore } from 'react';
import type { PlaneKind } from '../slicing/slicer';

export type Mode = 'realistic' | 'xray' | 'atlas' | 'holo' | 'mri';
export type Tool = 'explore' | 'layers' | 'opacity' | 'rotate' | 'explode' | 'slice' | 'magnifier' | 'spotlight' | 'learn';
export type Attach = 'attached' | 'armed' | 'free' | 'returning';
export type LayerKey = 'skull' | 'mandible' | 'teeth' | 'cortex' | 'cerebellum' | 'brainstem' | 'white' | 'deep' | 'ventricle' | 'skin';
export type Quality = 'auto' | 'performance' | 'balanced' | 'high';

export interface Settings {
  quality: Quality; mirror: boolean; skeleton: boolean; confidence: boolean; sensitivity: number; dwellMs: number;
  leftHanded: boolean; occlusion: boolean; occlusionOffset: number; faceFit: boolean; reducedMotion: boolean; textScale: number; highContrast: boolean; volume: number; muted: boolean;
  diagnostics: boolean; frontCamera: boolean; fitScale: number; fitHeight: number; fitDepth: number;
}

export interface SliceState {
  on: boolean; kind: PlaneKind; offset: number; pitch: number; roll: number; locked: boolean; flip: boolean; clip: boolean;
}

export interface AppState {
  screen: 'start' | 'lab';
  camera: 'off' | 'requesting' | 'loading' | 'live' | 'error';
  cameraError: string;
  calibrating: boolean;
  calibStep: number;
  faceTracked: boolean;
  handCount: number;
  mode: Mode;
  tool: Tool;
  attach: Attach;
  grabbing: 0 | 1 | 2;
  opacity: Record<LayerKey, number>;
  hidden: string[];
  isolated: string | null;
  selected: string | null;
  explode: number;
  brainOut: boolean;
  slice: SliceState;
  labels: boolean;
  frozen: boolean;
  presentation: boolean;
  radial: boolean;
  modal: null | 'help' | 'settings' | 'about';
  message: string;
  feedback: { kind: 'armed' | 'accepted' | 'rejected'; text: string } | null;
  cameraNote: string;
  workstation: boolean;
  brainRef: boolean;
  loading: { label: string; done: number; total: number } | null;
  loadError: string;
  quiz: { active: boolean; order: number[]; index: number; score: number; attempts: number; answered: 'correct' | 'wrong' | null };
  tour: number | null;
  settings: Settings;
}

export const FULL_OPACITY: Record<LayerKey, number> = {
  skull: 1, mandible: 1, teeth: 1, cortex: 1, cerebellum: 1, brainstem: 1, white: 1, deep: 1, ventricle: 1, skin: 0,
};

const defaultSettings: Settings = {
  quality: 'auto', mirror: true, skeleton: true, confidence: false, sensitivity: 1, dwellMs: 900, leftHanded: false,
  occlusion: true, occlusionOffset: 0, faceFit: true,
  reducedMotion: false, textScale: 1, highContrast: false, volume: 0.5, muted: false, diagnostics: false,
  frontCamera: true, fitScale: 1.07, fitHeight: 0.5, fitDepth: 0,
};

function loadSettings(): Settings {
  try { return { ...defaultSettings, ...JSON.parse(localStorage.getItem('neurolens.settings') ?? '{}') }; }
  catch { return defaultSettings; }
}

export const defaultSlice: SliceState = { on: false, kind: 'axial', offset: 10, pitch: 0.4, roll: 0, locked: false, flip: false, clip: true };

export const initialState = (): AppState => ({
  screen: 'start', camera: 'off', cameraError: '', calibrating: false, calibStep: 0, faceTracked: false, handCount: 0,
  mode: 'realistic', tool: 'explore', attach: 'free', grabbing: 0,
  opacity: { ...FULL_OPACITY }, hidden: [], isolated: null, selected: null, explode: 0, brainOut: false,
  slice: { ...defaultSlice }, labels: false, frozen: false, presentation: false, radial: false, modal: null,
  message: '', feedback: null, cameraNote: '', workstation: false, brainRef: false, loading: null, loadError: '',
  quiz: { active: false, order: [], index: 0, score: 0, attempts: 0, answered: null }, tour: null,
  settings: typeof localStorage === 'undefined' ? defaultSettings : loadSettings(),
});

let state = initialState();
const listeners = new Set<() => void>();
export const getState = () => state;
export function setState(patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)) {
  const p = typeof patch === 'function' ? patch(state) : patch;
  if (Object.entries(p).every(([k, v]) => state[k as keyof AppState] === v)) return;
  state = { ...state, ...p };
  if (p.settings) try { localStorage.setItem('neurolens.settings', JSON.stringify(state.settings)); } catch { /* private mode */ }
  listeners.forEach((l) => l());
}
export const useApp = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), getState);

/** Human-readable interaction state for the status bar and tests. */
export function interactionState(s: AppState): string {
  if (s.loadError || s.camera === 'error') return 'ERROR_RECOVERY';
  if (s.screen === 'start') return 'BOOT';
  if (s.camera === 'requesting' || s.camera === 'loading') return 'CAMERA_PERMISSION';
  if (s.calibrating) return 'CALIBRATION';
  if (s.attach === 'armed') return 'DETACH_ARMED';
  if (s.attach === 'returning') return 'REATTACHING';
  if (s.grabbing === 2) return 'TWO_HAND_MANIPULATION';
  if (s.grabbing === 1) return 'ONE_HAND_GRAB';
  if (s.quiz.active) return 'QUIZ';
  if (s.tour !== null) return 'GUIDED_LEARNING';
  if (s.camera === 'live' && s.attach === 'attached' && !s.faceTracked) return 'TRACKING_LOST';
  if (s.frozen) return 'PAUSED';
  if (s.slice.on && s.tool === 'slice') return 'SLICE_CONTROL';
  if (s.tool === 'opacity') return 'TRANSPARENCY_CONTROL';
  if (s.tool === 'explode') return 'EXPLODED_VIEW';
  if (s.tool === 'magnifier') return 'MAGNIFIER';
  if (s.selected) return 'ANATOMY_SELECTION';
  return s.attach === 'attached' ? 'HEAD_ATTACHED' : 'FREE_OBJECT';
}
