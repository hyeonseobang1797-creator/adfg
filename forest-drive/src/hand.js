// Driver's hand as one smooth organic surface: a signed-distance field built from
// anatomical primitives (metacarpals, phalanges, thenar pad, wrist) blended with smooth
// unions, carved by the wheel rim where flesh presses against it, then polygonised once.
import * as THREE from 'three';
import { MarchingCubes } from 'three/examples/jsm/objects/MarchingCubes.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

function smin(a, b, k) { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; }

// tapered capsule a->b (radius ra at a, rb at b)
function cone(p, a, b, ra, rb) {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
  const px = p[0] - a[0], py = p[1] - a[1], pz = p[2] - a[2];
  const h = Math.min(Math.max((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz), 0), 1);
  const dx = px - bx * h, dy = py - by * h, dz = pz - bz * h;
  return Math.sqrt(dx * dx + dy * dy + dz * dz) - (ra + (rb - ra) * h);
}
// axis-aligned ellipsoid (iq's bound)
function ell(p, c, r) {
  const x = (p[0] - c[0]) / r[0], y = (p[1] - c[1]) / r[1], z = (p[2] - c[2]) / r[2];
  const k0 = Math.sqrt(x * x + y * y + z * z);
  const k1 = Math.sqrt((x / r[0]) ** 2 + (y / r[1]) ** 2 + (z / r[2]) ** 2);
  return k1 > 1e-9 ? (k0 * (k0 - 1)) / k1 : -Math.min(r[0], r[1], r[2]);
}
// ellipsoid oriented by an orthonormal basis B = [u, v, w]
const _q = [0, 0, 0], _o = [0, 0, 0];
function ellO(p, c, B, r) {
  const dx = p[0] - c[0], dy = p[1] - c[1], dz = p[2] - c[2];
  for (let i = 0; i < 3; i++) _q[i] = dx * B[i][0] + dy * B[i][1] + dz * B[i][2];
  return ell(_q, _o, r);
}

// Builds the description of one hand. Local frame: x = radial outward from the wheel centre,
// y = rim tangent, z = toward the driver; rim tube centre at the origin, tube radius rt.
function handModel(ts, rt, R, elbow) {
  const a = (v) => [v.x, v.y, v.z];
  // palm frame: u runs from the knuckles back toward the elbow so the wrist continues straight into the forearm
  const K = V(0.012, 0, rt + 0.017), Y = V(0, 1, 0);
  const u = elbow ? elbow.clone().sub(K).normalize() : V(-1, 0, 0.3).normalize();
  u.y *= 0.5; u.normalize();
  const w = new THREE.Vector3().crossVectors(Y, u).normalize();
  const vv = new THREE.Vector3().crossVectors(u, w).normalize();
  const P = (pa, pb, pc) => K.clone().addScaledVector(u, pa).addScaledVector(vv, pb).addScaledVector(w, pc);
  const B = [a(u), a(vv), a(w)];
  const fingers = [];
  const spec = [[-0.031, 0.0082, 0.8], [-0.0105, 0.0092, 1.0], [0.0105, 0.009, 0.96], [0.0305, 0.0078, 0.78]];
  for (const [fy, rf, L] of spec) {
    const y = fy * ts, R2 = rt + rf + 0.0012;
    const at = (deg, rr = R2) => { const q = (deg * Math.PI) / 180; return V(Math.sin(q) * rr, y, Math.cos(q) * rr); };
    const pts = [V(0.012, y * 0.98, rt + 0.017), at(64 + (1 - L) * 8, R2 + 0.003), at(122), at(166 + L * 10), at(198 + L * 12, R2 - 0.003)];
    const rad = [rf * 1.12, rf * 1.04, rf * 0.97, rf * 0.9, rf * 0.8];
    // metacarpal (back-of-hand bone) running from the wrist to the knuckle
    const meta = [P(0.074, y * 0.55, 0.006), pts[0]];
    fingers.push({ pts: pts.map(a), rad, meta: meta.map(a), rf, knuck: a(pts[0]) });
  }
  // thumb: from the thenar pad along the driver face of the rim, then hooked around its inner edge
  const tr0 = rt + 0.0105, xc = (yy) => -(yy * yy) / (2 * R);
  const tpA = (deg, yy, rr = tr0) => { const q = (deg * Math.PI) / 180; return V(xc(yy) - Math.sin(q) * rr, ts * yy, Math.cos(q) * rr); };
  const tp = [P(0.05, ts * 0.018, -0.006), V(-0.026, ts * 0.036, rt + 0.0105), tpA(42, 0.05), tpA(92, 0.058), tpA(128, 0.062, tr0 - 0.001)];
  const tr = [0.0165, 0.0128, 0.0114, 0.0102, 0.0086];
  return {
    fingers,
    thumb: { pts: tp.map(a), rad: tr },
    B,
    dorsum: { c: a(P(0.04, 0, 0)), r: [0.046, 0.041, 0.0125] },
    thenar: { c: a(P(0.058, ts * 0.017, -0.011)), r: [0.026, 0.021, 0.0135] },
    hypo: { c: a(P(0.062, -ts * 0.024, -0.009)), r: [0.024, 0.013, 0.012] },
    wrist: { a: a(P(0.075, -ts * 0.002, 0)), b: a(P(0.13, -ts * 0.006, 0)) },
    tip: fingers.map((f) => f.pts[4]).concat([a(tp[4])]),
  };
}

