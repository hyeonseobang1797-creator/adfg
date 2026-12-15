import * as THREE from 'three';
import { World, makeSkyMesh, makeMotes, U } from './world.js';
import { buildCar, EYE } from './car.js';
import { Vehicle, Audio } from './vehicle.js';
import { Post } from './post.js';
import { roadX, roadDX, roadDist } from './terrain.js';

const params = new URLSearchParams(location.search);
const QUALITY = params.get('q') || 'high';

/* ------------------------------------------------------------ renderer */
const canvas = document.getElementById('c');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', alpha: false, preserveDrawingBuffer: params.has('shot') });
} catch (err) {
  document.getElementById('go').remove();
  document.getElementById('keys').textContent = 'This game needs a browser with WebGL 2 (Chrome, Edge, Firefox or Safari 15+) and hardware acceleration enabled.';
  throw err;
}
renderer.setPixelRatio(1);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.NoToneMapping;       // tone mapping (ACES) is done in the post shader
renderer.autoClear = false;
renderer.setClearColor(0x000000, 1);

const FOV = 75;
const camera = new THREE.PerspectiveCamera(FOV, 16 / 9, 0.05, 3000);
const scene = new THREE.Scene();
const post = new Post(renderer);

/* ------------------------------------------------------------ sun (low, golden hour, on the left) */
const SUN_AZ = 19 * Math.PI / 180, SUN_EL = 19 * Math.PI / 180;
const sunDir = new THREE.Vector3(-Math.sin(SUN_AZ) * Math.cos(SUN_EL), Math.sin(SUN_EL), -Math.cos(SUN_AZ) * Math.cos(SUN_EL)).normalize();

function sunTransmittance(sun) {
  const Re = 6371000, Ra = 6471000, Hr = 8000, Hm = 1200, o = [0, Re + 200, 0];
  const b = o[1] * sun.y, c = o[1] * o[1] - Ra * Ra, h = Math.sqrt(b * b - c), t = -b + h, sl = t / 32;
  let odR = 0, odM = 0;
  for (let i = 0; i < 32; i++) {
    const s = sl * (i + 0.5), qx = sun.x * s, qy = o[1] + sun.y * s, qz = sun.z * s;
    const hh = Math.hypot(qx, qy, qz) - Re; odR += Math.exp(-hh / Hr) * sl; odM += Math.exp(-hh / Hm) * sl;
  }
  const bR = [5.8e-6, 13.5e-6, 33.1e-6], bM = 21e-6;
  return new THREE.Vector3(...bR.map((k) => Math.exp(-(k * odR + 1.1 * bM * odM))));
}
const sunT = sunTransmittance(sunDir);
const SUN_INTENSITY = 45.0;
const sunColor = new THREE.Color(sunT.x, sunT.y, sunT.z);
const sun = new THREE.DirectionalLight(sunColor, SUN_INTENSITY);
sun.castShadow = true;
const SM = QUALITY === 'low' ? 2048 : 4096;
sun.shadow.mapSize.set(SM, SM);
Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 28, bottom: -28, near: 1, far: 700 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05; sun.shadow.radius = 2.5;
sun.shadow.camera.updateProjectionMatrix();
scene.add(sun, sun.target);
U.uSunCol.value.set(sunT.x, sunT.y, sunT.z).multiplyScalar(2.2);

/* ------------------------------------------------------------ sky + image-based lighting */
const sky = makeSkyMesh(sunDir, { uTime: U.uTime }); scene.add(sky);
{
  const envScene = new THREE.Scene(); envScene.add(makeSkyMesh(sunDir, { env: true }));
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(envScene, 0, 0.1, 100).texture;
  scene.environmentIntensity = 0.4;
  pm.dispose();
}

/* ------------------------------------------------------------ world, car */
const world = new World(scene, sunDir);
const car = buildCar();
scene.add(car.group);
const dustIn = makeMotes({ count: 260, cabin: true });
car.group.add(dustIn);
const dustOut = makeMotes({ count: 700, cabin: false });
dustOut.material.uniforms.uSunL.value = U.uSunView.value;
scene.add(dustOut);

