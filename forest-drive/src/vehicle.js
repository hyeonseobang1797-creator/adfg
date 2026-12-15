import { groundHeight, roadDist, roadX, roadDX, fbm, ROAD_HALF } from './terrain.js';

const G = 9.81;
const clamp = (x, a, b) => Math.min(Math.max(x, a), b);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// 2nd-order spring-damper that tracks a target with a little overshoot (suspension feel)
class Spring {
  constructor(k, c) { this.k = k; this.c = c; this.x = 0; this.v = 0; }
  step(target, dt) { const a = this.k * (target - this.x) - this.c * this.v; this.v += a * dt; this.x += this.v * dt; return this.x; }
}

export class Vehicle {
  constructor() {
    // geometry / mass
    this.m = 1500; this.Iz = 2600; this.a = 1.25; this.b = 1.45; this.L = 2.7; this.track = 1.56; this.R = 0.33;
    this.ratios = [0, 3.62, 2.19, 1.52, 1.14, 0.89, 0.72]; this.final = 3.7; this.revRatio = 3.4;
    // state
    this.x = 0; this.z = 0; this.yaw = 0; this.u = 0; this.vl = 0; this.r = 0;
    this.steer = 0; this.rpm = 900; this.gear = 1; this.throttle = 0; this.brake = 0;
    this.axL = 0; this.ayL = 0; this.slip = 0;
    this.heave = new Spring(120, 7.5); this.pitch = new Spring(95, 6.2); this.roll = new Spring(110, 6.8);
    this.y = 0; this.hit = 0; this.offroad = 0; this.rough = 0; this.fuel = 0.78; this.odo = 0;
    this.trees = [];
    this.reset(0, 0);
  }

  reset(z, yaw = 0) {
    this.z = z; this.x = roadX(z) + 1.4;
    this.yaw = Math.atan2(roadDX(z), 1);   // align with the road tangent
    this.u = 0; this.vl = 0; this.r = 0; this.steer = 0; this.gear = 1; this.rpm = 900;
    const y = this.sampleBody(); this.y = y.h;
    this.heave.x = y.h; this.heave.v = 0; this.pitch.x = y.pitch; this.pitch.v = 0; this.roll.x = y.roll; this.roll.v = 0;
  }

  bump(x, z) {
    const off = sstep(ROAD_HALF, ROAD_HALF + 2, roadDist(x, z));
    return (fbm(x * 2.3 + 11, z * 2.3 - 5, 2) - 0.5) * (0.035 + 0.1 * off) + (fbm(x * 0.7, z * 0.7, 2) - 0.5) * 0.05;
  }

  wheelHeights() {
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    const f = [-s, -c], l = [-c, s];
    const pt = (fwd, lat) => {
      const px = this.x + f[0] * fwd + l[0] * lat, pz = this.z + f[1] * fwd + l[1] * lat;
      return groundHeight(px, pz) + this.bump(px, pz);
    };
    const hw = this.track / 2;
    return { fl: pt(this.a, hw), fr: pt(this.a, -hw), rl: pt(-this.b, hw), rr: pt(-this.b, -hw) };
  }
  sampleBody() {
    const w = this.wheelHeights();
    const hf = (w.fl + w.fr) / 2, hr = (w.rl + w.rr) / 2;
    return {
      h: (hf * this.b + hr * this.a) / this.L,
      pitch: Math.atan2(hf - hr, this.L),
      roll: Math.atan2((w.fr + w.rr) / 2 - (w.fl + w.rl) / 2, this.track),
      rough: Math.abs(w.fl - w.fr) + Math.abs(w.rl - w.rr) + Math.abs(hf - hr) * 0.5,
    };
  }

  update(dt, inp) {
    const STEP = 1 / 120; this._acc = (this._acc || 0) + dt;
    let n = 0;
    while (this._acc >= STEP && n < 12) { this.sub(STEP, inp); this._acc -= STEP; n++; }
    if (n === 12) this._acc = 0;
  }

