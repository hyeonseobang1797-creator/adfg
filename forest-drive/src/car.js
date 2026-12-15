import * as THREE from 'three';
import { buildCockpit } from './cockpit.js';

export const EYE = new THREE.Vector3(-0.36, 1.26, 0.25);

function canvasTex(w, h, draw, { srgb = false, repeat = true } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function grainBump() {
  return canvasTex(256, 256, (g, w, h) => {
    const id = g.createImageData(w, h);
    for (let i = 0; i < w * h; i++) {
      const v = 120 + Math.random() * 80 + (Math.sin((i % w) * 0.8) * Math.sin(Math.floor(i / w) * 0.8)) * 25;
      id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = v; id.data[i * 4 + 3] = 255;
    }
    g.putImageData(id, 0, 0);
  });
}
function hoodRoughness() {
  return canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = 'rgb(0,72,0)'; g.fillRect(0, 0, w, h);   // G channel = roughness ~0.28
    for (let i = 0; i < 2600; i++) {                        // fine road dust speckle
      const x = Math.random() * w, y = Math.random() * h, r = Math.random() * 1.6 + 0.3;
      g.fillStyle = `rgba(0,${150 + Math.random() * 80},0,${0.25 + Math.random() * 0.4})`;
      g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    }
    for (let i = 0; i < 40; i++) {                          // soft dust haze patches
      const x = Math.random() * w, y = Math.random() * h * 1.0, r = 25 + Math.random() * 70;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(0,170,0,.22)'); gr.addColorStop(1, 'rgba(0,170,0,0)');
      g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
  });
}

function hoodGeometry() {
  const nx = 44, nz = 40, W = 0.86, z0 = -0.97, z1 = -2.55;
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= nz; j++) {
    const t = j / nz, z = z0 + (z1 - z0) * t;
    for (let i = 0; i <= nx; i++) {
      const s = (i / nx) * 2 - 1;
      const x = s * W * (1 - 0.1 * t);
      const bulge = 0.05 * Math.exp(-Math.pow(s / 0.3, 2)) * Math.sin(Math.min(1, t * 1.5) * Math.PI);
      const y = 0.99 - 0.13 * t - 0.05 * t * t + 0.034 * (1 - s * s) + bulge - 0.2 * Math.pow(Math.abs(s), 6);
      pos.push(x, y, z); uv.push(i / nx, t * 3);
    }
  }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function dashGeometry(profile, x0, x1) {
  const sh = new THREE.Shape(profile.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ExtrudeGeometry(sh, { depth: x1 - x0, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 3, curveSegments: 8 });
  // local (u=z, v=y, w) -> world (X = x1 - w ... , Y = v, Z = u)
  g.applyMatrix4(new THREE.Matrix4().set(0, 0, -1, x1, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1));
  g.computeVertexNormals();
  return g;
}

function beam(a, b, w, d, mat) {
  const len = a.distanceTo(b);
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, len, d), mat);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return m;
}