const veh = new Vehicle();
veh.reset(0);
world.terrain.update(veh.x, veh.z, true);
world.rebuildTrees(veh.x, veh.z); world.rebuildGrass(veh.x, veh.z); world.rebuildProps(veh.x, veh.z);
veh.trees = world.trees;
const audio = new Audio();

/* ------------------------------------------------------------ input */
const keys = new Set();
let started = false, paused = false;
addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  if (!started) return;
  if (e.code === 'KeyC') cfg.letterbox = !cfg.letterbox;
  if (e.code === 'KeyM') audio.toggle();
  if (e.code === 'KeyH') document.getElementById('hud').classList.toggle('off');
  if (e.code === 'KeyR') { veh.reset(veh.z); veh.u = 0; }
  if (e.code === 'KeyP') paused = !paused;
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
let look = { yaw: 0, pitch: 0, ty: 0, tp: 0, drag: false, lx: 0, ly: 0 };
canvas.addEventListener('pointerdown', (e) => { look.drag = true; look.lx = e.clientX; look.ly = e.clientY; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointerup', () => { look.drag = false; look.ty = look.tp = 0; });
canvas.addEventListener('pointermove', (e) => {
  if (!look.drag) return;
  look.ty = Math.max(-1.4, Math.min(1.4, look.ty - (e.clientX - look.lx) * 0.004));
  look.tp = Math.max(-0.45, Math.min(0.5, look.tp - (e.clientY - look.ly) * 0.003));
  look.lx = e.clientX; look.ly = e.clientY;
});

/* ------------------------------------------------------------ config */
const cfg = { letterbox: false, exposure: 0.52, fogDensity: 0.0022, fogGain: 1.0, rays: 0.55, streak: 0.45, bloom: 0.8, grain: 0.045, ca: 0.0028, aperture: 3.2 };
let scale = QUALITY === 'low' ? 0.6 : 1.0;
const baseRatio = () => Math.min(window.devicePixelRatio || 1, 1.5);
function resize() {
  const w = Math.max(2, Math.floor(innerWidth * baseRatio() * scale)), h = Math.max(2, Math.floor(innerHeight * baseRatio() * scale));
  renderer.setSize(w, h, false);
  post.resize(w, h);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  const px = h / (2 * Math.tan(FOV * Math.PI / 360));
  dustIn.material.uniforms.uPx.value = px; dustOut.material.uniforms.uPx.value = px;
}
addEventListener('resize', resize); resize();

/* ------------------------------------------------------------ simulation + render */
const clock = { t: 0, fade: 0, start: -1 };
const sunLocal = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), tmpV = new THREE.Vector3(), camFwd = new THREE.Vector3();
const head = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
let focus = 28, expo = 1, frameNo = 0, avgDt = 0.016, adaptTimer = 0;
const hudSpeed = document.getElementById('spd');

function readInput() {
  const up = keys.has('KeyW') || keys.has('ArrowUp'), down = keys.has('KeyS') || keys.has('ArrowDown');
  const left = keys.has('KeyA') || keys.has('ArrowLeft'), right = keys.has('KeyD') || keys.has('ArrowRight');
  const inp = { throttle: 0, brake: 0, reverseThrottle: 0, steer: (left ? 1 : 0) - (right ? 1 : 0), handbrake: keys.has('Space') };
  if (down && veh.u > 1.0) inp.brake = 1;
  else if (down) inp.reverseThrottle = 1;
  else if (up && veh.u < -1.0) inp.brake = 1;
  else if (up) inp.throttle = 1;
  return inp;
}

function noise1(t, s) { return Math.sin(t * 1.7 + s) * 0.5 + Math.sin(t * 3.9 + s * 2.3) * 0.3 + Math.sin(t * 8.3 + s * 4.1) * 0.2; }

function step(dt) {
  clock.t += dt; U.uTime.value = clock.t;
  const inp = started ? readInput() : { throttle: 0, brake: 0.3, reverseThrottle: 0, steer: 0, handbrake: false };
  veh.update(dt, inp);

  // car transform (suspension-filtered pitch/roll)
  car.group.position.set(veh.x, veh.y, veh.z);
  car.group.rotation.set(veh.pitch.x, veh.yaw, veh.roll.x);
  car.wheelSpin.rotation.z = THREE.MathUtils.lerp(car.wheelSpin.rotation.z, veh.steer * 7.5, Math.min(1, dt * 20));
  car.group.updateMatrixWorld(true);
  car.updateArms();

  world.update(veh.x, veh.z, car.group.position);
  veh.trees = world.trees;

  // head motion: inertia + shake
  const sp = Math.abs(veh.u);
  const targetX = veh.ayL * 0.0055, targetZ = veh.axL * 0.0042, targetY = -Math.max(0, veh.axL) * 0.0006;
  const k = 90, c = 13;
  head.vx += (k * (targetX - head.x) - c * head.vx) * dt; head.x += head.vx * dt;
  head.vz += (k * (targetZ - head.z) - c * head.vz) * dt; head.z += head.vz * dt;
  head.vy += (k * (targetY - head.y) - c * head.vy) * dt; head.y += head.vy * dt;
  const sh = (0.0007 + sp * 0.00011 + veh.rough * 0.01 + veh.offroad * 0.0015 * Math.min(1, sp / 8)) * (1 + veh.hit * 8);
  const t = clock.t;
  const shx = noise1(t * 2.3, 1) * sh, shy = noise1(t * 2.9, 5) * sh * 1.3, shz = noise1(t * 1.7, 9) * sh * 0.5;

  // camera in car space
  look.yaw += (look.ty - look.yaw) * Math.min(1, dt * 8); look.pitch += (look.tp - look.pitch) * Math.min(1, dt * 8);
  const localEye = tmpV.set(EYE.x + head.x + shx, EYE.y + head.y + shy, EYE.z + head.z + shz);
  camera.position.copy(car.group.localToWorld(localEye));
  tmpQ.setFromEuler(new THREE.Euler(-0.095 + look.pitch + noise1(t * 3.1, 2) * sh * 0.9 - veh.axL * 0.0012, look.yaw + veh.steer * 0.12 + noise1(t * 2.2, 7) * sh * 0.7, noise1(t * 2.6, 3) * sh * 0.8 + head.x * 0.5, 'YXZ'));
  camera.quaternion.copy(car.group.quaternion).multiply(tmpQ);
  camera.updateMatrixWorld(true);
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();

  // light / sky follow
  sky.position.copy(camera.position);
  const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), sunDir).normalize();
  const upv = new THREE.Vector3().crossVectors(sunDir, right).normalize();
  const texel = 140 / SM;                       // snap the shadow frustum to texels: no shimmering
  const a = Math.round(car.group.position.dot(right) / texel) * texel, b = Math.round(car.group.position.dot(upv) / texel) * texel;
  const along = car.group.position.dot(sunDir);
  sun.target.position.copy(right).multiplyScalar(a).addScaledVector(upv, b).addScaledVector(sunDir, along);
  sun.position.copy(sun.target.position).addScaledVector(sunDir, 320);
  sun.target.updateMatrixWorld(); sun.updateMatrixWorld();

  U.uSunView.value.copy(sunDir).transformDirection(camera.matrixWorldInverse);
  sunLocal.copy(sunDir).applyQuaternion(tmpQ.copy(car.group.quaternion).invert());
  dustIn.material.uniforms.uSunL.value.copy(sunLocal); dustIn.material.uniforms.uSpeed.value = sp;
  dustOut.material.uniforms.uCar.value.copy(car.group.position); dustOut.material.uniforms.uGroundY.value = veh.y;

  // gauges + nav screen (throttled)
  if (frameNo % 3 === 0) {
    const gear = veh.gear === -1 ? 'R' : (sp < 0.3 && veh.throttle < 0.05 ? 0 : veh.gear);
    car.setGauges(veh.speedKmh, veh.rpm, gear, veh.fuel);
    if (frameNo % 12 === 0) {
      const min = Math.floor(clock.t / 60) % 60;
      const roadAhead = roadDX(veh.z - 40) - roadDX(veh.z);
      car.setScreen(veh.heading, '18:' + String(47 + (min % 10)).padStart(2, '0'), (veh.x - roadX(veh.z)), roadAhead * 9);
    }
  }
  if (hudSpeed) hudSpeed.textContent = Math.round(veh.speedKmh);
  audio.update(veh, clock.t);
  frameNo++;
}