  sub(dt, inp) {
    const m = this.m, a = this.a, b = this.b;
    const d = roadDist(this.x, this.z);
    const off = sstep(ROAD_HALF - 0.2, ROAD_HALF + 1.2, d); this.offroad = off;
    const mu = 0.84 - 0.3 * off, crr = 0.016 + 0.07 * off;

    // --- inputs (keyboard smoothed)
    const thTarget = inp.throttle, brTarget = inp.brake;
    this.throttle += (thTarget - this.throttle) * Math.min(1, dt * 8);
    this.brake += (brTarget - this.brake) * Math.min(1, dt * 10);
    const sp = Math.abs(this.u);
    const maxSteer = 0.56 / (1 + Math.pow(sp / 15, 2));
    const stTarget = inp.steer * maxSteer;
    const k = Math.abs(stTarget) > Math.abs(this.steer) ? 5.5 : 9;
    this.steer += (stTarget - this.steer) * Math.min(1, dt * k);

    // --- drivetrain
    const wheelW = Math.abs(this.u) / this.R;
    const reverse = this.gear === -1;
    const ratio = reverse ? this.revRatio : this.ratios[this.gear];
    this.rpm += (Math.max(900, wheelW * ratio * this.final * 60 / (2 * Math.PI)) - this.rpm) * Math.min(1, dt * 12);
    if (!reverse) {
      if (this.rpm > 6300 && this.gear < 6 && this.throttle > 0.2) this.gear++;
      else if (this.rpm < 2300 && this.gear > 1) this.gear--;
    }
    if (inp.reverseThrottle > 0 && this.u < 1.0) this.gear = -1;
    else if (this.gear === -1 && inp.reverseThrottle === 0 && (this.u > -0.5 || inp.throttle > 0)) this.gear = 1;
    const rpm = this.rpm;
    const tq = 300 * clamp(1 - Math.pow((rpm - 4300) / 4700, 2), 0.28, 1) * (rpm > 7000 ? 0 : 1);
    let Fdrive = 0;
    if (reverse) Fdrive = -(inp.reverseThrottle * tq * this.revRatio * this.final * 0.88 / this.R) * (this.u > -8 ? 1 : 0);
    else Fdrive = this.throttle * tq * ratio * this.final * 0.88 / this.R * (1 - sstep(36, 45, this.u));
    const FzR = m * G * a / this.L + m * this.axL * 0.35 * 0.55, FzF = m * G * b / this.L - m * this.axL * 0.35 * 0.55;
    const gripR = Math.max(mu * FzR, 1), gripF = Math.max(mu * FzF, 1);
    const hb = inp.handbrake ? 1 : 0;
    Fdrive = clamp(Fdrive, -gripR * 0.72, gripR * 0.72);   // gentle traction control

    // --- braking / resistance
    const dirU = this.u >= 0 ? 1 : -1;
    let Fbrake = 0;
    Fbrake = -dirU * Math.min(this.brake * 13500 + hb * 3500, mu * m * G * 1.02);
    if (Math.abs(this.u) < 0.4 && (this.brake > 0.1 || hb)) Fbrake = -this.u * m / dt * 0.5; // hold at standstill
    if (this.throttle < 0.05 && !(inp.reverseThrottle > 0)) Fbrake += -dirU * clamp((this.rpm - 900) / 6000, 0, 1) * 650;  // engine braking
    const Frr = -dirU * crr * m * G * sstep(0, 0.6, Math.abs(this.u));
    const Faero = -0.42 * this.u * Math.abs(this.u);

    // --- tyres (bicycle model, slip-angle based, friction circle)
    const dl = this.steer;
    const cd = Math.cos(dl), sd = Math.sin(dl);
    const vlF = this.vl + a * this.r, vlR = this.vl - b * this.r;
    const vpar = cd * this.u + sd * vlF, vperp = -sd * this.u + cd * vlF;
    const den = Math.max(Math.abs(vpar), 1.6);
    const af = Math.atan(vperp / den), ar = Math.atan(vlR / Math.max(Math.abs(this.u), 1.6));
    const Cf = 64000, Cr = 58000;
    const xf = clamp(Math.abs(Fbrake) * 0.35 / gripF, 0, 0.9);
    const xr = clamp((Math.abs(Fdrive) * 0.6 + Math.abs(Fbrake) * 0.3) / gripR, 0, 0.9);
    const capF = gripF * Math.sqrt(1 - xf * xf);
    const capR = gripR * 1.1 * Math.sqrt(1 - xr * xr) * (hb ? 0.4 : 1);
    const FperpF = -capF * Math.tanh(Cf * af / capF);
    const FyR = -capR * Math.tanh(Cr * ar / capR);
    const Fxf = -sd * FperpF, Fyf = cd * FperpF;
    this.slip = Math.max(Math.abs(af), Math.abs(ar));

    // standstill stiction
    const low = 1 - sstep(0.2, 2.2, Math.abs(this.u));
    const Fstick = -this.vl * m * 4 * low;

    const Fx = Fdrive + Fbrake + Frr + Faero + Fxf;
    const Fy = Fyf + FyR + Fstick;
    const du = Fx / m + this.vl * this.r;
    const dvl = Fy / m - this.u * this.r;
    const dr = (a * Fyf - b * FyR) / this.Iz - this.r * 0.4 * low * 6;
    this.u += du * dt; this.vl += dvl * dt; this.r += dr * dt;
    if (this.throttle < 0.05 && !(inp.reverseThrottle > 0) && Math.abs(this.u) < 0.3) this.u *= 1 - dt * 3;   // settle to a stop
    this.axL += (du - this.axL) * Math.min(1, dt * 6);
    this.ayL += (this.u * this.r - this.ayL) * Math.min(1, dt * 6);

    // --- integrate
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    this.x += (-s * this.u - c * this.vl) * dt;
    this.z += (-c * this.u + s * this.vl) * dt;
    this.yaw += this.r * dt;
    this.odo += Math.abs(this.u) * dt;
    this.fuel = Math.max(0.05, this.fuel - Math.abs(this.u) * dt * 1.2e-6 * (0.4 + this.throttle));

    // --- trees
    for (const t of this.trees) {
      const dx = this.x - t.x, dz = this.z - t.z, rr = t.r + 1.05;
      if (dx * dx + dz * dz < rr * rr) {
        const dist = Math.sqrt(dx * dx + dz * dz) || 0.001, nx = dx / dist, nz = dz / dist;
        this.x = t.x + nx * rr; this.z = t.z + nz * rr;
        const vx = -s * this.u - c * this.vl, vz = -c * this.u + s * this.vl;
        const vn = vx * nx + vz * nz;
        if (vn < 0) {
          const nvx = vx - 1.25 * vn * nx, nvz = vz - 1.25 * vn * nz;
          this.u = -s * nvx - c * nvz;       // project back to body axes
          this.vl = (-c * nvx + s * nvz);
          this.hit = Math.min(1.2, this.hit + Math.abs(vn) * 0.09);
          this.u *= 0.82; this.r *= 0.6;
        }
      }
    }

    // --- body: suspension tracks the terrain under four wheels + load transfer
    const body = this.sampleBody(); this.rough = body.rough;
    const lean = -0.0042 * this.ayL, pitchLoad = 0.0042 * this.axL;
    this.y = this.heave.step(body.h, dt);
    this.pitch.step(body.pitch + pitchLoad, dt);
    this.roll.step(body.roll + lean, dt);
    this.hit *= Math.exp(-dt * 3);
  }

