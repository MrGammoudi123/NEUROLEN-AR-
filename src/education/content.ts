import type { LayerKey, Mode } from '../app/store';

export interface Question { prompt: string; accept: string[]; explain: string; reveal: 'skull' | 'brain' | 'deep' }

export const QUESTIONS: Question[] = [
  { prompt: 'Identify the frontal bone.', accept: ['frontal'], explain: 'It forms the forehead and the roofs of the orbits.', reveal: 'skull' },
  { prompt: 'Identify the mandible.', accept: ['mandible'], explain: 'The lower jaw is the only freely movable bone of the skull apart from the ear ossicles.', reveal: 'skull' },
  { prompt: 'Find the occipital bone.', accept: ['occipital'], explain: 'It forms the back and base of the skull around the foramen magnum.', reveal: 'skull' },
  { prompt: "Select the patient's left parietal bone.", accept: ['parietal_l'], explain: "Laterality is always the patient's own left, not the viewer's.", reveal: 'skull' },
  { prompt: "Select the patient's right temporal bone.", accept: ['temporal_r'], explain: 'The temporal bone houses the structures of hearing and balance.', reveal: 'skull' },
  { prompt: 'Find a zygomatic (cheek) bone.', accept: ['zygomatic_l', 'zygomatic_r'], explain: 'The zygomatic bone forms the prominence of the cheek and part of the orbit.', reveal: 'skull' },
  { prompt: 'Find a maxilla.', accept: ['maxilla_l', 'maxilla_r'], explain: 'The paired maxillae carry the upper teeth.', reveal: 'skull' },
  { prompt: 'Locate the cerebellum.', accept: ['cerebellum_l', 'cerebellum_r'], explain: 'It sits below the occipital lobes, behind the brainstem.', reveal: 'brain' },
  { prompt: "Select the patient's left temporal lobe.", accept: ['lobe_temporal_l'], explain: 'The temporal lobe lies below the lateral sulcus.', reveal: 'brain' },
  { prompt: "Select the patient's right frontal lobe.", accept: ['lobe_frontal_r', 'orbital_r'], explain: 'The frontal lobe extends back to the central sulcus.', reveal: 'brain' },
  { prompt: 'Find a parietal lobe.', accept: ['lobe_parietal_l', 'lobe_parietal_r'], explain: 'It lies behind the central sulcus, above the temporal lobe.', reveal: 'brain' },
  { prompt: 'Find an occipital lobe.', accept: ['lobe_occipital_l', 'lobe_occipital_r'], explain: 'The most posterior lobe, containing primary visual cortex.', reveal: 'brain' },
  { prompt: 'Locate the brainstem (any of its three parts).', accept: ['midbrain', 'pons', 'medulla'], explain: 'Midbrain, pons and medulla together make up the brainstem.', reveal: 'brain' },
  { prompt: 'Identify the pons.', accept: ['pons'], explain: 'The pons is the bulge between midbrain and medulla.', reveal: 'brain' },
  { prompt: 'Find the corpus callosum.', accept: ['callosum'], explain: 'This band of white matter links the two hemispheres.', reveal: 'deep' },
  { prompt: 'Find a thalamus.', accept: ['thalamus_l', 'thalamus_r'], explain: 'The thalami sit on either side of the third ventricle.', reveal: 'deep' },
  { prompt: 'Find a lateral ventricle.', accept: ['ventricle_l', 'ventricle_r'], explain: 'Ventricles are cavities that contain cerebrospinal fluid.', reveal: 'deep' },
  { prompt: 'Find a hippocampus.', accept: ['hippocampus_l', 'hippocampus_r'], explain: 'It curves along the floor of the temporal horn and supports memory formation.', reveal: 'deep' },
];

export const checkAnswer = (q: Question, id: string) => q.accept.includes(id);

