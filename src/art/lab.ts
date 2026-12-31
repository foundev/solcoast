import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { createCityBlueprint } from '../world/cityData';
import { SkySystem } from '../world/sky';
import { createCity } from './city';

/** Test page: the whole city without the game, to look at the art from anywhere. */
const canvas = document.querySelector('canvas')!;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setSize(1280, 720, false);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.1;
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(55, 1280 / 720, 0.25, 1400), focus = new THREE.Vector3();
const sky = new SkySystem(scene, renderer), start = performance.now();
const city = await createCity(scene, createCityBlueprint(), async () => { await new Promise((r) => setTimeout(r)); });
city.applyGraphicsOptions({ oceanQuality: 'ultra', shadows: 'high', reflections: 'full', buildingScale: 1, buildingDetailDist: 148, propScale: 1, palmTrees: true, streetProps: true, fountainsAndBirds: true });
let corners = 0, bytes = 0;
scene.traverse((o) => { if (o instanceof THREE.Mesh) for (const a of Object.values((o.geometry as THREE.BufferGeometry).attributes)) { bytes += a.array.byteLength; if (a.itemSize && a === o.geometry.attributes.position) corners += a.count; } });
console.log(`city: ${Math.round(performance.now() - start)} ms, ${Math.round(corners / 3000)}k triangles, ${Math.round(bytes / 1e6)} MB`);

(window as unknown as Record<string, unknown>).__solcoastInspect = {
  setView(cx: number, cy: number, cz: number, tx: number, ty: number, tz: number, hour: number) {
    camera.position.set(cx, cy, cz);
    camera.lookAt(tx, ty, tz);
    sky.update(hour, 3, focus.set(cx + (tx - cx) * Math.min(1, 40 / Math.hypot(tx - cx, tz - cz)), 0, cz + (tz - cz) * Math.min(1, 40 / Math.hypot(tx - cx, tz - cz))));
    city.update(3, cx, cz);
    renderer.render(scene, camera);
    return { drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
  },
};

const slider = document.querySelector<HTMLInputElement>('#hour');
if (slider && !navigator.webdriver) {
  const controls = new OrbitControls(camera, canvas);
  camera.position.set(147, 5, 52);
  controls.target.set(118, 6, 10);
  controls.maxPolarAngle = Math.PI * 0.52;
  const size = () => { renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); };
  addEventListener('resize', size);
  size();
  renderer.setAnimationLoop((t) => { controls.update(); sky.update(+slider.value, t / 1000, focus.set(controls.target.x, 0, controls.target.z)); city.update(t / 1000, camera.position.x, camera.position.z); renderer.render(scene, camera); });
}
