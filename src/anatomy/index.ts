import data from './structures.json';
import type { LayerKey } from '../app/store';

export interface Structure {
  id: string; name: string; latin: string; group: string; side: string; parent: string; color: string;
  label: number; description: string; source: string; centroid: number[]; min: number[]; max: number[]; voxels: number;
}

export const STRUCTURES = data.structures as Structure[];
export const BY_ID = new Map(STRUCTURES.map((s) => [s.id, s]));
export const BY_LABEL = new Map(STRUCTURES.filter((s) => s.label).map((s) => [s.label, s]));
export const FACE_FIT = data.faceFit;

export const layerOf = (group: string): LayerKey => (group === 'bone' ? 'skull' : (group as LayerKey));

export const LAYERS: { key: LayerKey; name: string }[] = [
  { key: 'skull', name: 'Skull' }, { key: 'mandible', name: 'Mandible' }, { key: 'teeth', name: 'Teeth' },
  { key: 'cortex', name: 'Cerebral cortex' }, { key: 'cerebellum', name: 'Cerebellum' }, { key: 'brainstem', name: 'Brainstem' },
  { key: 'white', name: 'White matter' }, { key: 'deep', name: 'Deep structures' }, { key: 'ventricle', name: 'Ventricles' },
  { key: 'skin', name: 'Skin (specimen)' },
];

/** Atlas mode colours by lobe (both hemispheres share a hue; right side is lighter). */
export const REFERENCES = [
  { name: 'BodyParts3D: 3D structure database for anatomical concepts (Mitsuhashi et al., 2009)', url: 'https://doi.org/10.1093/nar/gkn613' },
  { name: 'MNI ICBM152 2009c nonlinear symmetric template (Fonov et al., 2011)', url: 'https://doi.org/10.1016/j.neuroimage.2010.07.033' },
  { name: 'OpenStax Anatomy & Physiology 2e, ch. 7 (skull) and ch. 13 (nervous system)', url: 'https://openstax.org/details/books/anatomy-and-physiology-2e' },
];
