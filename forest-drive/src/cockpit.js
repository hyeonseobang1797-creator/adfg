// Modern cockpit: lofted soft-touch dash, digital cluster pod, floating touchscreen, D-cut wheel, driver's hands.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { EYE } from './car.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const sstep = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
const rbox = (w, h, d, r, mat, seg = 4) => { const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, seg, r), mat); m.castShadow = m.receiveShadow = true; return m; };

/* ------------------------------------------------------------------ dash surface (loft) */
function dashGeometry() {
  const prof = [[-1.0, 0.895], [-0.93, 0.93], [-0.82, 0.958], [-0.68, 0.966], [-0.56, 0.952], [-0.48, 0.925], [-0.435, 0.882], [-0.422, 0.83], [-0.432, 0.76], [-0.46, 0.68], [-0.52, 0.58]];
  const curve = new THREE.CatmullRomCurve3(prof.map(([z, y]) => V(0, y, z)), false, 'centripetal');
  const P = curve.getPoints(44);
  const NX = 72, X0 = -0.9, X1 = 0.9;
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= NX; i++) {
    const x = X0 + (X1 - X0) * (i / NX);
    // dash dips slightly at the centre and sweeps up to the doors
    const sweep = 0.012 * Math.pow(Math.abs(x) / 0.9, 2) - 0.006 * Math.exp(-Math.pow((x - 0.12) / 0.25, 2));
    for (let j = 0; j < P.length; j++) {
      const p = P[j];
      pos.push(x, p.y + sweep * sstep(0.7, 0.9, p.y), p.z);
      uv.push(x * 4, j / P.length * 2);
    }
  }
  const NJ = P.length;
  for (let i = 0; i < NX; i++) for (let j = 0; j < NJ - 1; j++) {
    const a = i * NJ + j, b = a + 1, c = a + NJ, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/* ------------------------------------------------------------------ steering wheel (flat-bottomed) */
function rimCurve(r = 0.185, flat = -0.148) {
  const pts = [];
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    let x = Math.cos(a) * r, y = Math.sin(a) * r;
    if (y < flat) { y = flat + (y - flat) * 0.12; x *= 1.0 + (flat - y) * 0.6; }
    pts.push(V(x, y, 0));
  }
  return new THREE.CatmullRomCurve3(pts, true, 'centripetal');
}

