import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GLSL_NOISE, SKY_VERT, SKY_FRAG } from './shaders.js';
import { Terrain, groundHeight, roadDist, roadSide, hash2, fbm, vnoise } from './terrain.js';

export const U = {
  uTime: { value: 0 },
  uSunView: { value: new THREE.Vector3(0, 0, 1) },
  uSunCol: { value: new THREE.Vector3(1, 0.6, 0.3) },
};

const rnd = (() => { let s = 1337; return () => ((s = (Math.imul(s, 1664525) + 1013904223) | 0) >>> 0) / 4294967296; })();

function canvasTex(w, h, draw, { srgb = true, repeat = false, aniso = 8 } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

/* ------------------------------------------------------------------ textures */
function leafTexture() {
  return canvasTex(256, 256, (g) => {
    for (let i = 0; i < 110; i++) {
      const x = 20 + rnd() * 216, y = 20 + rnd() * 216, a = rnd() * Math.PI;
      const L = 16 + rnd() * 16, W = 6 + rnd() * 6;
      const l = 62 + rnd() * 34;
      g.fillStyle = `hsl(${85 + rnd() * 30},${22 + rnd() * 20}%,${l}%)`;
      g.save(); g.translate(x, y); g.rotate(a);
      g.beginPath(); g.ellipse(0, 0, L, W, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1; g.beginPath(); g.moveTo(-L, 0); g.lineTo(L, 0); g.stroke();
      g.restore();
    }
  });
}
function tuftTexture() {
  // a clump of pine needle tufts on twigs, seen from outside the crown
  return canvasTex(256, 256, (g, w, h) => {
    const cx = w / 2, cy = h / 2, tufts = [];
    for (let i = 0; i < 26; i++) { const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * 86; tufts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.85]); }
    g.lineCap = 'round';
    g.strokeStyle = '#3b2c1e'; g.lineWidth = 3.5;
    for (const [x, y] of tufts) { g.beginPath(); g.moveTo(cx + (x - cx) * 0.3, cy + 40 + (y - cy) * 0.2); g.quadraticCurveTo(cx + (x - cx) * 0.6, y + 14, x, y); g.stroke(); }
    for (const pass of [0, 1, 2]) for (const [x, y] of tufts) {
      const n = pass === 2 ? 14 : 26;
      for (let k = 0; k < n; k++) {
        const a = rnd() * Math.PI * 2, L = (pass === 2 ? 14 : 20) + rnd() * 20;
        const l = pass === 0 ? 13 + rnd() * 8 : pass === 1 ? 20 + rnd() * 12 : 34 + rnd() * 14;
        g.strokeStyle = `hsl(${88 + rnd() * 28},${30 + rnd() * 22}%,${l}%)`; g.lineWidth = pass === 2 ? 1.6 : 2.6;
        g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * L * 0.5, y + Math.sin(a) * L * 0.5 - 4, x + Math.cos(a) * L, y + Math.sin(a) * L * 0.8 + 3); g.stroke();
      }
      g.fillStyle = `hsl(${95 + rnd() * 20},35%,${15 + rnd() * 8}%)`; g.beginPath(); g.arc(x, y, 6, 0, Math.PI * 2); g.fill();
    }
  });
}
function grassTexture() {
  return canvasTex(128, 128, (g, w, h) => {
    for (let i = 0; i < 38; i++) {
      const x0 = 8 + rnd() * (w - 16), tipx = x0 + (rnd() - 0.5) * 46, tipy = 6 + rnd() * 50;
      const gr = g.createLinearGradient(0, h, 0, tipy);
      gr.addColorStop(0, `hsl(${62 + rnd() * 20},45%,${20 + rnd() * 10}%)`);
      gr.addColorStop(1, `hsl(${44 + rnd() * 16},62%,${38 + rnd() * 12}%)`);
      g.fillStyle = gr; g.beginPath();
      g.moveTo(x0 - 3, h); g.quadraticCurveTo(x0 + (tipx - x0) * 0.2, h * 0.5, tipx, tipy); g.quadraticCurveTo(x0 + (tipx - x0) * 0.4 + 2, h * 0.55, x0 + 3, h); g.fill();
    }
  });
}
function barkTexture() {
  return canvasTex(128, 256, (g, w, h) => {
    g.fillStyle = '#4d4034'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 700; i++) {
      const x = rnd() * w, y = rnd() * h, l = 6 + rnd() * 40;
      const v = 20 + rnd() * 45; g.strokeStyle = `rgba(${v + 25},${v + 15},${v},${0.15 + rnd() * 0.4})`;
      g.lineWidth = 1 + rnd() * 2; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5) * 3, y + l); g.stroke();
    }
  }, { repeat: true });
}