function makeSdf(m, rt, R) {
  let crease = 0;
  const f = (p) => {
    // fingers: hard-ish joints inside each finger, kept separate from each other
    let dF = 1e9;
    for (const fg of m.fingers) {
      let d = 1e9;
      for (let k = 0; k < 4; k++) d = smin(d, cone(p, fg.pts[k], fg.pts[k + 1], fg.rad[k], fg.rad[k + 1]), 0.003);
      // knuckle and joint pads
      d = smin(d, ell(p, fg.knuck, [fg.rf * 1.15, fg.rf * 1.2, fg.rf * 1.0]), 0.004);
      dF = Math.min(dF, d);
    }
    // palm: back of hand + metacarpal ridges + pads
    let dP = ellO(p, m.dorsum.c, m.B, m.dorsum.r);
    for (const fg of m.fingers) dP = smin(dP, cone(p, fg.meta[0], fg.meta[1], 0.0085, fg.rf * 0.95), 0.012);
    dP = smin(dP, ellO(p, m.thenar.c, m.B, m.thenar.r), 0.012);
    dP = smin(dP, ellO(p, m.hypo.c, m.B, m.hypo.r), 0.012);
    dP = smin(dP, cone(p, m.wrist.a, m.wrist.b, 0.027, 0.0255), 0.02);
    // thumb
    let dT = 1e9;
    for (let k = 0; k < 4; k++) dT = smin(dT, cone(p, m.thumb.pts[k], m.thumb.pts[k + 1], m.thumb.rad[k], m.thumb.rad[k + 1]), 0.004);
    const hard = Math.min(dP, dF, dT);
    let d = smin(dP, dF, 0.011);
    d = smin(d, dT, 0.012);
    crease = Math.min(Math.max((hard - d) / 0.0035, 0), 1);
    // flesh flattened where it presses on the rim
    const rx = Math.hypot(p[0] + R, p[1]) - R;
    const tube = Math.hypot(rx, p[2]) - rt;
    d = -smin(-d, tube - 0.0008, 0.004);
    return d;
  };
  f.crease = () => crease;
  return f;
}