/* ------------------------------------------------------------------ hands */
function capsule(a, b, r, mat, r2 = r) {
  const len = Math.max(a.distanceTo(b), 1e-4);
  const g = new THREE.CylinderGeometry(r2, r, len, 14, 1, true);
  const m = new THREE.Mesh(g, mat);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize());
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
function ball(p, r, mat, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 12), mat);
  m.position.copy(p); m.scale.set(sx, sy, sz); m.castShadow = m.receiveShadow = true; return m;
}
// One hand gripping the rim. Local frame: x = radial outward, y = rim tangent, z = toward the driver. Rim tube centre at origin.
function makeHand(skin, nail, ts, rt) {
  const h = new THREE.Group();
  // back of the hand, resting on the driver side of the rim
  h.add(ball(V(-0.026, 0, rt + 0.013), 0.049, skin, 1.0, 0.95, 0.27));
  h.add(ball(V(0.004, 0, rt + 0.012), 0.041, skin, 0.85, 1.0, 0.26));
  // four fingers wrapping around the rim
  const fingers = [[-0.031, 0.0078, 0.8], [-0.0105, 0.0088, 1.0], [0.0105, 0.0087, 0.96], [0.0305, 0.0076, 0.78]];
  for (const [fy, rf, L] of fingers) {
    const R2 = rt + rf + 0.0016, y = fy * ts;
    const at = (deg, rr = R2) => { const p = (deg * Math.PI) / 180; return V(Math.sin(p) * rr, y, Math.cos(p) * rr); };
    const pts = [V(0.016, y, rt + 0.014), at(62 + (1 - L) * 10, R2 + 0.002), at(118), at(164 + L * 12), at(196 + L * 14, R2 - 0.002)];
    for (let k = 0; k < pts.length - 1; k++) {
      const rA = rf * (1 - k * 0.06), rB = rf * (1 - (k + 1) * 0.06);
      h.add(capsule(pts[k], pts[k + 1], rA, skin, rB));
      h.add(ball(pts[k + 1], rB, skin));
    }
    h.add(ball(pts[0], rf * 1.02, skin, 1, 1, 0.8));            // knuckle
    const tip = pts[pts.length - 1];
    const nm = ball(tip.clone().multiplyScalar(1.02), rf * 0.62, nail, 1, 1.2, 0.5); h.add(nm);
  }
  // thumb laid along the inside of the rim
  // thumb follows the rim's curvature on its inner, driver-facing side
  const R = 0.185, tp = [0.024, 0.048, 0.068, 0.086].map((yy, k) => V(-0.03 + k * 0.004 - (yy * yy) / (2 * R), ts * yy, rt * (1.25 - k * 0.2)));
  const tr = [0.0125, 0.0112, 0.0102, 0.009];
  for (let k = 0; k < 3; k++) { h.add(capsule(tp[k], tp[k + 1], tr[k], skin, tr[k + 1])); h.add(ball(tp[k + 1], tr[k + 1], skin)); }
  h.add(ball(tp[3].clone().add(V(0, 0, 0.004)), 0.0062, nail, 1, 1.3, 0.5));
  h.add(ball(V(-0.042, ts * 0.014, rt + 0.011), 0.02, skin, 1.0, 1.3, 0.62)); // thenar pad
  // wrist
  const wrist = new THREE.Object3D(); wrist.position.set(-0.088, -ts * 0.006, rt + 0.034); h.add(wrist);
  h.add(capsule(V(-0.03, 0, rt + 0.018), wrist.position, 0.03, skin, 0.025));
  h.add(ball(wrist.position, 0.025, skin, 1.1, 1, 0.85));
  return { group: h, wrist };
}

/* ------------------------------------------------------------------ displays */
function makeCanvas(w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return { c, g: c.getContext('2d'), t };
}
function rr(g, x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, r); }