export function buildCar() {
  const group = new THREE.Group();
  group.rotation.order = 'YXZ';
  const shadowers = [];

  const bump = grainBump(); bump.repeat.set(6, 6);
  const leather = new THREE.MeshStandardMaterial({ color: 0x1a1816, roughness: 0.5, bumpMap: bump, bumpScale: 0.6, envMapIntensity: 1.0 });
  const leatherSoft = new THREE.MeshStandardMaterial({ color: 0x3a3a3d, roughness: 0.62, bumpMap: bump, bumpScale: 0.8, envMapIntensity: 0.9 });
  const plastic = new THREE.MeshStandardMaterial({ color: 0x151517, roughness: 0.42, metalness: 0.0, envMapIntensity: 1.0 });
  const trim = new THREE.MeshStandardMaterial({ color: 0xb4b7ba, roughness: 0.28, metalness: 1.0 });
  const matte = new THREE.MeshStandardMaterial({ color: 0x0c0c0d, roughness: 0.85 });
  const paint = new THREE.MeshPhysicalMaterial({
    color: 0x10233b, metalness: 0.7, roughness: 0.3, roughnessMap: hoodRoughness(), clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.5,
  });

  // --- hood
  const hood = new THREE.Mesh(hoodGeometry(), paint);
  hood.receiveShadow = true; group.add(hood);

  const cp = buildCockpit(group, { leather, plastic, trim, bump });
  const dash = cp.dash;
  // --- A-pillars, roof, doors, mirrors
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const pillarMat = new THREE.MeshStandardMaterial({ color: 0x2b2b2d, roughness: 0.85, bumpMap: bump, bumpScale: 0.4 });
  for (const sgn of [-1, 1]) {
    const p = beam(V(sgn * 0.88, 0.95, -0.62), V(sgn * 0.93, 1.52, -0.02), 0.04, 0.06, pillarMat);
    p.castShadow = p.receiveShadow = true; group.add(p);
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.62, 1.55), leatherSoft);
    door.position.set(sgn * 0.88, 0.7, 0.2); door.castShadow = door.receiveShadow = true; group.add(door);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.9), leather);
    arm.position.set(sgn * 0.8, 0.98, 0.25); arm.castShadow = arm.receiveShadow = true; group.add(arm);
    // door sill rail in front of the window opening
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 1.55), plastic); rail.position.set(sgn * 0.86, 1.012, 0.2); group.add(rail);
    // side mirror
    const mh = new THREE.Mesh(new THREE.SphereGeometry(0.075, 20, 14), paint); mh.scale.set(0.5, 0.75, 1.25);
    mh.position.set(sgn * 1.0, 1.04, -0.6); mh.castShadow = true; group.add(mh);
    const mg = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.07), new THREE.MeshStandardMaterial({ color: 0xcccccc, metalness: 1, roughness: 0.03 }));
    mg.position.set(sgn * 0.965, 1.04, -0.53); mg.rotation.y = -sgn * (Math.PI / 2 - 0.28); group.add(mg);
    const stalk = beam(V(sgn * 0.9, 0.99, -0.58), V(sgn * 0.99, 1.02, -0.6), 0.016, 0.016, plastic); group.add(stalk);
  }
  const header = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.07, 0.12), pillarMat); header.position.set(0, 1.52, -0.13); header.castShadow = true; group.add(header);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.03, 1.7), new THREE.MeshStandardMaterial({ color: 0x3a3631, roughness: 0.9 }));
  roof.position.set(0, 1.545, 0.65); roof.castShadow = roof.receiveShadow = true; group.add(roof);
  // seat back / headrest behind the driver (receives sun patches)
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.75, 0.16), leatherSoft); seat.position.set(0.48, 0.9, 0.85); seat.castShadow = seat.receiveShadow = true; group.add(seat);
  const seatD = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.78, 0.16), leatherSoft); seatD.position.set(-0.36, 0.9, 0.95); seatD.castShadow = seatD.receiveShadow = true; group.add(seatD);

  // rear-view mirror
  const rv = new THREE.Group();
  const rvh = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.05, 0.03), plastic); rv.add(rvh);
  const rvg = new THREE.Mesh(new THREE.PlaneGeometry(0.155, 0.038), new THREE.MeshStandardMaterial({ color: 0xbfbfbf, metalness: 1, roughness: 0.04 })); rvg.position.z = 0.019; rv.add(rvg);
  rv.position.set(0.02, 1.42, -0.3); rv.rotation.y = -0.6; rv.rotation.x = 0.1; rv.traverse((o) => { o.castShadow = false; }); group.add(rv);
  const rvs = beam(V(0.02, 1.5, -0.2), V(0.02, 1.44, -0.3), 0.02, 0.02, plastic); group.add(rvs);

  // wipers + cowl
  for (const wx of [-0.4, 0.3]) {
    const w = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.014, 0.022), matte); w.position.set(wx, 0.985, -0.95); w.rotation.x = 0.58; w.rotation.z = wx < 0 ? 0.03 : -0.02; group.add(w);
  }
  const cowl = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.04, 0.09), matte); cowl.position.set(0, 0.945, -0.99); group.add(cowl);

  // --- windshield: additive specular layer only (glass transmits the world, we add reflection)
  const wsBase = V(0, 0.97, -0.96), wsAng = Math.atan2(0.76, 0.58);
  const wsNormal = V(0, -Math.sin(wsAng), Math.cos(wsAng));
  const wsMat = new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.035, metalness: 0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, envMapIntensity: 1.4 });
  const ws = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 0.96), wsMat);
  ws.position.copy(wsBase).add(V(0, 0.29, 0.38)); ws.rotation.x = wsAng; ws.renderOrder = 10; group.add(ws);

  // ghost image of the dash top in the glass (reflection about the windshield plane)
  const n = wsNormal, P = wsBase;
  const refl = new THREE.Matrix4().set(
    1 - 2 * n.x * n.x, -2 * n.x * n.y, -2 * n.x * n.z, 2 * n.dot(P) * n.x,
    -2 * n.y * n.x, 1 - 2 * n.y * n.y, -2 * n.y * n.z, 2 * n.dot(P) * n.y,
    -2 * n.z * n.x, -2 * n.z * n.y, 1 - 2 * n.z * n.z, 2 * n.dot(P) * n.z,
    0, 0, 0, 1);
  const ghostMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.05, 0.034, 0.022), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const ghost = new THREE.Mesh(dash.geometry, ghostMat);
  ghost.matrixAutoUpdate = false; ghost.matrix.copy(refl); ghost.renderOrder = 11; group.add(ghost);

  const fill = new THREE.PointLight(0xffc49a, 5.0, 3.4, 2); fill.position.set(0.15, 1.3, -0.1); group.add(fill);
  const skyFill = new THREE.PointLight(0xd8e4ff, 4.0, 2.8, 2); skyFill.position.set(-0.25, 1.4, -0.62); group.add(skyFill);
  group.traverse((o) => { if (o.isMesh && o !== hood) o.receiveShadow = o.receiveShadow || o.material === leather || o.material === leatherSoft || o.material === plastic; });

  group.traverse((o) => { if (o.isMesh) shadowers.push(o); });
  return { group, wheelSpin: cp.wheelSpin, setGauges: cp.setGauges, setScreen: cp.setScreen, updateArms: cp.updateArms, paint, ghostMat, wsMat };
}
