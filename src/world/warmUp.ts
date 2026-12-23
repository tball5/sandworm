import type * as THREE from 'three'
import type { PostEffects } from './postEffects'

/**
 * Draws one frame with everything showing, hidden things included, so every shader is
 * built and every mesh and texture uploaded before it's needed in play. The caller draws
 * the real frame over it straight after, so nobody sees it.
 */
export function warmUp(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  postEffects: PostEffects | null
) {
  const hidden: THREE.Object3D[] = []
  const culled: THREE.Object3D[] = []
  scene.traverse((obj) => {
    if (!obj.visible) hidden.push(obj)
    if (obj.frustumCulled) culled.push(obj)
  })
  for (const obj of hidden) obj.visible = true
  for (const obj of culled) obj.frustumCulled = false
  if (postEffects) {
    postEffects.render()
    // Slow computers drop the effects mid-game, and drawing straight to the screen needs its
    // own set of shaders. Built in the background where the browser can.
    void renderer.compileAsync(scene, camera)
  } else {
    renderer.render(scene, camera)
  }
  for (const obj of hidden) obj.visible = false
  for (const obj of culled) obj.frustumCulled = true
}
