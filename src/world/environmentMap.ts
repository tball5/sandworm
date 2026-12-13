import * as THREE from 'three'
import { SUN_DIR, WORLD_COLORS } from './constants'

/**
 * A soft desert environment map (sky dome, warm sand below, bright sun) for
 * image-based lighting on the PBR models, so they sit in the same light as the
 * dunes. Built once on the GPU from a tiny scene: no download.
 */
export function createDesertEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const scene = new THREE.Scene()
  const geo = new THREE.SphereGeometry(10, 48, 24)
  const pos = geo.getAttribute('position')
  const colors = new Float32Array(pos.count * 3)
  const zenith = WORLD_COLORS.skyZenith.clone()
  const horizon = WORLD_COLORS.skyHorizon.clone()
  const ground = WORLD_COLORS.sandLit.clone().multiplyScalar(0.55)
  const c = new THREE.Color()
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 10
    if (y >= 0) c.copy(horizon).lerp(zenith, Math.pow(y, 0.6))
    else c.copy(horizon).lerp(ground, Math.min(1, -y * 4))
    c.toArray(colors, i * 3)
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  const dome = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide }))
  scene.add(dome)
  const sunGeo = new THREE.SphereGeometry(0.7, 16, 8)
  const sunMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 7.6, 5.4) })
  const sun = new THREE.Mesh(sunGeo, sunMat)
  sun.position.copy(SUN_DIR).multiplyScalar(9)
  scene.add(sun)

  const pmrem = new THREE.PMREMGenerator(renderer)
  const texture = pmrem.fromScene(scene, 0.03).texture
  pmrem.dispose()
  geo.dispose()
  sunGeo.dispose()
  ;(dome.material as THREE.Material).dispose()
  sunMat.dispose()
  return texture
}