const sunUv = new THREE.Vector2(), sunVec = new THREE.Vector3(), sunCol = new THREE.Vector3();
function renderFrame(dt) {
  // sun on screen?
  camera.getWorldDirection(camFwd);
  const facing = camFwd.dot(sunDir);
  sunVec.copy(camera.position).addScaledVector(sunDir, 2000).project(camera);
  sunUv.set(sunVec.x * 0.5 + 0.5, sunVec.y * 0.5 + 0.5);
  const sunVis = THREE.MathUtils.clamp(facing * 5, 0, 1);
  const cen = Math.hypot((sunUv.x - 0.5) * camera.aspect, sunUv.y - 0.5);
  const glare = sunVis * Math.exp(-cen * 2.6);
  expo += ((1 - 0.32 * glare) - expo) * Math.min(1, dt * 1.8);    // eye / sensor adaptation when the sun is in frame

  focus += (THREE.MathUtils.clamp(14 + Math.abs(veh.u) * 1.5, 14, 80) - focus) * Math.min(1, dt * 1.5);
  if (clock.start >= 0) clock.fade = Math.min(1, (performance.now() - clock.start) / 2600);
  sunCol.set(sunT.x, sunT.y, sunT.z).multiplyScalar(0.9);

  post.render(scene, camera, {
    time: clock.t, exposure: cfg.exposure * expo, fade: started ? clock.fade * clock.fade * (3 - 2 * clock.fade) : 1,
    letterbox: cfg.letterbox, sunDir, sunUv, sunVis, sunCol, groundY: veh.y, focus,
    fogDensity: cfg.fogDensity, fogGain: cfg.fogGain, rays: cfg.rays, streak: cfg.streak, bloom: cfg.bloom,
    grain: cfg.grain, ca: cfg.ca, aperture: cfg.aperture, flareThresh: 60, motion: Math.min(Math.abs(veh.u) / 38, 1) * 0.03,
  });
}