/* ------------------------------------------------------------------ geometry builders */
class GeoBuilder {
  constructor() { this.p = []; this.n = []; this.uv = []; this.s = []; this.i = []; }
  card(c, u, v, hu, hv, nrm, sway) {
    for (const flip of [false, true]) {
      const b = this.p.length / 3;
      const cs = [[-1, -1, 0, 0], [1, -1, 1, 0], [1, 1, 1, 1], [-1, 1, 0, 1]];
      for (const [a, bb, tu, tv] of cs) {
        this.p.push(c.x + u.x * hu * a + v.x * hv * bb, c.y + u.y * hu * a + v.y * hv * bb, c.z + u.z * hu * a + v.z * hv * bb);
        this.n.push(nrm.x, nrm.y, nrm.z); this.uv.push(tu, tv);
        this.s.push(sway * (0.55 + 0.45 * Math.max(0, bb * 0.5 + 0.5)));
      }
      if (!flip) this.i.push(b, b + 1, b + 2, b, b + 2, b + 3); else this.i.push(b, b + 2, b + 1, b, b + 3, b + 2);
    }
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('aSway', new THREE.Float32BufferAttribute(this.s, 1));
    g.setIndex(this.i);
    return g;
  }
}
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

/* Mediterranean (black / Calabrian) pine: tall bare trunk with a slight lean, a few upswept
   limbs in the top half, and the foliage gathered in flattened tufted clumps at the limb ends. */
function medPine(H) {
  const lean = V3((rnd() - 0.5) * 1.1, 0, (rnd() - 0.5) * 1.1), ph = rnd() * 6;
  const axis = (y) => { const t = y / H; return V3(lean.x * t * t + 0.18 * Math.sin(t * 4 + ph), y, lean.z * t * t + 0.18 * Math.cos(t * 3.4 + ph)); };
  const trunk = new THREE.CylinderGeometry(0.07, 0.3, H, 10, 16, true); trunk.translate(0, H / 2, 0);
  const tp = trunk.attributes.position;
  for (let i = 0; i < tp.count; i++) { const y = tp.getY(i), a = axis(y); const flare = 1 + 0.5 * Math.exp(-y * 2.2); tp.setXYZ(i, tp.getX(i) * flare + a.x, y, tp.getZ(i) * flare + a.z); }
  trunk.computeVertexNormals();
  const parts = [trunk], b = new GeoBuilder(), clumps = [];
  const nL = 6 + Math.floor(rnd() * 4);
  for (let k = 0; k < nL; k++) {
    const t = 0.52 + 0.42 * (k / (nL - 1)) + (rnd() - 0.5) * 0.04, y = t * H;
    const ang = k * 2.4 + rnd() * 0.9, el = 0.35 + rnd() * 0.45;
    const len = (1.6 + rnd() * 2.0) * (1.15 - 0.55 * (t - 0.52) / 0.42);
    const base = axis(y), dir = V3(Math.cos(ang) * Math.cos(el), Math.sin(el), Math.sin(ang) * Math.cos(el));
    const end = base.clone().addScaledVector(dir, len);
    const g = new THREE.CylinderGeometry(0.03, 0.09 * (1.2 - t * 0.6), len, 6, 1, true);
    g.translate(0, len / 2, 0); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V3(0, 1, 0), dir)); g.translate(base.x, base.y, base.z);
    parts.push(g);
    clumps.push([end.clone().add(V3(0, 0.25, 0)), 1.15 + rnd() * 0.6]);
    if (len > 1.9) clumps.push([base.clone().addScaledVector(dir, len * 0.5).add(V3(0, 0.4, 0)), 0.9 + rnd() * 0.4]);
  }
  const top = axis(H); clumps.push([top.clone().add(V3(0, 0.2, 0)), 1.25 + rnd() * 0.35]);
  for (const [c, r] of clumps) {
    const n = Math.round(14 + r * 11);
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2, e = (rnd() * 1.6 - 0.45);
      const dir = V3(Math.cos(a) * Math.cos(e), Math.sin(e) * 0.75, Math.sin(a) * Math.cos(e)).normalize();
      const pc = c.clone().addScaledVector(dir, r * (0.2 + rnd() * 0.6));
      pc.y = c.y + (pc.y - c.y) * 0.6;
      const ng = dir.clone().add(V3((rnd() - .5) * .6, 0.2 + (rnd() - .5) * .4, (rnd() - .5) * .6)).normalize();
      const u = new THREE.Vector3().crossVectors(ng, V3(0, 1, 0.001)).normalize(), v = new THREE.Vector3().crossVectors(ng, u).normalize();
      const nrm = dir.clone().add(V3(0, 0.45, 0)).normalize();
      const sz = r * (0.7 + rnd() * 0.35);
      b.card(pc, u, v, sz, sz * 0.8, nrm, 0.35 + 0.65 * (pc.y / H));
    }
  }
  return { trunk: mergeGeometries(parts), crown: b.build() };
}
function tubeGeo(rb, rt, h, seg = 9, ry = 6) { const g = new THREE.CylinderGeometry(rt, rb, h, seg, ry, true); g.translate(0, h / 2, 0); return g; }
/* ------------------------------------------------------------------ materials */
function patchSway(shader, amp) {
  shader.uniforms.uTime = U.uTime;
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\nattribute float aSway;\nuniform float uTime;`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
      vec3 ip=instanceMatrix[3].xyz;
      #else
      vec3 ip=vec3(0.0);
      #endif
      float ph=ip.x*0.173+ip.z*0.131;
      float gust=0.55+0.45*sin(uTime*0.45+ph*0.7)*sin(uTime*0.23+ph*0.31+1.7);
      float w=aSway*aSway*${amp.toFixed(3)};
      transformed.x+=(sin(uTime*1.35+ph)+0.35*sin(uTime*3.1+ph*2.3))*w*gust;
      transformed.z+=(sin(uTime*1.1+ph*1.7+1.3)+0.3*sin(uTime*2.6+ph))*w*gust*0.8;
      transformed.y+=sin(uTime*2.0+ph)*w*0.1;
      transformed+=aSway*0.045*vec3(sin(uTime*6.3+transformed.y*2.7+ph),sin(uTime*5.1+transformed.x*3.1),sin(uTime*7.1+transformed.z*2.3+ph*3.0));`);
}
function foliageMaterial(map, { amp = 0.34, trans = 1.0, rough = 0.62 } = {}) {
  const m = new THREE.MeshPhysicalMaterial({ map, roughness: rough, metalness: 0, specularIntensity: 0.1, alphaTest: 0.5, alphaToCoverage: true });
  m.onBeforeCompile = (sh) => {
    patchSway(sh, amp);
    sh.uniforms.uSunView = U.uSunView; sh.uniforms.uSunCol = U.uSunCol;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform vec3 uSunView; uniform vec3 uSunCol;`)
      .replace('#include <opaque_fragment>', `
        vec3 fDir=-normalize(vViewPosition);
        float back=pow(clamp(dot(uSunView,fDir),0.0,1.0),3.0);
        outgoingLight+=diffuseColor.rgb*diffuseColor.rgb*uSunCol*back*${trans.toFixed(2)}*0.5;
        #include <opaque_fragment>`);
  };
  return m;
}
function depthFor(map, amp) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: 0.5 });
  m.onBeforeCompile = (sh) => patchSway(sh, amp);
  return m;
}

