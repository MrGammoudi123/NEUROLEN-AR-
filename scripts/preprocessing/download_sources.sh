#!/usr/bin/env bash
# Fetch the raw source data (about 265 MB). Not redistributed in the project ZIP.
set -euo pipefail
OUT="${1:-/tmp/src}"
mkdir -p "$OUT" && cd "$OUT"
B=https://dbarchive.biosciencedbc.jp/data/bodyparts3d/LATEST
for f in isa_element_parts.txt partof_element_parts.txt isa_BP3D_4.0_obj_99.zip partof_BP3D_4.0_obj_99.zip; do
  curl -fsSL -O "$B/$f"
done
curl -fsSL -O http://www.bic.mni.mcgill.ca/~vfonov/icbm/2009/mni_icbm152_nlin_sym_09c_nifti.zip
curl -fsSL -o canonical_face_model.obj https://raw.githubusercontent.com/google-ai-edge/mediapipe/master/mediapipe/modules/face_geometry/data/canonical_face_model.obj
unzip -q -o isa_BP3D_4.0_obj_99.zip -d isa
unzip -q -o partof_BP3D_4.0_obj_99.zip -d partof
unzip -q -o mni_icbm152_nlin_sym_09c_nifti.zip -d mni