  get speedKmh() { return Math.abs(this.u) * 3.6; }
  get heading() { return ((-this.yaw * 180 / Math.PI) % 360 + 360) % 360; }
}

/* ============================================================== audio */
export class Audio {
  constructor() { this.ctx = null; this.muted = false; }
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const ctx = this.ctx = new AC();
    const master = this.master = ctx.createGain(); master.gain.value = 0.7; master.connect(ctx.destination);
    // engine
    const eng = ctx.createGain(); eng.gain.value = 0; const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 600; lp.Q.value = 2.5;
    eng.connect(lp); lp.connect(master);
    this.o = [ctx.createOscillator(), ctx.createOscillator(), ctx.createOscillator()];
    this.o[0].type = 'sawtooth'; this.o[1].type = 'sawtooth'; this.o[2].type = 'square';
    const gains = [0.5, 0.3, 0.25];
    this.o.forEach((o, i) => { const g = ctx.createGain(); g.gain.value = gains[i]; o.connect(g); g.connect(eng); o.start(); });
    this.eng = eng; this.lp = lp;
    // noise sources
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = buf.getChannelData(0);
    let last = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = w * 0.5 + last * 3.5; }
    const mkNoise = (type, f, q) => {
      const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true;
      const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q || 0.7;
      const g = ctx.createGain(); g.gain.value = 0; s.connect(fl); fl.connect(g); g.connect(master); s.start(); return { g, fl };
    };
    this.road = mkNoise('bandpass', 700, 0.6); this.wind = mkNoise('lowpass', 500, 0.5);
    this.squeal = mkNoise('bandpass', 1700, 4); this.leaves = mkNoise('bandpass', 2400, 0.8); this.low = mkNoise('lowpass', 120, 1);
    this.low.g.gain.value = 0.35;
    this.nextChirp = ctx.currentTime + 2;
  }
  toggle() { this.muted = !this.muted; if (this.master) this.master.gain.value = this.muted ? 0 : 0.7; }
  update(v, t) {
    const ctx = this.ctx; if (!ctx) return;
    const now = ctx.currentTime, sp = Math.abs(v.u);
    const f = v.rpm / 60 * 2;
    this.o[0].frequency.setTargetAtTime(f * 2, now, 0.03);
    this.o[1].frequency.setTargetAtTime(f * 4.02, now, 0.03);
    this.o[2].frequency.setTargetAtTime(f, now, 0.03);
    this.lp.frequency.setTargetAtTime(380 + v.throttle * 1500 + v.rpm * 0.22, now, 0.05);
    this.eng.gain.setTargetAtTime(0.1 + v.throttle * 0.1 + (v.rpm - 900) / 7000 * 0.05, now, 0.05);
    const gravel = 0.45 + 0.9 * v.offroad;
    this.road.g.gain.setTargetAtTime(Math.min(0.2, sp / 40 * 0.17 * gravel), now, 0.1);
    this.road.fl.frequency.setTargetAtTime(500 + sp * 18, now, 0.1);
    this.wind.g.gain.setTargetAtTime(Math.min(0.2, (sp / 45) ** 2 * 0.3), now, 0.2);
    this.wind.fl.frequency.setTargetAtTime(300 + sp * 22, now, 0.2);
    this.squeal.g.gain.setTargetAtTime(Math.max(0, v.slip - 0.13) * 1.6 * Math.min(1, sp / 8), now, 0.05);
    this.leaves.g.gain.setTargetAtTime(0.012 + 0.012 * Math.sin(t * 0.37) ** 2, now, 0.5);
    if (v.hit > 0.3) { this.low.g.gain.setTargetAtTime(1.2, now, 0.01); } else this.low.g.gain.setTargetAtTime(0.25, now, 0.15);
    if (now > this.nextChirp) {  // distant birds
      this.nextChirp = now + 1.5 + Math.random() * 5;
      const n = 2 + Math.floor(Math.random() * 3), base = 2600 + Math.random() * 1800;
      for (let i = 0; i < n; i++) {
        const o = ctx.createOscillator(), g = ctx.createGain(), t0 = now + i * 0.13;
        o.type = 'sine'; o.frequency.setValueAtTime(base, t0); o.frequency.exponentialRampToValueAtTime(base * (1.25 + Math.random() * 0.3), t0 + 0.07);
        g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.018, t0 + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.1);
        o.connect(g); g.connect(this.master); o.start(t0); o.stop(t0 + 0.12);
      }
    }
  }
}
