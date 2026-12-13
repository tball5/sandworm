import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'

/**
 * Blender-built models (see tools/blender). Each named mesh in a .glb becomes a
 * part: geometry in the frame the game code expects, plus its material.
 *
 * The files are mesh-optimised and quantised, so the dequantisation transform
 * lives on each glTF node. It's baked into float geometry here, so callers can
 * instance and scale parts freely.
 */
export interface ModelPart {
  geometry: THREE.BufferGeometry
  material: THREE.MeshStandardMaterial
}

export type ModelLibrary = Map<string, ModelPart>

export interface ModelFile {
  /** Static meshes by name, with float geometry ready to instance */
  parts: ModelLibrary
  /** The whole scene (for skinned meshes: clone it with SkeletonUtils) */
  scene: THREE.Group
}

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)

function toFloat(attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): THREE.BufferAttribute {
  const out = new Float32Array(attr.count * attr.itemSize)
  for (let i = 0; i < attr.count; i++) {
    for (let k = 0; k < attr.itemSize; k++) out[i * attr.itemSize + k] = attr.getComponent(i, k)
  }
  return new THREE.BufferAttribute(out, attr.itemSize)
}

/** Copy of a geometry with float positions/normals (so it can be transformed). */
export function bakeAttributes(source: THREE.BufferGeometry): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry()
  geometry.setIndex(source.index)
  for (const [name, attr] of Object.entries(source.attributes)) {
    geometry.setAttribute(name, name === 'position' || name === 'normal' ? toFloat(attr) : attr)
  }
  return geometry
}

export function bakePart(mesh: THREE.Mesh): ModelPart {
  mesh.updateWorldMatrix(true, false)
  const geometry = bakeAttributes(mesh.geometry)
  geometry.applyMatrix4(mesh.matrixWorld)
  geometry.computeBoundingSphere()
  const material = mesh.material as THREE.MeshStandardMaterial
  return { geometry, material }
}

export async function loadModelFile(url: string): Promise<ModelFile> {
  const gltf = await loader.loadAsync(url)
  const parts: ModelLibrary = new Map()
  gltf.scene.updateMatrixWorld(true)
  gltf.scene.traverse((obj) => {
    if (obj instanceof THREE.Mesh && !(obj instanceof THREE.SkinnedMesh)) parts.set(obj.name, bakePart(obj))
  })
  return { parts, scene: gltf.scene }
}

const cache = new Map<string, Promise<ModelFile>>()

/** Load (once) a model file from public/models. */
export function loadModels(name: 'worm' | 'rider'): Promise<ModelFile> {
  let p = cache.get(name)
  if (!p) {
    p = loadModelFile(`${import.meta.env.BASE_URL}models/${name}.glb`)
    cache.set(name, p)
  }
  return p
}