export function makeGroundMaterial() {
  const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP=(modelMatrix*vec4(transformed,1.0)).xyz; vWN=normalize(mat3(modelMatrix)*objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWP; varying vec3 vWN;
${GLSL_NOISE}
float roadXg(float z){ return 18.0*sin(z*0.011)+7.0*sin(z*0.029+1.3); }
float roadDXg(float z){ return 18.0*0.011*cos(z*0.011)+7.0*0.029*cos(z*0.029+1.3); }`)
      .replace('#include <map_fragment>', `
        vec3 wp=vWP;
        float cx=roadXg(wp.z); float sl=roadDXg(wp.z);
        float l=(wp.x-cx)/sqrt(1.0+sl*sl); float ad=abs(l);
        float distV=length(vViewPosition);
        float far=smoothstep(30.0,110.0,distV);
        float nLow=fbm(wp.xz*0.18);
        float n1=fbm3(wp.xz*0.9);
        float n2=fbm3(wp.xz*3.1+4.0)*(1.0-far*0.6)+0.5*far*0.6;
        float n3=mix(vnoise(wp.xz*11.0),0.5,far);
        float n4=mix(vnoise(wp.xz*37.0),0.5,far);
        float pathW=3.25+(nLow-0.5)*1.7;
        float path=1.0-smoothstep(pathW-0.9,pathW+0.55,ad);
        float rut=exp(-pow((ad-0.95)/0.30,2.0));
        float rutN=rut*(0.65+0.7*n1);
        float cgr=(1.0-smoothstep(0.05,0.7,ad))*smoothstep(0.32,0.58,n2);
        float pn=fbm(wp.xz*0.4+vec2(7.3,2.1));
        float pud=smoothstep(0.72,0.75,pn+rut*0.04)*path*(0.2+0.8*rut);
        float wet=clamp(path*smoothstep(0.66,0.8,pn)*0.25+pud,0.0,1.0);
        // pale limestone gravel: fines, pebbles and darker grit, compacted in the wheel tracks
        vec3 dirt=mix(vec3(0.30,0.27,0.22),vec3(0.42,0.38,0.31),n1)*(0.82+0.36*n2);
        float peb=smoothstep(0.68,0.86,n3*0.55+n4*0.6);
        dirt=mix(dirt,vec3(0.55,0.52,0.46),peb*0.7);
        dirt=mix(dirt,vec3(0.16,0.14,0.11),smoothstep(0.78,0.95,(1.0-n4)*0.7+n3*0.4)*0.6);
        dirt*=mix(1.0,0.86,rutN*0.8);
        // off-road: pine-needle litter, dry grass, and bare reddish soil + rock on steep cut banks
        float steep=smoothstep(0.06,0.22,1.0-vWN.y);
        vec3 grass=mix(vec3(0.085,0.08,0.035),vec3(0.19,0.16,0.075),n1)*(0.75+0.5*n2);
        vec3 litter=mix(vec3(0.1,0.06,0.03),vec3(0.2,0.12,0.055),n2)*(0.75+0.5*n3);
        vec3 soil=mix(vec3(0.24,0.135,0.07),vec3(0.36,0.22,0.12),n1)*(0.8+0.4*n2);
        soil=mix(soil,vec3(0.45,0.42,0.37),smoothstep(0.62,0.8,n3*0.6+n1*0.5)*0.75);
        soil=mix(soil,vec3(0.1,0.07,0.05),smoothstep(0.8,0.95,n4)*0.5);
        float litM=smoothstep(0.4,0.62,fbm3(wp.xz*0.3+9.0));
        vec3 forest=mix(grass,litter,litM);
        forest=mix(forest,vec3(0.05,0.07,0.03),smoothstep(0.58,0.72,n1)*0.5);
        forest=mix(forest,soil,max(steep,smoothstep(0.6,0.72,fbm3(wp.xz*0.12-3.0))*0.3));
        vec3 alb=mix(forest,dirt,path);
        alb=mix(alb,grass*0.85,cgr*path*0.8);
        alb*=mix(1.0,0.55,wet);
        alb=mix(alb,vec3(0.03,0.025,0.02),pud);
        diffuseColor.rgb=alb;
        float gRough=mix(0.93,0.82,path*0.0);
        gRough=mix(gRough,0.55,wet*0.75);
        gRough=mix(gRough,0.07,pud);
        float Hh=-0.06*rutN*path+0.05*(n2-0.5)+0.016*(n3-0.5)+0.03*peb*path;
        Hh=mix(Hh,-0.07,pud);
      `)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=gRough;')
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        { float gSpec=mix(0.08,1.0,clamp(wet*0.9+pud,0.0,1.0)); material.specularColor*=gSpec; material.specularF90*=gSpec; }`)
      .replace('#include <normal_fragment_maps>', `
        #include <normal_fragment_maps>
        {
          float bf=1.0-smoothstep(25.0,95.0,distV);
          vec3 sX=dFdx(-vViewPosition), sY=dFdy(-vViewPosition);
          vec3 R1=cross(sY,normal), R2=cross(normal,sX);
          float fDet=dot(sX,R1);
          vec3 vGrad=sign(fDet)*(dFdx(Hh)*R1+dFdy(Hh)*R2)*bf;
          normal=normalize(abs(fDet)*normal-vGrad);
        }`);
  };
  return m;
}

