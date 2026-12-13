#!/usr/bin/env bash
# Rebuild the game's 3D models with Blender (the `bpy` Python package) and
# compress them for the web. Usage: BLENDER_PY=/path/to/python-with-bpy ./build.sh
set -euo pipefail
cd "$(dirname "$0")"
PY="${BLENDER_PY:-python3}"
"$PY" build_worm.py
"$PY" build_rider.py
for name in worm rider; do
  npx -y @gltf-transform/cli@4.5.1 optimize "build/$name.raw.glb" "../../public/models/$name.glb" \
    --compress meshopt --texture-compress webp --texture-size 512 \
    --simplify false --join false --instance false --flatten false --palette false
done
ls -la ../../public/models