export function makeHandMesh(skinMat, nailMat, ts, rt, R = 0.185, elbowLocal = null) {
  const m = handModel(ts, rt, R, elbowLocal);
  const sdf = makeSdf(m, rt, R);
  // sampling box fitted to the hand's key points
  const all = [m.wrist.a, m.wrist.b, ...m.thumb.pts];
  for (const fg of m.fingers) all.push(...fg.pts, fg.meta[0]);
  const lo = [1, 1, 1], hi = [-1, -1, -1];
  for (const q of all) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], q[i]); hi[i] = Math.max(hi[i], q[i]); }
  const c = [0, 1, 2].map((i) => (lo[i] + hi[i]) / 2);
  const L = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) + 0.075;
  const N = Math.min(128, Math.ceil(L / 0.002));
  const mc = new MarchingCubes(N, new THREE.MeshBasicMaterial(), false, false, 120000);
  mc.isolation = 0;
  const half = N / 2, p = [0, 0, 0], fld = mc.field;
  for (let z = 0; z < N; z++) {
    p[2] = c[2] + ((z - half) / half) * L * 0.5;
    for (let y = 0; y < N; y++) {
      p[1] = c[1] + ((y - half) / half) * L * 0.5;
      for (let x = 0; x < N; x++) {
        p[0] = c[0] + ((x - half) / half) * L * 0.5;
        fld[z * N * N + y * N + x] = -sdf(p) * 1000;
      }
    }
  }
  mc.update();
  const n = mc.count, src = mc.positionArray;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
  const e = 0.0004, q = [0, 0, 0];
  const base = new THREE.Color(0xb48a76), flush = new THREE.Color(0xc0705f), pale = new THREE.Color(0xc9a08c), tmp = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const x = c[0] + src[i * 3] * L * 0.5, y = c[1] + src[i * 3 + 1] * L * 0.5, z = c[2] + src[i * 3 + 2] * L * 0.5;
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
    // analytic-ish normal from the field gradient
    q[0] = x + e; q[1] = y; q[2] = z; const gx1 = sdf(q); q[0] = x - e; const gx0 = sdf(q); q[0] = x;
    q[1] = y + e; const gy1 = sdf(q); q[1] = y - e; const gy0 = sdf(q); q[1] = y;
    q[2] = z + e; const gz1 = sdf(q); q[2] = z - e; const gz0 = sdf(q); q[2] = z;
    let nx = gx1 - gx0, ny = gy1 - gy0, nz = gz1 - gz0; const nl = Math.hypot(nx, ny, nz) || 1;
    nor[i * 3] = nx / nl; nor[i * 3 + 1] = ny / nl; nor[i * 3 + 2] = nz / nl;
    // colour: flushed knuckles and fingertips, paler palm side, darker creases
    sdf(q); const cr = sdf.crease();
    let fl = 0;
    for (const fg of m.fingers) { const k = fg.knuck; fl += Math.exp(-((x - k[0]) ** 2 + (y - k[1]) ** 2 + (z - k[2]) ** 2) / 0.00011); }
    for (const t of m.tip) fl += 0.8 * Math.exp(-((x - t[0]) ** 2 + (y - t[1]) ** 2 + (z - t[2]) ** 2) / 0.00009);
    tmp.copy(base).lerp(pale, THREE.MathUtils.clamp(-nz / nl, 0, 1) * 0.5).lerp(flush, Math.min(fl, 1) * 0.55);
    const vn = 0.94 + 0.06 * Math.sin(x * 900 + y * 700) * Math.sin(z * 800 - y * 500);
    const dk = (1 - 0.45 * cr) * vn;
    col[i * 3] = tmp.r * dk; col[i * 3 + 1] = tmp.g * dk * 0.97; col[i * 3 + 2] = tmp.b * dk * 0.95;
  }
  mc.geometry.dispose();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeBoundingSphere();
  const h = new THREE.Group();
  const mesh = new THREE.Mesh(g, skinMat); mesh.castShadow = mesh.receiveShadow = true; h.add(mesh);
  // fingernails: thin shells on the visible finger tips
  for (const fg of m.fingers) {
    const t = V(...fg.pts[4]), pr = V(...fg.pts[3]), dir = t.clone().sub(pr).normalize();
    const out = V(t.x, 0, t.z).normalize();                     // away from the rim centre line
    const nm = new THREE.Mesh(new THREE.SphereGeometry(fg.rf * 0.72, 16, 10), nailMat);
    nm.position.copy(t).addScaledVector(out, fg.rf * 0.62).addScaledVector(dir, -fg.rf * 0.25);
    nm.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(dir, out).normalize(), dir, out));
    nm.scale.set(0.95, 1.3, 0.38); h.add(nm);
  }
  {
    const t = V(...m.thumb.pts[4]), pr = V(...m.thumb.pts[3]), dir = t.clone().sub(pr).normalize(), out = V(t.x + (t.y * t.y) / (2 * R), 0, t.z).normalize();
    const nm = new THREE.Mesh(new THREE.SphereGeometry(0.0072, 16, 10), nailMat);
    nm.position.copy(t).addScaledVector(out, 0.0068).addScaledVector(dir, -0.002);
    nm.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(dir, out).normalize(), dir, out));
    nm.scale.set(0.95, 1.3, 0.38); h.add(nm);
  }
  const wrist = new THREE.Object3D(); wrist.position.set(...m.wrist.b); h.add(wrist);
  return { group: h, wrist };
}