/* ------------------------------------------------------------------ the forest world */
export class World {
  constructor(scene, sunDir) {
    this.scene = scene;
    this.sunDir = sunDir;
    this.terrain = new Terrain(makeGroundMaterial());
    scene.add(this.terrain.mesh);

    const leafT = leafTexture(), tuftT = tuftTexture(), grassT = grassTexture(), barkT = barkTexture();
    this.trees = [];
    this.maxTrees = 700;

    const mk = (geo, mat, count, cast = true) => {
      const im = new THREE.InstancedMesh(geo, mat, count);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.frustumCulled = false; im.castShadow = cast; im.receiveShadow = true; im.count = 0;
      // instanceColor must exist before first render
      im.setColorAt(0, new THREE.Color(1, 1, 1));
      scene.add(im); return im;
    };
    const barkMat = new THREE.MeshStandardMaterial({ map: barkT, roughness: 0.92, color: 0xd8c8b8 });
    barkT.repeat.set(1, 4);
    const crownMat = foliageMaterial(tuftT, { amp: 0.2, trans: 0.5, rough: 0.72 }), crownDepth = depthFor(tuftT, 0.2);
    const A = medPine(14.5), B = medPine(12.5);
    this.bTrunk = mk(B.trunk, barkMat, this.maxTrees);
    this.bCanopy = mk(B.crown, crownMat, this.maxTrees); this.bCanopy.customDepthMaterial = crownDepth;
    this.pTrunk = mk(A.trunk, barkMat, this.maxTrees);
    this.pCanopy = mk(A.crown, crownMat, this.maxTrees); this.pCanopy.customDepthMaterial = crownDepth;

    // grass tufts
    const gb = new GeoBuilder();
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI;
      const u = V3(Math.cos(a), 0, Math.sin(a));
      gb.card(V3(0, 0.3, 0), u, V3(0, 1, 0), 0.34, 0.3, V3(0, 1, 0).add(V3(Math.sin(a) * 0.2, 0, -Math.cos(a) * 0.2)).normalize(), 0.0);
    }
    const gg = gb.build();
    // sway weight for grass: top of the card moves most
    const pos = gg.attributes.position, sw = gg.attributes.aSway;
    for (let i = 0; i < pos.count; i++) sw.setX(i, Math.max(0, (pos.getY(i) - 0.0) / 0.6));
    const gm = foliageMaterial(grassT, { amp: 0.32, trans: 0.55, rough: 0.9 });
    this.maxGrass = 2600;
    this.grass = mk(gg, gm, this.maxGrass, false);
    this.grass.customDepthMaterial = depthFor(grassT, 0.32);