export function shuffledOrder(n: number, rand = Math.random): number[] {
  const a = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export interface Preset { opacity: Partial<Record<LayerKey, number>>; mode?: Mode }
const none = { skull: 0, mandible: 0, teeth: 0, cortex: 0, cerebellum: 0, brainstem: 0, white: 0, deep: 0, ventricle: 0, skin: 0 };
export const PRESETS: Record<string, Preset> = {
  'Complete skull': { opacity: { ...none, skull: 1, mandible: 1, teeth: 1 } },
  'Skull + brain': { opacity: { ...none, skull: 0.35, mandible: 0.6, teeth: 1, cortex: 1, cerebellum: 1, brainstem: 1 } },
  'Transparent skull': { opacity: { ...none, skull: 0.14, mandible: 0.2, teeth: 0.5, cortex: 1, cerebellum: 1, brainstem: 1 } },
  'Brain only': { opacity: { ...none, cortex: 1, cerebellum: 1, brainstem: 1 } },
  'Internal anatomy': { opacity: { ...none, skull: 0.07, cortex: 0.1, brainstem: 1, cerebellum: 0.25, white: 0.08, deep: 1, ventricle: 1 } },
  'Head + skin': { opacity: { ...none, skull: 1, mandible: 1, teeth: 1, skin: 0.28 } },
};

export interface TourStep { title: string; text: string; select: string; preset: string; yaw: number; pitch: number }
export const TOUR: TourStep[] = [
  { title: 'The cranial vault', text: 'Start at the front. The frontal bone meets the two parietal bones at the coronal suture.', select: 'frontal', preset: 'Complete skull', yaw: 0, pitch: 0.25 },
  { title: 'Side of the skull', text: "The patient's left temporal bone, with the zygomatic arch running forward to the cheek.", select: 'temporal_l', preset: 'Complete skull', yaw: -1.45, pitch: 0 },
  { title: 'The jaw', text: 'The mandible articulates with both temporal bones.', select: 'mandible', preset: 'Complete skull', yaw: -0.6, pitch: 0 },
  { title: 'Inside the vault', text: 'With the bone made transparent, the frontal lobe fills the front of the cranium.', select: 'lobe_frontal_l', preset: 'Transparent skull', yaw: -1.2, pitch: 0 },
  { title: 'Temporal lobe', text: 'Below the lateral sulcus. It participates in hearing, language comprehension and recognition.', select: 'lobe_temporal_l', preset: 'Brain only', yaw: -1.5, pitch: 0 },
  { title: 'Cerebellum', text: 'Tucked beneath the occipital lobes, it calibrates movement and balance.', select: 'cerebellum_l', preset: 'Brain only', yaw: 3.14, pitch: -0.2 },
  { title: 'Brainstem', text: 'The pons is the prominent middle segment, between midbrain and medulla.', select: 'pons', preset: 'Internal anatomy', yaw: -1.5, pitch: 0 },
  { title: 'Deep connections', text: 'The corpus callosum arches over the ventricles and thalami, linking the hemispheres.', select: 'callosum', preset: 'Internal anatomy', yaw: -1.2, pitch: 0.2 },
];

export const GESTURES: [string, string, string][] = [
  ['Point', 'Extend the index finger', 'Moves the cursor. Hover a button until its ring fills to press it.'],
  ['Pinch', 'Thumb meets index finger', 'Click a button or select a structure (short pinch).'],
  ['Pinch and drag', 'Hold the pinch and move', 'Moves a detached model, a slider, the Turn tool or the slice plane.'],
  ['Two-hand pinch', 'Pinch with both hands', 'On an attached skull, pinch at both sides then pull to detach. When free: move, resize, tilt.'],
  ['Hands apart / together', 'During two-hand pinch', 'Resizes relative to the starting distance.'],
  ['Turn like a wheel', 'During two-hand pinch', 'Rolls the model. Bringing one hand closer turns it.'],
  ['Return the brain', 'Pinch the extracted brain, drag it onto the skull, let go', 'Puts the brain back.'],
  ['Tip both hands', 'Fingers forward or back during two-hand pinch', 'Tilts the model up or down.'],
  ['Open palm (hold)', 'Fingers spread, hold still', 'Opens the radial tool menu.'],
  ['Flat hand', 'Fingers together, Slice tool', 'Raise or lower to move the plane; tilt to steer the oblique plane. Short pinch locks.'],
  ['Fist (hold)', 'Turn or Slice tool', 'Freezes the model, or locks the slice plane.'],
  ['Two fists (hold 1.5 s)', 'Both hands closed', 'Resets the scene to its default state.'],
  ['On-screen feedback', 'Watch the label by each hand and the banner', 'Shows the recognised pose, when a grab is armed or accepted, and why it was rejected.'],
  ['Fingers in front', 'Hold a hand between camera and model', 'Your fingers cover the model (depth is estimated; correct it in Settings).'],
];
