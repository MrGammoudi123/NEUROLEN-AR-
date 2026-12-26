# Anatomical data and licensing report

Machine-readable form with per-file SHA-256: `public/data/asset-manifest.json`. Download date: 2026-12-26 (sandbox clock).

## 1. BodyParts3D 4.0 (all specimen geometry and the specimen label volume)

| Field | Value |
| --- | --- |
| Creator | The Database Center for Life Science (DBCLS), Japan |
| Source | https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html (`isa_BP3D_4.0_obj_99.zip`, `partof_BP3D_4.0_obj_99.zip`) |
| Licence | CC BY 4.0. https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html (page dated 2025-02-27) |
| Attribution | "BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International" |
| Redistribution | Permitted, including adaptations, with attribution |
| Structures | Cranial and facial bones, mandible, 28 teeth (upper/lower groups), lobes, insula, limbic cortex, cerebellum, midbrain, pons, medulla, corpus callosum, thalamus, hippocampus, amygdala, caudate, putamen, pallidus, hypothalamus, pituitary, orbital gyri (V2), optic chiasm (V2), mammillary bodies (V2), ventricles, white matter, skin |

**Licence history note.** OBJ files point to the licence page above. Older mirrors (for example the GitHub STL mirror, based on version 3.0) cite CC BY-SA 2.1 Japan. This project uses version 4.0 from the official archive, whose current licence is CC BY 4.0. If your use is sensitive to ShareAlike, confirm with DBCLS.

**Modifications:** LPS → RAS → model frame (X = patient left, Y = superior, Z = anterior, origin RAS (0, 100, 1540)); elements grouped by FMA concept (element IDs are shown in each info card); hippocampus removed from the limbic-lobe group and temporal duplicates resolved; skin cropped above z = 1405 mm; decimated (high and lite levels); vertex ambient occlusion baked; meshopt compression with 14-bit positions; voxelised to a 1 mm NIfTI label map (later structures override earlier: cortex, cerebellum, white matter, brainstem, deep, ventricles, bone, mandible, teeth).

**V2 correction.** V1 stated that the source had no orbital gyri, leaving the underside of the frontal lobes open. That was wrong: `orbital gyrus` (FMA256194, FJ1793/FJ1794) is in the archive but not under the lobe concepts the pipeline queried. It is now included, with the optic chiasm (FJ1771/FJ1818) and mammillary bodies (FJ1768/FJ1815), by `scripts/preprocessing/add_missing_parts.mjs` (source meshes in `scripts/preprocessing/extra/`, CC BY 4.0). Their voxels only fill previously empty label voxels; their baked occlusion is a simpler approximation than the other structures'.

**Still not shown:** a separately labelled gyrus rectus (no such concept found in the element lists), third molars, ear ossicles, hyoid, vascular and most cranial-nerve detail.

## 2. MNI ICBM152 2009c nonlinear symmetric (reference MRI viewer only)

| Field | Value |
| --- | --- |
| Creator | McConnell Brain Imaging Centre, Montreal Neurological Institute, McGill University |
| Source | http://www.bic.mni.mcgill.ca/~vfonov/icbm/2009/mni_icbm152_nlin_sym_09c_nifti.zip (described at https://nist.mni.mcgill.ca/icbm-152-nonlinear-atlases-2009/) |
| Licence | Permissive MNI notice, reproduced in `public/licenses/MNI_ICBM152_COPYING.txt` |
| Attribution | Copyright (C) 1993–2004 Louis Collins, McConnell Brain Imaging Centre, MNI, McGill University. Fonov et al., NeuroImage 54 (2011) |
| Files used | T1w, T2w, brain mask, CSF/GM/WM probability maps |
| Modifications | T1/T2 rescaled to 8 bit (99.7th percentile of brain = 235); tissue argmax map; marching-cubes surface of GM+WM probability, decimated; gzip. Affines unchanged |

## 3. MediaPipe models and runtime

Face Landmarker and Hand Landmarker (`float16/1`) from `storage.googleapis.com/mediapipe-models`, WASM from `@mediapipe/tasks-vision` 1.5.0, canonical face model (registration only) from the MediaPipe repository. Apache-2.0. Unmodified.

Tracking files are committed to the repository (V1 omitted them). SHA-256 values are pinned in `src/tracking/assets.ts`.

## Evaluated and not used
- **Z-Anatomy**: derivative of BodyParts3D with ShareAlike terms. Not integrated in V2 (ShareAlike obligations, and it needs a Blender conversion pipeline that was not available). It remains the most promising route to finer skull detail.
- **CerebrA**: not needed; redistribution terms were not verified, so nothing from it is included.
- **BrainWeb**: simulated MRI; a real population template was preferable.

## Spatial integrity
The 3D specimen and the MNI volumes are **different, unregistered spaces**. They are never overlaid on one another. The 3D cut surfaces use a label volume generated from the specimen meshes themselves, so they are co-registered by construction. The MRI viewer's 3D surface is derived from the MNI volume with the same affine.

## Reproduce
```bash
pip install numpy scipy nibabel scikit-image trimesh fast-simplification
bash scripts/preprocessing/download_sources.sh /tmp/src
python3 scripts/preprocessing/build_assets.py /tmp/src
node scripts/optimization/compress_models.mjs
node scripts/preprocessing/add_missing_parts.mjs
node scripts/validation/write_manifest.mjs
node scripts/optimization/offline_manifest.mjs
```

## Educational text
Short summaries written for this project, consistent with OpenStax *Anatomy and Physiology 2e* (chapters 7 and 13). They have not been reviewed by a clinical anatomist.