    // undergrowth bushes
    const bb = new GeoBuilder();
    for (let i = 0; i < 52; i++) {
      let p; do { p = V3(rnd() * 2 - 1, (rnd() * 2 - 1) * 0.7, rnd() * 2 - 1); } while (p.lengthSq() > 1);
      const c = V3(p.x * 0.95, p.y * 0.6 + 0.62, p.z * 0.95);
      const out = p.clone().normalize().add(V3(0, 0.35, 0)).normalize();
      const ng = out.clone().add(V3(rnd() - .5, rnd() - .5, rnd() - .5).multiplyScalar(0.8)).normalize();
      const u = new THREE.Vector3().crossVectors(ng, V3(0, 1, 0.001)).normalize(), v = new THREE.Vector3().crossVectors(ng, u).normalize();
      const sz = 0.42 + rnd() * 0.3;
      bb.card(c, u, v, sz, sz, out, 0.35 + 0.65 * (c.y / 1.3));
    }
    this.maxBush = 1400;
    this.bush = mk(bb.build(), foliageMaterial(leafT, { amp: 0.22, trans: 1.0 }), this.maxBush);
    this.bush.customDepthMaterial = depthFor(leafT, 0.22);
    // rocks
    const rg = new THREE.IcosahedronGeometry(0.5, 2);
    const rp = rg.attributes.position;
    for (let i = 0; i < rp.count; i++) {
      const x = rp.getX(i), y = rp.getY(i), z = rp.getZ(i), l = Math.hypot(x, y, z);
      const k = 0.5 + (vnoise(x * 3.1 + 7, z * 3.1 + y * 2.3) - 0.5) * 0.42;
      rp.setXYZ(i, x / l * k, y / l * k * 0.7, z / l * k);
    }
    rg.computeVertexNormals();
    this.maxRock = 700;
    this.rocks = mk(rg, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.93, metalness: 0 }), this.maxRock);
    this.lastProp = { x: 1e9, z: 1e9 };

    // far ridges, silhouetted in haze
    this.ridges = [];
    for (const [R, hgt, seed, col] of [[780, 70, 3, 0x050809], [1250, 130, 11, 0x07090b]]) {
      const seg = 160, g = new THREE.BufferGeometry();
      const P = [], I = [];
      for (let i = 0; i <= seg; i++) {
        const a = (i / seg) * Math.PI * 2;
        const h = 18 + hgt * (fbm(Math.cos(a) * 2.2 + seed, Math.sin(a) * 2.2 + seed, 4) * 1.3 - 0.1);
        P.push(Math.cos(a) * R, -60, Math.sin(a) * R, Math.cos(a) * R, h, Math.sin(a) * R);
        if (i < seg) { const b = i * 2; I.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
      }
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide }));
      m.frustumCulled = false; scene.add(m); this.ridges.push(m);
    }

    this.lastTree = { x: 1e9, z: 1e9 };
    this.lastGrass = { x: 1e9, z: 1e9 };
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler(); this._c = new THREE.Color();
  }

  update(px, pz, camPos) {
    this.terrain.update(px, pz);
    for (const r of this.ridges) r.position.set(camPos.x, 0, camPos.z);
    if (Math.hypot(px - this.lastTree.x, pz - this.lastTree.z) > 10) this.rebuildTrees(px, pz);
    if (Math.hypot(px - this.lastGrass.x, pz - this.lastGrass.z) > 6) this.rebuildGrass(px, pz);
    if (Math.hypot(px - this.lastProp.x, pz - this.lastProp.z) > 8) this.rebuildProps(px, pz);
  }

  rebuildTrees(px, pz) {
    this.lastTree = { x: px, z: pz };
    const cell = 9.5, R = 230, i0 = Math.floor((px - R) / cell), i1 = Math.floor((px + R) / cell);
    const j0 = Math.floor((pz - R) / cell), j1 = Math.floor((pz + R) / cell);
    let nb = 0, np = 0; this.trees.length = 0;
    const m = this._m, q = this._q, e = this._e, col = this._c;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = (i + 0.1 + 0.8 * hash2(i, j + 101)) * cell, z = (j + 0.1 + 0.8 * hash2(i + 77, j)) * cell;
      if ((x - px) ** 2 + (z - pz) ** 2 > R * R) continue;
      const d = roadDist(x, z);
      if (d < 6.2) continue;
      const patch = 0.45 + 1.2 * fbm(x * 0.011 + 40, z * 0.011 - 20, 3);
      const p = (0.12 + 0.45 * Math.min(1, (d - 6.2) / 30)) * patch;
      if (hash2(i * 3 + 1, j * 5 + 2) > p) continue;
      const kind = hash2(i - 9, j + 31) < 0.5 ? 0 : 1;
      const sc = 0.7 + 0.6 * hash2(i + 5, j - 7);
      const y = groundHeight(x, z) - 0.08;
      e.set(0, hash2(i, j) * 6.283, (hash2(i + 2, j + 9) - 0.5) * 0.05);
      q.setFromEuler(e);
      m.compose(V3(x, y, z), q, V3(sc * (0.9 + 0.2 * hash2(i, j + 4)), sc, sc * (0.9 + 0.2 * hash2(i + 8, j))));
      const h = hash2(i + 300, j - 300);
      this.trees.push({ x, z, r: 0.28 * sc });
      if (kind === 0 && nb < this.maxTrees) {
        this.bTrunk.setMatrixAt(nb, m); this.bCanopy.setMatrixAt(nb, m);
        col.setRGB(1, 1, 1); this.bTrunk.setColorAt(nb, col);
        col.setHSL(0.24 + h * 0.04, 0.3 + 0.12 * h, 0.22 + 0.06 * h); col.multiplyScalar(1.25);
        this.bCanopy.setColorAt(nb, col); nb++;
      } else if (kind === 1 && np < this.maxTrees) {
        this.pTrunk.setMatrixAt(np, m); this.pCanopy.setMatrixAt(np, m);
        col.setHSL(0.25 + h * 0.05, 0.32 + 0.12 * h, 0.2 + 0.07 * h); col.multiplyScalar(1.25);
        this.pCanopy.setColorAt(np, col); np++;
      }
    }
    this.bTrunk.count = this.bCanopy.count = nb; this.bTrunk.instanceColor.needsUpdate = true; this.pTrunk.count = this.pCanopy.count = np;
    for (const o of [this.bTrunk, this.bCanopy, this.pTrunk, this.pCanopy]) {
      o.instanceMatrix.needsUpdate = true; if (o.instanceColor) o.instanceColor.needsUpdate = true;
    }
  }

  rebuildProps(px, pz) {
    this.lastProp = { x: px, z: pz };
    const cell = 4.5, R = 90, i0 = Math.floor((px - R) / cell), i1 = Math.floor((px + R) / cell);
    const j0 = Math.floor((pz - R) / cell), j1 = Math.floor((pz + R) / cell);
    let nb = 0, nr = 0; const m = this._m, q = this._q, e = this._e, col = this._c;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = (i + hash2(i + 3, j + 17)) * cell, z = (j + hash2(i - 5, j + 2)) * cell;
      if ((x - px) ** 2 + (z - pz) ** 2 > R * R) continue;
      const d = roadDist(x, z), ls = roadSide(x, z);
      const h = hash2(i * 13 + 5, j * 7 + 1);
      const bank = ls < -4.6 && ls > -30;
      e.set(hash2(i + 1, j) * 0.6, hash2(i, j + 90) * 6.283, hash2(i, j + 1) * 0.5); q.setFromEuler(e);
      if (bank && h > 0.55 && nr < this.maxRock) {
        // limestone outcrops poking out of the cut bank
        const s = 0.3 + 1.5 * hash2(i + 21, j - 9) ** 2;
        m.compose(V3(x, groundHeight(x, z) - 0.1 * s, z), q, V3(s * (0.8 + 0.7 * hash2(i, j + 6)), s * 0.9, s * (0.8 + 0.5 * hash2(i + 6, j))));
        this.rocks.setMatrixAt(nr, m);
        const g = 0.42 + 0.2 * hash2(i + 3, j + 3); col.setRGB(g * 1.04, g, g * 0.92); this.rocks.setColorAt(nr, col); nr++;
      } else if (d > 4.6 && h < 0.26 + 0.12 * Math.min(1, (d - 4) / 30) && nb < this.maxBush) {
        const s = 0.7 + 1.0 * hash2(i + 8, j + 8);
        m.compose(V3(x, groundHeight(x, z) - 0.05, z), q, V3(s, s * 0.9, s));
        this.bush.setMatrixAt(nb, m);
        col.setHSL(0.26 - 0.05 * hash2(i, j + 44) ** 2, 0.42, 0.2 + 0.08 * hash2(i + 2, j)); col.multiplyScalar(1.3); this.bush.setColorAt(nb, col); nb++;
      } else if (d > 3.8 && h > 0.86 && nr < this.maxRock) {
        const s = 0.35 + 1.1 * hash2(i + 21, j - 9) ** 2;
        m.compose(V3(x, groundHeight(x, z) + 0.05 * s, z), q, V3(s * (0.8 + 0.6 * hash2(i, j + 6)), s, s * (0.8 + 0.5 * hash2(i + 6, j))));
        this.rocks.setMatrixAt(nr, m);
        const g = 0.36 + 0.22 * hash2(i + 3, j + 3); col.setRGB(g * 1.04, g, g * 0.92); this.rocks.setColorAt(nr, col); nr++;
      }
    }
    this.bush.count = nb; this.rocks.count = nr;
    for (const o of [this.bush, this.rocks]) { o.instanceMatrix.needsUpdate = true; o.instanceColor.needsUpdate = true; }
  }

  rebuildGrass(px, pz) {
    this.lastGrass = { x: px, z: pz };
    const cell = 2.4, R = 62, i0 = Math.floor((px - R) / cell), i1 = Math.floor((px + R) / cell);
    const j0 = Math.floor((pz - R) / cell), j1 = Math.floor((pz + R) / cell);
    let n = 0; const m = this._m, q = this._q, e = this._e, col = this._c;
    for (let j = j0; j <= j1 && n < this.maxGrass; j++) for (let i = i0; i <= i1 && n < this.maxGrass; i++) {
      const x = (i + hash2(i, j + 5)) * cell, z = (j + hash2(i + 9, j)) * cell;
      if ((x - px) ** 2 + (z - pz) ** 2 > R * R) continue;
      const d = roadDist(x, z);
      const wid = d < 2.6 ? 0.06 : d < 4.2 ? 0.4 : 0.55;   // sparse in the wheel ruts, lush on the verge
      if (hash2(i * 7, j * 3) > wid) continue;
      if (d < 3.0 && Math.abs(d - 0.0) > 0.7 && d > 0.9 && d < 1.7) continue; // keep the ruts clean
      const s = 0.8 + 1.1 * hash2(i, j - 3);
      e.set(0, hash2(i + 3, j) * 6.283, 0); q.setFromEuler(e);
      m.compose(V3(x, groundHeight(x, z) - 0.02, z), q, V3(s, s * (0.8 + 0.6 * hash2(i, j + 8)), s));
      this.grass.setMatrixAt(n, m);
      col.setHSL(0.11 + 0.06 * hash2(i, j + 2), 0.5, 0.26 + 0.14 * hash2(i + 1, j + 1)); this.grass.setColorAt(n, col);
      n++;
    }
    this.grass.count = n; this.grass.instanceMatrix.needsUpdate = true; this.grass.instanceColor.needsUpdate = true;
  }
}

