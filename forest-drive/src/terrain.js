import * as THREE from 'three';

export const ROAD_HALF = 3.5;

export function hash2(x, y) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}
export function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, y, oct = 4) {
  let s = 0, a = 0.5;
  for (let i = 0; i < oct; i++) { s += a * vnoise(x, y); x = x * 2.03 + 17.1; y = y * 2.03 + 9.2; a *= 0.5; }
  return s;
}
const sstep = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };

// The track is a smooth curve x = roadX(z). (The GLSL ground shader uses the same formula.)
export const roadX = (z) => 18 * Math.sin(z * 0.011) + 7 * Math.sin(z * 0.029 + 1.3);
export const roadDX = (z) => 18 * 0.011 * Math.cos(z * 0.011) + 7 * 0.029 * Math.cos(z * 0.029 + 1.3);
export const roadY = (z) => 2.2 * Math.sin(z * 0.0083 + 0.7) + 1.1 * Math.sin(z * 0.021);

/** lateral distance from the road centreline (metres, perpendicular-ish) */
export function roadDist(x, z) {
  const s = roadDX(z);
  return Math.abs(x - roadX(z)) / Math.sqrt(1 + s * s);
}

const ramp = (t) => (t > 0 ? Math.sqrt(t * t + 4) - 2 : 0);
/** signed lateral offset from the centreline; negative = driver's left (uphill bank) */
export function roadSide(x, z) { const s = roadDX(z); return (x - roadX(z)) / Math.sqrt(1 + s * s); }

export function groundHeight(x, z) {
  const d = roadDist(x, z), l = roadSide(x, z);
  // the track is cut into a hillside: steep bank rising on the left, slope falling away on the right
  const bankN = fbm(z * 0.013 + 31, 7.7, 2);
  const up = 30 * Math.tanh(ramp(-l - 4.4) * (0.72 + 0.4 * bankN) / 30);
  const down = -9 * Math.tanh(ramp(l - 5.2) * 0.2 / 9);
  const blend = sstep(4.5, 30, d);
  const big = (fbm(x * 0.006, z * 0.006, 4) - 0.45) * 2 * 15;
  const mid = (fbm(x * 0.021 + 5, z * 0.021 + 3, 3) - 0.5) * 2 * 2.2;
  const micro = (fbm(x * 0.17, z * 0.17, 2) - 0.5) * 0.14;
  const ditch = -0.3 * Math.exp(-Math.pow((-l - 4.6) / 0.9, 2));
  const crown = 0.1 * (1 - sstep(0, ROAD_HALF, d));
  const lumps = (fbm(x * 0.09 + 3, z * 0.09 - 5, 3) - 0.5) * 1.6 * sstep(5, 12, d);
  return roadY(z) + up + down + (big * 0.7 + mid) * blend + lumps + micro + ditch + crown;
}

export class Terrain {
  constructor(material) {
    this.N = 144;
    this.cell = 2;
    const N = this.N;
    const V = (N + 1) * (N + 1);
    this.pos = new Float32Array(V * 3);
    this.nrm = new Float32Array(V * 3);
    const idx = new Uint32Array(N * N * 6);
    let k = 0;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const a = j * (N + 1) + i, b = a + 1, c = a + (N + 1), d = c + 1;
      idx[k++] = a; idx[k++] = c; idx[k++] = b; idx[k++] = b; idx[k++] = c; idx[k++] = d;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nrm, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9);
    this.geo = g;
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.ix = 1e9; this.iz = 1e9;
    this.H = new Float32Array((N + 3) * (N + 3));
  }
  update(px, pz, force = false) {
    const cell = this.cell, N = this.N;
    const ix = Math.round(px / cell), iz = Math.round(pz / cell);
    if (!force && Math.abs(ix - this.ix) < 4 && Math.abs(iz - this.iz) < 4) return false;
    this.ix = ix; this.iz = iz;
    const M = N + 3, H = this.H;
    for (let j = 0; j < M; j++) {
      const wz = (iz + j - 1 - N / 2) * cell;
      for (let i = 0; i < M; i++) {
        const wx = (ix + i - 1 - N / 2) * cell;
        H[j * M + i] = groundHeight(wx, wz);
      }
    }
    for (let j = 0; j <= N; j++) {
      for (let i = 0; i <= N; i++) {
        const v = j * (N + 1) + i, h = (j + 1) * M + (i + 1);
        this.pos[v * 3] = (ix + i - N / 2) * cell;
        this.pos[v * 3 + 1] = H[h];
        this.pos[v * 3 + 2] = (iz + j - N / 2) * cell;
        const nx = H[h - 1] - H[h + 1], nz = H[h - M] - H[h + M], ny = 2 * cell;
        const l = 1 / Math.hypot(nx, ny, nz);
        this.nrm[v * 3] = nx * l; this.nrm[v * 3 + 1] = ny * l; this.nrm[v * 3 + 2] = nz * l;
      }
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.normal.needsUpdate = true;
    return true;
  }
}