let last = performance.now();
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!paused) step(dt);
  renderFrame(dt);
  // adaptive resolution
  avgDt += (dt - avgDt) * 0.05; adaptTimer += dt;
  if (adaptTimer > 2.5 && started && !params.has('fixed')) {
    adaptTimer = 0;
    if (avgDt > 0.027 && scale > 0.5) { scale = Math.max(0.5, scale - 0.1); resize(); }
    else if (avgDt < 0.0175 && scale < 1.0) { scale = Math.min(1.0, scale + 0.05); resize(); }
  }
}

/* ------------------------------------------------------------ start */
function start() {
  if (started) return;
  started = true; audio.start();
  clock.start = performance.now(); clock.fade = 0;
  document.getElementById('intro').classList.add('gone');
  document.getElementById('hud').classList.add('on');
}
document.getElementById('go').addEventListener('click', start);
addEventListener('keydown', (e) => { if (!started && (e.code === 'Enter' || e.code === 'Space')) start(); });

window.__game = {
  sun, car, dustIn, sky, start, veh, camera, cfg, post, renderer, step, renderFrame, keys, scene, sunDir, world,
  advance(sec, dt = 1 / 60) { for (let t = 0; t < sec; t += dt) step(dt); },
  frame() { renderFrame(0.016); },
};
if (params.has('autostart')) { start(); clock.fade = 1; clock.start = performance.now() - 5000; }
requestAnimationFrame(loop);