/* ------------------------------------------------------------------ sky + env */
export function makeSkyMesh(sunDir, { env = false, uTime } = {}) {
  const mat = new THREE.ShaderMaterial({
    vertexShader: SKY_VERT, fragmentShader: SKY_FRAG,
    uniforms: { uSunDir: { value: sunDir }, uTime: uTime || { value: 0 }, uSunDisc: { value: 5200 }, uSkyGain: { value: 0.5 } },
    depthWrite: false, depthTest: true, side: THREE.BackSide, defines: env ? { ENV: 1 } : {},
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), mat);
  mesh.frustumCulled = false; mesh.renderOrder = 999;
  return mesh;
}

/* ------------------------------------------------------------------ dust motes (cabin + outdoor) */
const MOTE_VERT = /* glsl */ `
attribute vec4 aSeed;
uniform float uTime, uPx, uSpeed, uSize;
uniform vec3 uSunL, uCar, uSpan;
uniform float uGroundY;
varying float vB;
void main(){
  vec3 p=position;
  float tw=0.6+0.4*sin(uTime*(0.7+aSeed.w*2.0)+aSeed.x*50.0);
  #ifdef CABIN
    p+=vec3(sin(uTime*0.23+aSeed.x*40.0),sin(uTime*0.31+aSeed.y*40.0)*0.5+0.0,sin(uTime*0.19+aSeed.z*40.0))*0.07;
    p.y+=sin(uTime*0.05+aSeed.z*30.0)*0.05;
    vec3 A=vec3(-0.80,1.20,-0.30); vec3 rel=p-A; float t=dot(rel,uSunL); vec3 perp=rel-uSunL*t; float dd=length(perp);
    float beam=smoothstep(0.62,0.10,dd)*smoothstep(0.15,-0.25,t);
    vec3 A2=vec3(-0.25,1.32,-0.65); rel=p-A2; t=dot(rel,uSunL); perp=rel-uSunL*t; dd=length(perp);
    beam=max(beam,0.8*smoothstep(0.55,0.08,dd)*smoothstep(0.15,-0.3,t));
    float flick=0.55+0.45*sin(uTime*(1.2+uSpeed*0.05)+dot(p,vec3(9.0,5.0,7.0)));
    vB=(0.06+beam*flick*3.2)*tw;
    vec4 mv=modelViewMatrix*vec4(p,1.0);
  #else
    vec3 q=position+vec3(sin(uTime*0.11+aSeed.x*30.0)*3.0,sin(uTime*0.17+aSeed.y*30.0)*1.2,sin(uTime*0.13+aSeed.z*30.0)*3.0)+vec3(uTime*0.35,0.0,uTime*0.1);
    q=mod(q-uCar+uSpan*0.5,uSpan)-uSpan*0.5;
    p=vec3(uCar.x+q.x,uGroundY+0.4+(q.y+uSpan.y*0.5),uCar.z+q.z);
    vec4 mv=viewMatrix*vec4(p,1.0);
    vec3 vd=normalize(mv.xyz);
    float fs=pow(max(dot(vd,uSunL),0.0),5.0);
    float dist=length(mv.xyz);
    vB=(0.15+3.5*fs)*tw*smoothstep(55.0,8.0,dist);
  #endif
  gl_Position=projectionMatrix*mv;
  gl_PointSize=clamp(uSize*(0.6+aSeed.w)*uPx/max(-mv.z,0.05),1.2,22.0);
}`;
const MOTE_FRAG = /* glsl */ `
varying float vB;
void main(){
  float r=length(gl_PointCoord-0.5)*2.0;
  float a=1.0-smoothstep(0.0,1.0,r); a*=a;
  gl_FragColor=vec4(vec3(1.0,0.74,0.48)*min(vB,2.0)*1.6,a);
}`;
export function makeMotes({ count, cabin, span = new THREE.Vector3(70, 7, 70) }) {
  const pos = new Float32Array(count * 3), seed = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    if (cabin) { pos[i * 3] = -0.95 + Math.random() * 1.9; pos[i * 3 + 1] = 0.95 + Math.random() * 0.55; pos[i * 3 + 2] = -1.1 + Math.random() * 1.7; }
    else { pos[i * 3] = Math.random() * span.x; pos[i * 3 + 1] = Math.random() * span.y; pos[i * 3 + 2] = Math.random() * span.z; }
    seed[i * 4] = Math.random(); seed[i * 4 + 1] = Math.random(); seed[i * 4 + 2] = Math.random(); seed[i * 4 + 3] = Math.random();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  const mat = new THREE.ShaderMaterial({
    vertexShader: MOTE_VERT, fragmentShader: MOTE_FRAG, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, defines: cabin ? { CABIN: 1 } : {},
    uniforms: {
      uTime: U.uTime, uPx: { value: 800 }, uSpeed: { value: 0 }, uSize: { value: cabin ? 0.0085 : 0.03 },
      uSunL: { value: new THREE.Vector3(0, 0, 1) }, uCar: { value: new THREE.Vector3() }, uSpan: { value: span }, uGroundY: { value: 0 },
    },
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false; pts.renderOrder = 5;
  return pts;
}
