import * as THREE from 'three';
import { FS_VERT, FOG_FRAG, BRIGHT_FRAG, BLUR_FRAG, DOF_FRAG, COMP_FRAG } from './shaders.js';

function dirtTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 220; i++) {                 // dust & pollen spots
    const x = Math.random() * 512, y = Math.random() * 512, r = 1 + Math.random() * 9 * Math.random();
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    const a = 0.1 + Math.random() * 0.5; gr.addColorStop(0, `rgba(255,255,255,${a})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  g.lineCap = 'round';
  for (let i = 0; i < 26; i++) {                  // wiper arcs / smears
    g.strokeStyle = `rgba(255,255,255,${0.04 + Math.random() * 0.1})`; g.lineWidth = 6 + Math.random() * 26;
    g.beginPath(); const cx = 100 + Math.random() * 320, cy = 560 + Math.random() * 120, R = 280 + Math.random() * 260, a = 3.6 + Math.random() * 0.7;
    g.arc(cx, cy, R, a, a + 0.3 + Math.random() * 0.8); g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace; return t;
}

export class Post {
  constructor(renderer) {
    this.r = renderer;
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.tri = new THREE.Mesh(g, null); this.tri.frustumCulled = false;
    this.fs = new THREE.Scene(); this.fs.add(this.tri);
    const mk = (frag, uniforms) => new THREE.ShaderMaterial({ vertexShader: FS_VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false });
    const T = () => ({ value: null });
    this.mFog = mk(FOG_FRAG, { tScene: T(), tDepth: T(), uInvProj: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() }, uNear: { value: 0.05 }, uFar: { value: 3000 }, uDensity: { value: 0.0036 }, uGain: { value: 1.0 }, uGroundY: { value: 0 }, uCamY: { value: 0 }, uSunDir: { value: new THREE.Vector3() } });
    this.mBright = mk(BRIGHT_FRAG, { tSrc: T(), uTexel: { value: new THREE.Vector2() }, uThresh: { value: 7 } });
    this.mBlur = mk(BLUR_FRAG, { tSrc: T(), uDir: { value: new THREE.Vector2() } });
    this.mDof = mk(DOF_FRAG, { tSrc: T(), tDepth: T(), uRes: { value: new THREE.Vector2() }, uNear: { value: 0.05 }, uFar: { value: 3000 }, uFocus: { value: 30 }, uAperture: { value: 3.0 }, uMaxCoc: { value: 7 } });
    this.mComp = mk(COMP_FRAG, {
      tSrc: T(), tDepth: T(), tBloom: T(), tS1: T(), tS2: T(), tS3: T(), tS4: T(), tDirt: { value: dirtTexture() },
      uRes: { value: new THREE.Vector2() }, uSun: { value: new THREE.Vector2(0.5, 0.5) }, uSunCol: { value: new THREE.Vector3(1, 0.6, 0.3) },
      uTime: { value: 0 }, uAspect: { value: 1.78 }, uExposure: { value: 1 }, uFade: { value: 0 }, uLetter: { value: 0 }, uGrain: { value: 0.05 },
      uCA: { value: 0.0035 }, uSunVis: { value: 0 }, uRays: { value: 1 }, uStreak: { value: 1 }, uBloomK: { value: 1 }, uHeadlight: { value: 0 }, uMotion: { value: 0 },
    });
    this.w = 0; this.h = 0;
  }
  rt(w, h, extra = {}) {
    return new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, ...extra });
  }
  resize(w, h) {
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    for (const k of ['scene', 'fog', 'dof', 'b', 's1', 's2', 's3', 's4', 'p', 'q']) if (this[k]) this[k].dispose();
    const depth = new THREE.DepthTexture(w, h); depth.type = THREE.UnsignedIntType; depth.minFilter = depth.magFilter = THREE.NearestFilter;
    this.scene = this.rt(w, h, { depthBuffer: true, depthTexture: depth, samples: 4 });
    this.fog = this.rt(w, h); this.dof = this.rt(w, h);
    const qw = Math.max(2, w >> 2), qh = Math.max(2, h >> 2);
    this.qw = qw; this.qh = qh;
    this.b = this.rt(qw, qh); this.s1 = this.rt(qw, qh); this.s2 = this.rt(qw, qh); this.s3 = this.rt(qw, qh); this.s4 = this.rt(qw, qh); this.p = this.rt(qw, qh); this.q = this.rt(qw, qh);
    this.mBright.uniforms.uTexel.value.set(1 / w, 1 / h);
    this.mDof.uniforms.uRes.value.set(w, h); this.mComp.uniforms.uRes.value.set(w, h);
    this.mComp.uniforms.uAspect.value = w / h;
  }
  pass(mat, target) {
    this.tri.material = mat; this.r.setRenderTarget(target); this.r.render(this.fs, this.cam);
  }
  blur(src, dst, dx, dy) {
    this.mBlur.uniforms.tSrc.value = src.texture;
    this.mBlur.uniforms.uDir.value.set(dx / this.qw, dy / this.qh);
    this.pass(this.mBlur, dst);
  }
  render(scene, camera, P) {
    const r = this.r;
    r.setRenderTarget(this.scene); r.clear(); r.render(scene, camera);

    const f = this.mFog.uniforms;
    f.tScene.value = this.scene.texture; f.tDepth.value = this.scene.depthTexture;
    f.uInvProj.value.copy(camera.projectionMatrixInverse); f.uCamWorld.value.copy(camera.matrixWorld);
    f.uNear.value = camera.near; f.uFar.value = camera.far; f.uDensity.value = P.fogDensity; f.uGain.value = P.fogGain;
    f.uGroundY.value = P.groundY; f.uCamY.value = camera.position.y; f.uSunDir.value.copy(P.sunDir);
    this.pass(this.mFog, this.fog);

    // flare sources
    this.mBright.uniforms.tSrc.value = this.fog.texture; this.mBright.uniforms.uThresh.value = P.flareThresh;
    this.pass(this.mBright, this.b);
    // anamorphic streak: horizontal-only cascade, each stride ~2.5x the last so the taps never show as a comb
    this.blur(this.b, this.s1, 1.5, 0); this.blur(this.s1, this.s2, 4, 0); this.blur(this.s2, this.s3, 10, 0); this.blur(this.s3, this.s4, 24, 0);
    // soft halation bloom: isotropic cascade
    this.blur(this.b, this.p, 1.2, 0); this.blur(this.p, this.q, 0, 1.2);
    this.blur(this.q, this.p, 3, 0); this.blur(this.p, this.q, 0, 3);
    this.blur(this.q, this.p, 7, 0); this.blur(this.p, this.q, 0, 7);

    const d = this.mDof.uniforms;
    d.tSrc.value = this.fog.texture; d.tDepth.value = this.scene.depthTexture;
    d.uNear.value = camera.near; d.uFar.value = camera.far; d.uFocus.value = P.focus;
    const sc = this.h / 1080;
    d.uAperture.value = P.aperture * sc; d.uMaxCoc.value = 7 * sc;
    this.pass(this.mDof, this.dof);

    const c = this.mComp.uniforms;
    c.tSrc.value = this.dof.texture; c.tDepth.value = this.scene.depthTexture; c.tBloom.value = this.q.texture;
    c.tS1.value = this.s1.texture; c.tS2.value = this.s2.texture; c.tS3.value = this.s3.texture; c.tS4.value = this.s4.texture;
    c.uTime.value = P.time % 100; c.uExposure.value = P.exposure; c.uFade.value = P.fade; c.uLetter.value = P.letterbox ? 1 : 0;
    c.uSun.value.set(P.sunUv.x, P.sunUv.y); c.uSunVis.value = P.sunVis; c.uSunCol.value.copy(P.sunCol);
    c.uGrain.value = P.grain; c.uCA.value = P.ca * (this.h / 1080 > 0 ? 1 : 1); c.uRays.value = P.rays; c.uStreak.value = P.streak; c.uBloomK.value = P.bloom; c.uMotion.value = P.motion;
    this.pass(this.mComp, null);
  }
}