export function buildCockpit(group, { leather, plastic, trim, bump }) {
  const soft = new THREE.MeshPhysicalMaterial({ color: 0x232427, roughness: 0.62, bumpMap: bump, bumpScale: 0.35, sheen: 0.25, sheenRoughness: 0.8, sheenColor: 0x4a4a50, envMapIntensity: 1.5, side: THREE.DoubleSide });
  const piano = new THREE.MeshPhysicalMaterial({ color: 0x08080a, roughness: 0.14, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.6 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xd8dbe0, metalness: 1, roughness: 0.16, envMapIntensity: 1.6 });
  const satin = new THREE.MeshStandardMaterial({ color: 0x9da2a8, metalness: 1, roughness: 0.38, envMapIntensity: 1.4 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.9 });
  const wheelLeather = new THREE.MeshPhysicalMaterial({ color: 0x1b1b1d, roughness: 0.5, bumpMap: bump, bumpScale: 0.9, sheen: 0.4, sheenRoughness: 0.6, sheenColor: 0x555560, envMapIntensity: 1.3 });
  const skin = new THREE.MeshPhysicalMaterial({ color: 0xa88473, roughness: 0.55, sheen: 0.3, sheenRoughness: 0.5, sheenColor: 0xd08070, clearcoat: 0.06, clearcoatRoughness: 0.6, emissive: 0x1a0805, emissiveIntensity: 0.25, envMapIntensity: 1.1 });
  const nail = new THREE.MeshPhysicalMaterial({ color: 0xe9b8a4, roughness: 0.25, clearcoat: 0.6 });

  /* dash */
  const dash = new THREE.Mesh(dashGeometry(), soft);
  dash.castShadow = dash.receiveShadow = true; group.add(dash);
  for (const [x0, x1] of [[-0.88, -0.6], [0.34, 0.88]]) {         // satin trim strip across the fascia
    const s = rbox(x1 - x0, 0.014, 0.01, 0.004, satin); s.position.set((x0 + x1) / 2, 0.846, -0.418); group.add(s);
  }

  /* instrument pod + digital cluster */
  const pod = rbox(0.56, 0.14, 0.22, 0.066, soft, 6); pod.position.set(-0.36, 0.97, -0.58); group.add(pod);
    const clusterG = new THREE.Group(); clusterG.position.set(-0.36, 0.958, -0.465); group.add(clusterG);
  clusterG.lookAt(EYE); clusterG.rotateX(0.04);
  const cl = makeCanvas(1024, 320);
  const back1 = rbox(0.48, 0.15, 0.012, 0.012, piano); back1.position.z = -0.008; clusterG.add(back1);
  const clMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.455, 0.142), new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: cl.t, emissiveIntensity: 2.6, roughness: 0.4 }));
  clMesh.position.z = -0.0015; clusterG.add(clMesh);
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.03, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, envMapIntensity: 1.3 });
  const g1 = new THREE.Mesh(new THREE.PlaneGeometry(0.47, 0.148), glassMat); g1.position.z = 0.0005; clusterG.add(g1);

  /* floating centre touchscreen */
  const scrG = new THREE.Group(); scrG.position.set(0.135, 1.0, -0.64); group.add(scrG);
  scrG.lookAt(EYE.clone().add(V(0.05, 0, 0))); scrG.rotateX(-0.06);
  const frame = rbox(0.338, 0.198, 0.018, 0.013, chrome); frame.position.z = -0.006; scrG.add(frame);
  const bez = rbox(0.33, 0.19, 0.024, 0.011, piano); bez.position.z = -0.004; scrG.add(bez);
  const sc = makeCanvas(768, 432);
  const scrMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.31, 0.1744), new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: sc.t, emissiveIntensity: 1.9, roughness: 0.3 }));
  scrMesh.position.z = 0.0085; scrG.add(scrMesh);
  const g2 = new THREE.Mesh(new THREE.PlaneGeometry(0.31, 0.1744), glassMat); g2.position.z = 0.009; scrG.add(g2);
  const stalk = rbox(0.12, 0.09, 0.06, 0.02, piano); stalk.position.set(0, -0.08, -0.04); scrG.add(stalk);

  /* centre stack: piano-black fascia with chrome vents and toggle keys */
  const stack = rbox(0.4, 0.25, 0.18, 0.035, piano); stack.position.set(0.135, 0.795, -0.5); group.add(stack);
  const stackFace = new THREE.Group(); stackFace.position.set(0.135, 0.8, -0.408); group.add(stackFace);
  stackFace.lookAt(EYE.clone().setY(EYE.y - 0.15));
  function vent(parent, x, y, w) {
    const f = rbox(w + 0.012, 0.052, 0.012, 0.009, chrome); f.position.set(x, y, 0.002); parent.add(f);
    const inner = rbox(w, 0.042, 0.014, 0.007, rubber); inner.position.set(x, y, 0.004); parent.add(inner);
    for (let k = 0; k < 4; k++) { const sl = rbox(w - 0.008, 0.0035, 0.012, 0.0015, satin, 2); sl.position.set(x, y - 0.015 + k * 0.01, 0.009); sl.rotation.x = -0.25; parent.add(sl); }
  }
  vent(stackFace, -0.085, 0.07, 0.15); vent(stackFace, 0.085, 0.07, 0.15);
  for (let k = 0; k < 7; k++) {
    const key = rbox(0.038, 0.02, 0.012, 0.005, k === 3 ? new THREE.MeshStandardMaterial({ color: 0x220806, emissive: 0xff3020, emissiveIntensity: 0.6, roughness: 0.3 }) : chrome, 2);
    key.position.set(-0.135 + k * 0.045, -0.01, 0.008); stackFace.add(key);
    const tick = new THREE.Mesh(new THREE.PlaneGeometry(0.012, 0.0025), new THREE.MeshBasicMaterial({ color: 0x9fd8ff }));
    if (k !== 3) { tick.position.set(-0.135 + k * 0.045, -0.01, 0.0145); stackFace.add(tick); }
  }
  // driver's side vent near the door
  const sideVent = new THREE.Group(); sideVent.position.set(-0.74, 0.885, -0.43); group.add(sideVent); sideVent.lookAt(EYE.clone().add(V(-0.2, -0.1, 0)));
  vent(sideVent, 0, 0, 0.11);

  /* steering wheel */
  const wheelPivot = new THREE.Group();
  wheelPivot.position.set(-0.36, 0.92, -0.27);
  wheelPivot.rotation.x = -24 * Math.PI / 180;
  group.add(wheelPivot);
  const wheelSpin = new THREE.Group(); wheelPivot.add(wheelSpin);
  const RT = 0.025;
  const rim = new THREE.Mesh(new THREE.TubeGeometry(rimCurve(), 200, RT, 16, true), wheelLeather);
  rim.castShadow = rim.receiveShadow = true; wheelSpin.add(rim);
  for (const sg of [-1, 1]) {
    const sp = rbox(0.11, 0.052, 0.034, 0.015, wheelLeather); sp.position.set(sg * 0.118, -0.008, -0.012); wheelSpin.add(sp);
    const ins = rbox(0.085, 0.007, 0.036, 0.003, satin, 2); ins.position.set(sg * 0.112, 0.016, -0.011); wheelSpin.add(ins);
    for (let k = 0; k < 3; k++) {                              // spoke buttons
      const b = rbox(0.016, 0.012, 0.006, 0.003, piano, 2); b.position.set(sg * (0.093 + k * 0.022), -0.012, 0.007); wheelSpin.add(b);
      const ic = new THREE.Mesh(new THREE.PlaneGeometry(0.007, 0.0018), new THREE.MeshBasicMaterial({ color: 0xbfc6cc })); ic.position.set(sg * (0.093 + k * 0.022), -0.012, 0.0102); wheelSpin.add(ic);
    }
    const low = rbox(0.1, 0.04, 0.03, 0.014, wheelLeather); low.position.set(sg * 0.052, -0.098, -0.014); low.rotation.z = sg * 0.95; wheelSpin.add(low);
  }
  const hubM = rbox(0.15, 0.125, 0.055, 0.034, plastic); hubM.position.set(0, -0.016, -0.018); wheelSpin.add(hubM);
  const hubPad = rbox(0.13, 0.105, 0.02, 0.03, wheelLeather); hubPad.position.set(0, -0.016, 0.012); wheelSpin.add(hubPad);
  const logo = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.006, 32), chrome); logo.rotation.x = Math.PI / 2; logo.position.set(0, -0.012, 0.024); wheelSpin.add(logo);
  const shroud = rbox(0.12, 0.1, 0.28, 0.035, plastic); shroud.position.set(0, -0.035, -0.17); wheelPivot.add(shroud);
  for (const sg of [-1, 1]) { const st = rbox(0.09, 0.012, 0.014, 0.005, rubber, 2); st.position.set(sg * 0.1, -0.02, -0.1); st.rotation.z = sg * -0.15; wheelPivot.add(st); }

  /* hands + forearms */
  const hands = new THREE.Group(); wheelPivot.add(hands);
  const rc = rimCurve();
  const gripAt = (ang) => { // nearest rim point at angle (radians, 0 = 3 o'clock)
    let best = null, bd = 1e9;
    for (let i = 0; i < 400; i++) { const p = rc.getPoint(i / 400); const a = Math.atan2(p.y, p.x); const d = Math.abs(Math.atan2(Math.sin(a - ang), Math.cos(a - ang))); if (d < bd) { bd = d; best = p; } }
    return best;
  };
  const sides = [];
  for (const [ang, ts] of [[Math.PI * 0.84, -1], [Math.PI * 0.16, 1]]) {
    const p = gripAt(ang);
    const rd = V(p.x, p.y, 0).normalize(), N = V(0, 0, 1), T = new THREE.Vector3().crossVectors(N, rd);
    const hnd = makeHand(skin, nail, ts, RT);
    hnd.group.matrixAutoUpdate = false;
    hnd.group.matrix.makeBasis(rd, T, N).setPosition(p);
    hands.add(hnd.group);
    const elbow = V(-0.36 + (ts < 0 ? -0.33 : 0.33), 0.7, 0.16);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.04, 1, 20, 1, true), skin); arm.castShadow = arm.receiveShadow = true; group.add(arm);
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.058, 1, 20, 1, false), new THREE.MeshStandardMaterial({ color: 0x2b3440, roughness: 0.9, bumpMap: bump, bumpScale: 1.2 })); sleeve.castShadow = true; group.add(sleeve);
    let band = null;
    if (ts < 0) { band = new THREE.Mesh(new THREE.TorusGeometry(0.0285, 0.0055, 8, 28), new THREE.MeshStandardMaterial({ color: 0x1a1a1c, metalness: 0.6, roughness: 0.35 })); group.add(band); }
    sides.push({ wrist: hnd.wrist, elbow, arm, sleeve, band });
  }
  const wp = new THREE.Vector3(), dir = new THREE.Vector3(), up = V(0, 1, 0), inv = new THREE.Matrix4();
  function updateArms() {
    hands.rotation.z = THREE.MathUtils.clamp(wheelSpin.rotation.z, -1.15, 1.15);
    hands.updateMatrixWorld(true);
    inv.copy(group.matrixWorld).invert();
    for (const s of sides) {
      s.wrist.getWorldPosition(wp).applyMatrix4(inv);
      dir.copy(wp).sub(s.elbow); const len = dir.length(); dir.normalize();
      s.arm.position.copy(s.elbow).addScaledVector(dir, len / 2); s.arm.quaternion.setFromUnitVectors(up, dir); s.arm.scale.set(1, len, 1);
      const sl = len * 0.45;
      s.sleeve.position.copy(s.elbow).addScaledVector(dir, sl / 2 - 0.02); s.sleeve.quaternion.copy(s.arm.quaternion); s.sleeve.scale.set(1, sl, 1);
      if (s.band) { s.band.position.copy(wp).addScaledVector(dir, -0.045); s.band.quaternion.setFromUnitVectors(V(0, 0, 1), dir); }
    }
  }
  updateArms();

  /* ------------------------------ display drawing ------------------------------ */
  const g = cl.g;
  function arcGauge(cx, cy, r, v, max, labels, red, unit) {
    const a0 = Math.PI * 0.78, a1 = Math.PI * 2.22, t = Math.min(Math.max(v / max, 0), 1);
    g.lineCap = 'round';
    g.strokeStyle = 'rgba(120,150,180,.18)'; g.lineWidth = 14; g.beginPath(); g.arc(cx, cy, r, a0, a1); g.stroke();
    if (red) { g.strokeStyle = 'rgba(255,60,50,.55)'; g.lineWidth = 14; g.beginPath(); g.arc(cx, cy, r, a0 + (a1 - a0) * red, a1); g.stroke(); }
    const gr = g.createLinearGradient(cx - r, cy, cx + r, cy); gr.addColorStop(0, '#1f8fff'); gr.addColorStop(0.6, '#48e0ff'); gr.addColorStop(1, '#eafcff');
    g.shadowColor = 'rgba(60,200,255,.9)'; g.shadowBlur = 16; g.strokeStyle = gr; g.lineWidth = 14;
    g.beginPath(); g.arc(cx, cy, r, a0, a0 + (a1 - a0) * Math.max(t, 0.004)); g.stroke(); g.shadowBlur = 0;
    g.fillStyle = 'rgba(210,230,245,.75)'; g.font = '500 20px system-ui,Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
    labels.forEach((L, i) => { const a = a0 + (a1 - a0) * (i / (labels.length - 1)); g.fillText(L, cx + Math.cos(a) * (r - 34), cy + Math.sin(a) * (r - 34)); });
    for (let i = 0; i <= 40; i++) { const a = a0 + (a1 - a0) * (i / 40); const L = i % 5 === 0 ? 12 : 6; g.strokeStyle = 'rgba(200,225,245,.45)'; g.lineWidth = 2; g.beginPath(); g.moveTo(cx + Math.cos(a) * (r + 12), cy + Math.sin(a) * (r + 12)); g.lineTo(cx + Math.cos(a) * (r + 12 + L), cy + Math.sin(a) * (r + 12 + L)); g.stroke(); }
    const a = a0 + (a1 - a0) * t;
    g.shadowColor = '#ff4630'; g.shadowBlur = 14; g.strokeStyle = '#ff5b3a'; g.lineWidth = 5;
    g.beginPath(); g.moveTo(cx + Math.cos(a) * (r - 22), cy + Math.sin(a) * (r - 22)); g.lineTo(cx + Math.cos(a) * (r + 18), cy + Math.sin(a) * (r + 18)); g.stroke(); g.shadowBlur = 0;
    g.fillStyle = 'rgba(160,190,215,.6)'; g.font = '500 16px system-ui,Arial'; g.fillText(unit, cx, cy + r * 0.62);
  }
  let odo = 12847.3;
  function setGauges(kmh, rpm, gear, fuel) {
    odo += kmh / 3600 / 20;
    const bg = g.createRadialGradient(512, 150, 40, 512, 160, 620); bg.addColorStop(0, '#0d1a28'); bg.addColorStop(1, '#010204');
    g.fillStyle = bg; g.fillRect(0, 0, 1024, 320);
    arcGauge(215, 175, 118, rpm, 8000, ['0', '1', '2', '3', '4', '5', '6', '7', '8'], 0.81, 'RPM x1000');
    arcGauge(809, 175, 118, kmh, 220, ['0', '40', '80', '120', '160', '200'], 0, 'km/h');
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.shadowColor = 'rgba(120,210,255,.6)'; g.shadowBlur = 20;
    g.fillStyle = '#f4fbff'; g.font = '600 118px system-ui,Arial'; g.fillText(String(Math.round(kmh)), 512, 138); g.shadowBlur = 0;
    g.fillStyle = 'rgba(170,200,225,.7)'; g.font = '500 22px system-ui,Arial'; g.fillText('km/h', 512, 205);
    const gs = gear === 'R' ? 'R' : gear === 0 ? 'N' : 'D' + gear;
    rr(g, 472, 232, 80, 40, 10); g.fillStyle = 'rgba(60,170,255,.18)'; g.fill(); g.strokeStyle = 'rgba(90,200,255,.7)'; g.lineWidth = 2; g.stroke();
    g.fillStyle = gear === 'R' ? '#ff7a5a' : '#bfe9ff'; g.font = '600 26px system-ui,Arial'; g.fillText(gs, 512, 253);
    // fuel + info line
    g.fillStyle = 'rgba(140,170,200,.25)'; rr(g, 392, 292, 240, 8, 4); g.fill();
    g.fillStyle = fuel < 0.15 ? '#ff5a3c' : '#4fd2ff'; rr(g, 392, 292, 240 * fuel, 8, 4); g.fill();
    g.font = '500 17px system-ui,Arial'; g.fillStyle = 'rgba(180,205,230,.7)'; g.textAlign = 'left'; g.fillText('11°C', 392, 30); g.textAlign = 'right'; g.fillText('ODO ' + odo.toFixed(0) + ' km', 632, 30);
    g.fillStyle = '#3ee08a'; g.beginPath(); g.arc(470, 30, 6, 0, 7); g.fill(); g.fillStyle = '#3aa0ff'; g.beginPath(); g.arc(554, 30, 6, 0, 7); g.fill();
    cl.t.needsUpdate = true;
  }

  const s2 = sc.g;
  function albumArt(x, y, w) {
    const gr = s2.createLinearGradient(0, y, 0, y + w); gr.addColorStop(0, '#2a3f6e'); gr.addColorStop(0.55, '#ff9a4a'); gr.addColorStop(1, '#3a1d14');
    s2.save(); rr(s2, x, y, w, w, 14); s2.clip(); s2.fillStyle = gr; s2.fillRect(x, y, w, w);
    s2.fillStyle = '#ffe2a6'; s2.beginPath(); s2.arc(x + w * 0.62, y + w * 0.6, w * 0.12, 0, 7); s2.fill();
    s2.fillStyle = '#1a0f0b';
    for (let i = 0; i < 9; i++) { const tx = x + i * w / 8, th = w * (0.18 + 0.12 * ((i * 37) % 5) / 5); s2.beginPath(); s2.moveTo(tx - 10, y + w); s2.lineTo(tx, y + w - th - w * 0.12); s2.lineTo(tx + 10, y + w); s2.fill(); }
    s2.fillRect(x, y + w * 0.9, w, w * 0.1); s2.restore();
  }
  let progress = 0.18;
  function setScreen(heading, clock) {
    progress = (progress + 0.004) % 1;
    const bg = s2.createLinearGradient(0, 0, 0, 432); bg.addColorStop(0, '#0c121b'); bg.addColorStop(1, '#05070b');
    s2.fillStyle = bg; s2.fillRect(0, 0, 768, 432);
    s2.textBaseline = 'middle';
    s2.font = '500 24px system-ui,Arial'; s2.fillStyle = '#dfe9f3'; s2.textAlign = 'left'; s2.fillText('11°C', 26, 30);
    s2.textAlign = 'right'; s2.fillText(clock, 742, 30);
    s2.fillStyle = 'rgba(150,180,210,.55)'; s2.textAlign = 'center'; s2.font = '500 18px system-ui,Arial';
    s2.fillText('N ' + String(Math.round(heading)).padStart(3, '0') + '°', 384, 30);
    s2.fillStyle = 'rgba(255,255,255,.08)'; s2.fillRect(0, 56, 768, 2);
    albumArt(40, 88, 190);
    s2.textAlign = 'left';
    rr(s2, 258, 92, 120, 32, 8); s2.fillStyle = '#1e9dff'; s2.fill();
    s2.fillStyle = '#fff'; s2.font = '600 18px system-ui,Arial'; s2.fillText('FM RADIO', 272, 109);
    s2.fillStyle = '#f2f6fa'; s2.font = '600 44px system-ui,Arial'; s2.fillText('98.4  Golden FM', 258, 162);
    s2.fillStyle = 'rgba(190,210,230,.7)'; s2.font = '400 24px system-ui,Arial'; s2.fillText('Now playing · Long Road Home', 258, 204);
    rr(s2, 258, 236, 460, 6, 3); s2.fillStyle = 'rgba(255,255,255,.14)'; s2.fill();
    rr(s2, 258, 236, 460 * progress, 6, 3); s2.fillStyle = '#4cc3ff'; s2.fill();
    s2.fillStyle = '#4cc3ff'; s2.beginPath(); s2.arc(258 + 460 * progress, 239, 9, 0, 7); s2.fill();
    // transport controls
    s2.fillStyle = '#e8f1f8'; s2.strokeStyle = '#e8f1f8'; s2.lineWidth = 3;
    const cy = 310;
    for (const [cx, d] of [[360, -1], [592, 1]]) { for (let k = 0; k < 2; k++) { const ox = cx + d * k * 18; s2.beginPath(); s2.moveTo(ox - d * 9, cy - 12); s2.lineTo(ox + d * 9, cy); s2.lineTo(ox - d * 9, cy + 12); s2.closePath(); s2.fill(); } }
    s2.beginPath(); s2.arc(476, cy, 30, 0, 7); s2.stroke(); s2.fillRect(466, cy - 12, 6, 24); s2.fillRect(480, cy - 12, 6, 24);
    // bottom tab bar
    s2.fillStyle = 'rgba(255,255,255,.06)'; s2.fillRect(0, 372, 768, 60);
    s2.font = '500 18px system-ui,Arial'; s2.textAlign = 'center';
    ['OPTIONS', 'STATIONS', 'FAVOURITES', 'MEDIA'].forEach((t, i) => {
      s2.fillStyle = i === 1 ? '#5cc8ff' : 'rgba(210,225,240,.75)'; s2.fillText(t, 96 + i * 192, 402);
      if (i) { s2.fillStyle = 'rgba(255,255,255,.12)'; s2.fillRect(i * 192, 384, 2, 36); }
    });
    sc.t.needsUpdate = true;
  }
  setGauges(0, 900, 0, 0.78); setScreen(0, '18:47');

  return { dash, wheelSpin, setGauges, setScreen, updateArms };
}
