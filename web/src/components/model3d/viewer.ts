/**
 * One model drawn with three.js, with `wowlab ui`'s lighting and controls
 * (M27-08): a sky light and one sun, framed from the front, turned by
 * dragging and zoomed by the wheel or a pinch, no panning, drawn only when
 * something changes. `ModelViewer` loads this module, and three with it, once
 * the page has loaded, so picking a file asks the site for nothing.
 */

import {
  Box3,
  DirectionalLight,
  HemisphereLight,
  LoadingManager,
  Mesh,
  PerspectiveCamera,
  Scene,
  Texture,
  Vector3,
  WebGLRenderer,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

import { baseName, checkGlb, type Model } from "./files";

const FIELD_OF_VIEW = 35;

export type Shown =
  | { ok: true; texturesFailed: number; dispose: () => void }
  | { ok: false; why: string };

/** Frees a scene's geometry, materials, textures and decoded pictures. */
function freeScene(scene: Scene): void {
  scene.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    const mesh = node as Mesh;
    mesh.geometry.dispose();
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      for (const value of Object.values(material)) {
        if (!(value instanceof Texture)) continue;
        if (typeof ImageBitmap !== "undefined" && value.image instanceof ImageBitmap) value.image.close();
        value.dispose();
      }
      material.dispose();
    }
  });
}

/**
 * Draws `model` into `box`, replacing what was there. `current` says whether
 * this model is still the one wanted once its bytes are read.
 */
export async function show(box: HTMLElement, model: Model, current: () => boolean): Promise<Shown> {
  let bytes: ArrayBuffer;
  try {
    bytes = await model.glb.arrayBuffer();
  } catch {
    return { ok: false, why: "This file could not be read. Pick it again." };
  }
  const check = checkGlb(bytes, model.pngs);
  if (!check.ok) return check;

  // A model's own references go to the picked files and nowhere else.
  const urls = new Map<string, string>();
  let texturesFailed = 0;
  const manager = new LoadingManager();
  manager.setURLModifier((url) => {
    if (url.startsWith("blob:") || url.startsWith("data:")) return url;
    const name = baseName(url);
    const file = model.pngs.get(name);
    if (!file) return "blob:not-picked";
    const made = urls.get(name) ?? URL.createObjectURL(file);
    urls.set(name, made);
    return made;
  });
  manager.onError = () => {
    texturesFailed += 1;
  };

  let gltf;
  try {
    gltf = await new GLTFLoader(manager).parseAsync(bytes, "");
  } catch (error) {
    const said = error instanceof Error ? error.message : "";
    return { ok: false, why: `This model cannot be read${said ? `: ${said.slice(0, 200)}` : "."}` };
  } finally {
    for (const url of urls.values()) URL.revokeObjectURL(url);
  }

  const scene = new Scene();
  scene.add(gltf.scene);
  if (!current()) {
    freeScene(scene);
    return { ok: false, why: "" };
  }
  const bounds = new Box3().setFromObject(gltf.scene);
  if (bounds.isEmpty()) {
    freeScene(scene);
    return { ok: false, why: "This model has nothing to draw." };
  }
  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({ antialias: true, alpha: true });
  } catch {
    freeScene(scene);
    return { ok: false, why: "This browser cannot draw 3D here." };
  }
  const canvas = renderer.domElement;
  scene.add(new HemisphereLight("white", "#404040", 2.5));
  const sun = new DirectionalLight("white", 2);
  sun.position.set(1, 2, 3);
  scene.add(sun);
  // Framed from the front (glTF's +Z), the whole model in view.
  const centre = bounds.getCenter(new Vector3());
  const radius = Math.max(bounds.getSize(new Vector3()).length() / 2, 1e-3);
  const distance = radius / Math.sin(((FIELD_OF_VIEW / 2) * Math.PI) / 180);
  const camera = new PerspectiveCamera(FIELD_OF_VIEW, 1, distance / 100, distance * 100);
  camera.position.set(centre.x, centre.y, centre.z + distance);
  const controls = new OrbitControls(camera, canvas);
  controls.target.copy(centre);
  controls.enablePan = false;
  controls.minDistance = distance / 4;
  controls.maxDistance = distance * 4;
  const draw = () => {
    renderer.render(scene, camera);
  };
  const resize = new ResizeObserver(() => {
    const width = Math.max(box.clientWidth, 1);
    const height = Math.max(box.clientHeight, 1);
    renderer.setPixelRatio(window.devicePixelRatio || 1);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    draw();
  });
  box.replaceChildren(canvas);
  controls.addEventListener("change", draw);
  controls.update();
  resize.observe(box);

  return {
    ok: true,
    texturesFailed,
    dispose: () => {
      resize.disconnect();
      controls.dispose();
      freeScene(scene);
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
