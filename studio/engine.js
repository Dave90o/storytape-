// Motore audio di Storytape Studio. Solo calcolo, nessun accesso alla pagina: lo stesso codice
// serve per l'ascolto e per l'esportazione, così quello che senti è quello che esce.
export const SR = 48000;
export const CH = 24000; // campioni per blocco salvato
const db = (x) => Math.pow(10, x / 20);

/* ---------- montaggio: tagli e tempi ---------- */
export function sourceLength(p) {
  let T = 0;
  for (const c of p.clips) { const t = p.tracks.find((x) => x.id === c.track); if (t && t.kind !== 'music') T = Math.max(T, c.start + (t.offset || 0) + c.n / (c.sr * (c.ratio || 1))); }
  return T;
}
export function normCuts(cuts, T) {
  const s = cuts.map(([a, b]) => [Math.max(0, Math.min(a, b)), Math.min(T, Math.max(a, b))]).filter(([a, b]) => b - a > 0.004).sort((x, y) => x[0] - y[0]);
  const o = [];
  for (const c of s) { const l = o[o.length - 1]; if (l && c[0] <= l[1] + 0.002) l[1] = Math.max(l[1], c[1]); else o.push([...c]); }
  return o;
}
export function segments(p) {
  const T = sourceLength(p), out = []; let at = 0, pos = p.lead || 0;
  for (const [a, b] of normCuts(p.cuts, T)) { if (a > at + 1e-4) { out.push({ a: at, b: a, o: pos }); pos += a - at; } at = b; }
  if (T > at + 1e-4) { out.push({ a: at, b: T, o: pos }); pos += T - at; }
  return { list: out, speechEnd: pos };
}
export function musicSpan(p, t, speechEnd) {
  const cs = p.clips.filter((c) => c.track === t.id); if (!cs.length) return null;
  const len = Math.min(t.len || 1e9, cs[0].n / cs[0].sr);
  const at = t.anchor === 'end' ? Math.max(0, speechEnd + (t.at || 0)) : Math.max(0, t.at || 0);
  return { at, len };
}
export function outLength(p) {
  const { speechEnd } = segments(p); let L = speechEnd;
  for (const t of p.tracks) if (t.kind === 'music') { const m = musicSpan(p, t, speechEnd); if (m) L = Math.max(L, m.at + m.len); }
  return L;
}
export function outToSrc(segs, t) {
  if (!segs.length) return 0;
  for (const s of segs) if (t < s.o + (s.b - s.a)) return s.a + Math.max(0, t - s.o);
  return segs[segs.length - 1].b;
}
export function srcToOut(segs, t) { // null se il punto è stato tagliato
  for (const s of segs) if (t >= s.a && t <= s.b) return s.o + t - s.a;
  return null;
}

/* ---------- lettura dei blocchi ---------- */
export class Reader {
  constructor(load) { this.load = load; this.cache = new Map(); }
  async chunk(id, k) {
    const key = id + ':' + k; let v = this.cache.get(key);
    if (v === undefined) {
      v = await this.load(id, k); v = v ? new Int16Array(v) : null; this.cache.set(key, v);
      if (this.cache.size > 160) this.cache.delete(this.cache.keys().next().value);
    }
    return v;
  }
  async raw(clip, from, n) {
    const o = new Float32Array(n), a = Math.max(0, from), b = Math.min(clip.n, from + n);
    for (let k = Math.floor(a / CH); k * CH < b; k++) {
      const c = await this.chunk(clip.id, k); if (!c) continue;
      const s = Math.max(a, k * CH), e = Math.min(b, k * CH + c.length);
      for (let i = s; i < e; i++) o[i - from] = c[i - k * CH] / 32768;
    }
    return o;
  }
  // campioni a 48 kHz della clip, dal secondo t (relativo all'inizio della clip)
  async at(clip, t, n) {
    const rate = (clip.sr * (clip.ratio || 1)) / SR;
    if (Math.abs(rate - 1) < 1e-9) return this.raw(clip, Math.round(t * SR), n);
    const p0 = t * SR * rate, i0 = Math.floor(p0) - 2, src = await this.raw(clip, i0, Math.ceil(n * rate) + 8), o = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = p0 + i * rate - i0, j = Math.floor(x), f = x - j, a = src[j - 1], b = src[j], c = src[j + 1], d = src[j + 2];
      const c1 = 0.5 * (c - a), c2 = a - 2.5 * b + 2 * c - 0.5 * d, c3 = 0.5 * (d - a) + 1.5 * (b - c);
      o[i] = ((c3 * f + c2) * f + c1) * f + b;
    }
    return o;
  }
}
const FADE = 0.006;
// voce di una traccia lungo il montaggio finale (tagli già applicati, con sfumature ai bordi)
export async function readEdited(p, track, segs, rd, from, n, gate) {
  const out = new Float32Array(n), clips = p.clips.filter((c) => c.track === track.id), t0 = from / SR, t1 = (from + n) / SR;
  for (const s of segs) {
    const len = s.b - s.a; if (s.o >= t1 || s.o + len <= t0) continue;
    const i0 = Math.max(0, Math.round((s.o - t0) * SR)), i1 = Math.min(n, Math.round((s.o + len - t0) * SR)); if (i1 <= i0) continue;
    const src0 = s.a + (t0 + i0 / SR - s.o);
    for (const c of clips) {
      const cs = c.start + (track.offset || 0), ce = cs + c.n / (c.sr * (c.ratio || 1)), a = src0, b = src0 + (i1 - i0) / SR;
      if (cs >= b || ce <= a) continue;
      const v = await rd.at(c, src0 - cs, i1 - i0);
      for (let i = 0; i < v.length; i++) out[i0 + i] += v[i];
    }
    if (gate) for (let i = i0; i < i1; i++) { const q = Math.max(0, (src0 + (i - i0) / SR) * PPS - 0.5), j = Math.floor(q); if (j + 1 < gate.length) out[i] *= gate[j] + (gate[j + 1] - gate[j]) * (q - j); }
    for (const h of p.hush) if (h.track === track.id && h.b > src0 && h.a < src0 + (i1 - i0) / SR) {
      for (let i = i0; i < i1; i++) { const q = src0 + (i - i0) / SR, d = Math.max(h.a - q, q - h.b); if (d < FADE) out[i] *= Math.max(0, d / FADE); }
    }
    const f = Math.round(FADE * SR), sA = Math.round((s.o - t0) * SR), sB = Math.round((s.o + len - t0) * SR);
    for (let i = Math.max(i0, sA); i < Math.min(i1, sA + f); i++) out[i] *= (i - sA) / f;
    for (let i = Math.max(i0, sB - f); i < i1; i++) out[i] *= Math.max(0, (sB - i) / f);
  }
  return out;
}

/* ---------- FFT reale semplice ---------- */
class FFT {
  constructor(n) {
    this.n = n; this.c = new Float64Array(n / 2); this.s = new Float64Array(n / 2); this.r = new Uint32Array(n);
    for (let i = 0; i < n / 2; i++) { this.c[i] = Math.cos(2 * Math.PI * i / n); this.s[i] = Math.sin(2 * Math.PI * i / n); }
    const b = Math.log2(n); for (let i = 0; i < n; i++) { let x = i, y = 0; for (let k = 0; k < b; k++) { y = (y << 1) | (x & 1); x >>= 1; } this.r[i] = y; }
  }
  run(re, im, inv) {
    const n = this.n, r = this.r;
    for (let i = 0; i < n; i++) { const j = r[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let m = 2; m <= n; m <<= 1) {
      const h = m >> 1, st = n / m;
      for (let i = 0; i < n; i += m) for (let j = 0, k = 0; j < h; j++, k += st) {
        const wr = this.c[k], wi = inv ? this.s[k] : -this.s[k], a = i + j, b = a + h, xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
      }
    }
    if (inv) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
  }
}
export const N = 2048, HOP = 512, BINS = N / 2 + 1;
const WIN = Float64Array.from({ length: N }, (_, i) => Math.sqrt(0.5 - 0.5 * Math.cos(2 * Math.PI * i / N)));

/* ---------- pulizia: fruscio e rimbombo, nello stesso passaggio ---------- */
class Cleaner {
  constructor(noise) {
    this.f = new FFT(N); this.in = new Float64Array(N); this.ola = new Float64Array(N); this.q = new Float32Array(HOP); this.fill = 0;
    this.out = new Float32Array(HOP); this.noise = noise; this.hist = []; this.ps = new Float64Array(BINS); this.g = new Float64Array(BINS).fill(1);
    this.re = new Float64Array(N); this.im = new Float64Array(N); this.latency = N; this.dn = 0; this.dr = 0;
  }
  process(x) {
    for (let i = 0; i < x.length; i++) { const y = this.out[this.fill]; this.q[this.fill++] = x[i]; x[i] = y; if (this.fill === HOP) { this.frame(); this.fill = 0; } }
  }
  frame() {
    const { in: b, re, im, ps, g, ola } = this;
    b.copyWithin(0, HOP); for (let i = 0; i < HOP; i++) b[N - HOP + i] = this.q[i];
    for (let i = 0; i < N; i++) { re[i] = b[i] * WIN[i]; im[i] = 0; }
    this.f.run(re, im, false);
    const P = new Float64Array(BINS), late = this.hist.length >= 5 ? this.hist[this.hist.length - 5] : null;
    const kl = Math.exp(-2 * (3 * Math.LN10 / 0.55) * (5 * HOP / SR)), nf = 1 - 0.94 * this.dn, rf = 1 - 0.9 * this.dr;
    for (let i = 0; i < BINS; i++) {
      const pw = re[i] * re[i] + im[i] * im[i]; P[i] = pw; ps[i] = 0.55 * ps[i] + 0.45 * pw;
    }
    const raw = new Float64Array(BINS);
    for (let i = 0; i < BINS; i++) {
      const s = ps[i] + 1e-12; let a = 1;
      if (this.dn > 0 && this.noise) a *= Math.max(nf, 1 - this.dn * 2.2 * this.noise[i] / s);
      if (this.dr > 0 && late) a *= Math.max(rf, 1 - this.dr * 1.6 * kl * late[i] / s);
      raw[i] = a;
    }
    for (let i = 0; i < BINS; i++) {
      const m = i > 1 && i < BINS - 2 ? (raw[i - 2] + raw[i - 1] + raw[i] * 2 + raw[i + 1] + raw[i + 2]) / 6 : raw[i];
      g[i] = m > g[i] ? 0.25 * g[i] + 0.75 * m : 0.6 * g[i] + 0.4 * m;
      re[i] *= g[i]; im[i] *= g[i]; if (i > 0 && i < N / 2) { re[N - i] = re[i]; im[N - i] = -im[i]; }
    }
    this.hist.push(Float64Array.from(ps)); if (this.hist.length > 6) this.hist.shift();
    this.f.run(re, im, true);
    for (let i = 0; i < N; i++) ola[i] += re[i] * WIN[i] * 0.5;
    for (let i = 0; i < HOP; i++) this.out[i] = ola[i];
    ola.copyWithin(0, HOP); ola.fill(0, N - HOP);
  }
}

/* ---------- filtri ---------- */
class Biquad {
  constructor(type, f, g = 0, q = 0.707) {
    const A = Math.pow(10, g / 40), w = 2 * Math.PI * f / SR, c = Math.cos(w), s = Math.sin(w), al = s / (2 * q), r = 2 * Math.sqrt(A) * al; let b0, b1, b2, a0, a1, a2;
    if (type === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
    else if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
    else if (type === 'pk') { b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A; }
    else if (type === 'ls') { b0 = A * (A + 1 - (A - 1) * c + r); b1 = 2 * A * (A - 1 - (A + 1) * c); b2 = A * (A + 1 - (A - 1) * c - r); a0 = A + 1 + (A - 1) * c + r; a1 = -2 * (A - 1 + (A + 1) * c); a2 = A + 1 + (A - 1) * c - r; }
    else { b0 = A * (A + 1 + (A - 1) * c + r); b1 = -2 * A * (A - 1 + (A + 1) * c); b2 = A * (A + 1 + (A - 1) * c - r); a0 = A + 1 - (A - 1) * c + r; a1 = 2 * (A - 1 - (A + 1) * c); a2 = A + 1 - (A - 1) * c - r; }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0; this.x = 0; this.y = 0;
  }
  step(v) { const o = this.b0 * v + this.x; this.x = this.b1 * v - this.a1 * o + this.y; this.y = this.b2 * v - this.a2 * o; return o; }
  process(a) { for (let i = 0; i < a.length; i++) a[i] = this.step(a[i]); }
}
class Leveler { // compressore morbido con recupero di volume
  constructor(amt) { this.thr = -20 - 12 * amt; this.k = 1 - 1 / (1 + 3.5 * amt); this.mk = db(-this.thr * this.k * 0.38); this.e = 0; this.at = Math.exp(-1 / (0.004 * SR)); this.re = Math.exp(-1 / (0.14 * SR)); }
  process(a) {
    for (let i = 0; i < a.length; i++) {
      const v = Math.abs(a[i]); this.e = v > this.e ? this.at * this.e + (1 - this.at) * v : this.re * this.e + (1 - this.re) * v;
      const L = 20 * Math.log10(this.e + 1e-9) - this.thr; const r = L <= -5 ? 0 : L >= 5 ? L * this.k : this.k * (L + 5) * (L + 5) / 20; a[i] *= Math.pow(10, -r / 20) * this.mk;
    }
  }
}
class DeEsser {
  constructor(amt) { this.h = new Biquad('hp', 5200); this.h2 = new Biquad('hp', 5200); this.e = 0; this.f = 0; this.amt = amt; }
  process(a) {
    for (let i = 0; i < a.length; i++) {
      const s = this.h2.step(this.h.step(a[i])); this.e += (Math.abs(s) - this.e) * (Math.abs(s) > this.e ? 0.02 : 0.0015); this.f += (Math.abs(a[i]) - this.f) * 0.0006;
      const over = this.e / (this.f * 0.55 + 0.004); a[i] -= over > 1 ? s * Math.min(0.92, (1 - 1 / over) * 1.6) * this.amt : 0;
    }
  }
}
class Pitch { // cambia l'altezza senza cambiare la durata, saltando di un periodo quando serve
  constructor(semi) { this.r = Math.pow(2, semi / 12); this.n = 16384; this.b = new Float32Array(this.n); this.w = 0; this.min = 1300; this.max = 3300; this.d = 2300; this.latency = 2300; this.x = 0; this.d2 = 0; this.xl = 480; }
  rd(d) { const p = this.w - d, j = Math.floor(p), f = p - j, m = this.n - 1; return this.b[j & m] * (1 - f) + this.b[(j + 1) & m] * f; }
  jump(dir) {
    let best = 480, bv = -2; const m = this.n - 1, base = Math.floor(this.w - this.d);
    for (let L = 120; L <= 960; L += 4) {
      let s = 0, a = 1e-9, c = 1e-9; const o = base - dir * L;
      for (let i = -700; i < 0; i += 5) { const u = this.b[(base + i) & m], v = this.b[(o + i) & m]; s += u * v; a += u * u; c += v * v; }
      const q = s / Math.sqrt(a * c) + L * 2e-5; if (q > bv) { bv = q; best = L; }
    }
    return best;
  }
  process(a) {
    for (let i = 0; i < a.length; i++) {
      this.b[this.w & (this.n - 1)] = a[i]; this.w++;
      this.d += 1 - this.r; this.d2 += 1 - this.r;
      if (!this.x) { let dir = 0; if (this.d < this.min) dir = 1; else if (this.d > this.max) dir = -1; if (dir) { this.d2 = this.d; this.d += dir * this.jump(dir); this.x = this.xl; } }
      let y = this.rd(this.d + 1);
      if (this.x) { const g = this.x / this.xl, h = 0.5 - 0.5 * Math.cos(Math.PI * g); y = y * (1 - h) + this.rd(this.d2 + 1) * h; this.x--; }
      a[i] = y;
    }
  }
}
class Room { // riverbero aggiunto
  constructor(amt, size) {
    this.amt = amt; const fb = 0.70 + 0.22 * size; this.fb = fb;
    this.c = [1214, 1293, 1390, 1476, 1548, 1623, 1695, 1760].map((n) => ({ b: new Float32Array(n), i: 0, l: 0 }));
    this.a = [605, 480, 371, 245].map((n) => ({ b: new Float32Array(n), i: 0 }));
  }
  process(x) {
    for (let k = 0; k < x.length; k++) {
      const v = x[k] * 0.02; let o = 0;
      for (const c of this.c) { const y = c.b[c.i]; c.l = y * 0.72 + c.l * 0.28; c.b[c.i] = v + c.l * this.fb; if (++c.i === c.b.length) c.i = 0; o += y; }
      for (const a of this.a) { const y = a.b[a.i]; a.b[a.i] = o + y * 0.5; o = y - o * 0.5; if (++a.i === a.b.length) a.i = 0; }
      x[k] = x[k] * (1 - 0.35 * this.amt) + o * 3 * this.amt;
    }
  }
}
class Chain {
  constructor(t, noise) {
    this.s = []; const v = t.kind !== 'music', add = (x) => this.s.push(x);
    if (v) add(new Biquad('hp', 75));
    if (t.denoise > 0 || t.dereverb > 0) { const c = new Cleaner(noise); c.dn = t.denoise || 0; c.dr = t.dereverb || 0; add(c); }
    if (t.gain) add({ process: (a) => { const g = db(t.gain); for (let i = 0; i < a.length; i++) a[i] *= g; } });
    if (t.low) add(new Biquad('ls', 180, t.low)); if (t.mid) add(new Biquad('pk', 1600, t.mid, 0.8)); if (t.high) add(new Biquad('hs', 5500, t.high));
    if (t.level > 0) add(new Leveler(t.level)); if (t.deess > 0) add(new DeEsser(t.deess));
    if (t.pitch) add(new Pitch(t.pitch)); if (t.reverb > 0) add(new Room(t.reverb, t.size ?? 0.5));
    this.latency = this.s.reduce((n, x) => n + (x.latency || 0), 0);
  }
  process(a) { for (const x of this.s) x.process(a); }
}

/* ---------- mix ---------- */
export const PRE = Math.round(0.4 * SR);
export class Mixer {
  constructor(p, rd, noises = {}, only = null, gates = {}) {
    this.gates = gates;
    this.p = p; this.rd = rd; const { list, speechEnd } = segments(p); this.segs = list; this.speechEnd = speechEnd; this.len = Math.round(outLength(p) * SR);
    const solo = p.tracks.some((t) => t.solo); this.t = [];
    for (const t of p.tracks) if (only ? t.id === only : solo ? t.solo : !t.mute) this.t.push({ t, noise: noises[t.id], span: t.kind === 'music' ? musicSpan(p, t, speechEnd) : null });
    this.only = only; this.seek(0);
  }
  seek(s) {
    this.pos = Math.max(0, Math.round(s)); this.env = 0; const tp = this.only ? 0 : this.p.tape || 0; this.tape = tp; this.lp = new Biquad('lp', 16000 - 8500 * tp); this.ls = new Biquad('ls', 120, 3 * tp); this.rnd = 1;
    for (const x of this.t) { x.c = new Chain(x.t, x.noise); x.in = this.pos - PRE; x.skip = PRE + x.c.latency; x.q = new Float32Array(0); }
  }
  async src(x, from, n) {
    if (x.t.kind !== 'music') return readEdited(this.p, x.t, this.segs, this.rd, from, n, this.gates[x.t.id]);
    const o = new Float32Array(n), m = x.span; if (!m) return o; const c = this.p.clips.find((k) => k.track === x.t.id), a = from / SR - m.at;
    if (a < m.len && a + n / SR > 0) {
      const v = await this.rd.at(c, a, n), fi = x.t.fadeIn || 0.01, fo = x.t.fadeOut || 0.01;
      for (let i = 0; i < n; i++) { const q = a + i / SR; if (q >= 0 && q < m.len) o[i] = v[i] * Math.min(1, q / fi, (m.len - q) / fo); }
    }
    return o;
  }
  async pull(n) {
    n = Math.min(n, this.len - this.pos); if (n <= 0) return null; const voice = new Float32Array(n), music = [], lv = {};
    for (const x of this.t) {
      while (x.q.length < n) {
        const b = await this.src(x, x.in, 9600); x.in += 9600; x.c.process(b); let o = b;
        if (x.skip) { const k = Math.min(x.skip, b.length); x.skip -= k; o = b.subarray(k); }
        const q = new Float32Array(x.q.length + o.length); q.set(x.q); q.set(o, x.q.length); x.q = q;
      }
      const v = x.q.subarray(0, n); x.q = x.q.slice(n); let pk = 0; for (let i = 0; i < n; i++) { const a = Math.abs(v[i]); if (a > pk) pk = a; } lv[x.t.id] = pk;
      if (x.t.kind === 'music') music.push([x.t, v]); else for (let i = 0; i < n; i++) voice[i] += v[i];
    }
    if (music.length) for (let i = 0; i < n; i++) {
      const a = Math.abs(voice[i]); this.env += (a - this.env) * (a > this.env ? 0.0012 : 0.00003); const d = Math.min(1, this.env / 0.02);
      for (const [t, v] of music) voice[i] += v[i] * (this.only ? 1 : 1 - d * (1 - db(-(t.duck ?? 14))));
    }
    if (this.tape > 0) { const k = 1 + 2.2 * this.tape; for (let i = 0; i < n; i++) { this.rnd = (this.rnd * 16807) % 2147483647; voice[i] = this.ls.step(this.lp.step(Math.tanh(voice[i] * k) / k * (1 + 0.25 * this.tape))) + (this.rnd / 1073741823 - 1) * 0.0011 * this.tape; } }
    this.pos += n; this.levels = lv; return voice;
  }
}

/* ---------- volume da podcast (ITU-R BS.1770) e limitatore ---------- */
export class Loudness {
  constructor() { this.a = kw(1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585); this.b = kw(1, -2, 1, -1.99004745483398, 0.99007225036621); this.s = 0; this.i = 0; this.h = []; }
  push(x) { for (let k = 0; k < x.length; k++) { const y = this.b(this.a(x[k])); this.s += y * y; if (++this.i === 4800) { this.h.push(this.s); this.s = 0; this.i = 0; } } }
  value() {
    const e = []; for (let k = 3; k < this.h.length; k++) e.push((this.h[k] + this.h[k - 1] + this.h[k - 2] + this.h[k - 3]) / 19200);
    const L = (z) => -0.691 + 10 * Math.log10(z + 1e-15), g = e.filter((z) => L(z) > -70); if (!g.length) return -70;
    const r = L(g.reduce((s, z) => s + z, 0) / g.length) - 10, h = g.filter((z) => L(z) > r); return L(h.reduce((s, z) => s + z, 0) / h.length);
  }
}
function kw(b0, b1, b2, a1, a2) { let x = 0, y = 0; return (v) => { const o = b0 * v + x; x = b1 * v - a1 * o + y; y = b2 * v - a2 * o; return o; }; }
export class Limiter {
  constructor(gain, ceil = db(-1.5)) { this.g = gain; this.c = ceil; this.n = 240; this.b = new Float32Array(this.n); this.i = 0; this.e = 1; this.q = []; this.k = 0; this.r = 1 - Math.exp(-1 / (0.08 * SR)); }
  process(x) {
    const o = new Float32Array(x.length);
    for (let k = 0; k < x.length; k++) {
      const v = x[k] * this.g, need = Math.min(1, this.c / (Math.abs(v) + 1e-9)), t = this.k++;
      while (this.q.length && this.q[this.q.length - 1][1] >= need) this.q.pop(); this.q.push([t, need]); if (this.q[0][0] <= t - this.n) this.q.shift();
      const m = this.q[0][1]; this.e = m < this.e ? this.e + (m - this.e) * 0.028 : this.e + (m - this.e) * this.r;
      const y = this.b[this.i] * this.e; this.b[this.i] = v; if (++this.i === this.n) this.i = 0; o[k] = Math.max(-this.c, Math.min(this.c, y));
    }
    return o;
  }
}

/* ---------- analisi di una clip: disegno dell'onda, livello della voce, impronta del fruscio ---------- */
export const PPS = 50;
export async function analyze(clip, rd, onp) {
  const T = clip.n / (clip.sr * (clip.ratio || 1)), np = Math.max(1, Math.ceil(T * PPS)), peaks = new Uint8Array(np), step = SR / PPS, rms = new Float32Array(np), f = new FFT(N), fr = [];
  const every = Math.max(1, Math.floor(np / 3000));
  for (let s = 0; s < np; s += PPS * 5) {
    const n = Math.min(np - s, PPS * 5), x = await rd.at(clip, s / PPS, n * step + N);
    for (let i = 0; i < n; i++) {
      let m = 0, e = 0; for (let j = i * step; j < (i + 1) * step; j++) { const a = Math.abs(x[j]); if (a > m) m = a; e += a * a; }
      peaks[s + i] = Math.min(255, Math.round(Math.sqrt(m) * 255)); rms[s + i] = Math.sqrt(e / step);
      if ((s + i) % every === 0 && (s + i) * step + N < T * SR) { const re = new Float64Array(N), im = new Float64Array(N); let en = 0; for (let j = 0; j < N; j++) { re[j] = x[i * step + j] * WIN[j]; en += re[j] * re[j]; } if (en > 1e-9) fr.push([en, re, im]); if (fr.length > 400) { fr.sort((a, b) => a[0] - b[0]); fr.length = 200; } }
    }
    onp && onp(Math.min(1, (s + n) / np));
  }
  fr.sort((a, b) => a[0] - b[0]); const pick = fr.slice(0, Math.max(4, Math.min(80, Math.floor(np / every * 0.08)))), noise = new Float32Array(BINS);
  for (const [, re, im] of pick) { f.run(re, im, false); for (let i = 0; i < BINS; i++) noise[i] += (re[i] * re[i] + im[i] * im[i]) / pick.length; }
  const srt = Float32Array.from(rms).sort(), top = srt[Math.floor(np * 0.95)] || 0, act = rms.filter((r) => r > top * 0.2);
  const speech = act.length ? Math.sqrt(act.reduce((s, r) => s + r * r, 0) / act.length) : 0;
  return { peaks, noise, speech: 20 * Math.log10(speech + 1e-9), floor: 20 * Math.log10((srt[Math.floor(np * 0.08)] || 0) + 1e-9) };
}
// rientri: quando in una traccia si sente piano la voce di un altro, quella traccia si abbassa
export function bleedGates(p, an) {
  const amt = p.bleed || 0, vs = p.tracks.filter((t) => t.kind !== 'music'), n = Math.ceil(sourceLength(p) * PPS) + 2, lv = {}, out = {}; if (!amt || vs.length < 2) return out;
  for (const t of vs) { const l = (lv[t.id] = new Float32Array(n)); for (const c of p.clips) if (c.track === t.id && an[c.id]) { const a = an[c.id], g = Math.pow(10, -a.speech / 20), o = Math.round((c.start + (t.offset || 0)) * PPS); for (let i = 0; i < a.peaks.length; i++) if (o + i >= 0 && o + i < n) l[o + i] = Math.max(l[o + i], Math.pow(a.peaks[i] / 255, 2) * g); } }
  const lo = db(-24 * amt);
  for (const t of vs) {
    const me = lv[t.id], b = new Uint8Array(n), g = new Float32Array(n).fill(1);
    for (let i = 0; i < n; i++) { let o = 0; for (const u of vs) if (u !== t) for (let k = Math.max(0, i - 18); k <= Math.min(n - 1, i + 2); k++) if (lv[u.id][k] > o) o = lv[u.id][k]; let m = 0; for (let k = Math.max(0, i - 2); k <= Math.min(n - 1, i + 4); k++) if (me[k] > m) m = me[k]; if (o > 0.6 && m < o * 0.42) b[i] = 1; }
    for (let i = 0; i < n; i++) { const c = b[i] && (b[i - 1] || b[i + 1]); g[i] = c ? Math.max(lo, (i ? g[i - 1] : 1) * 0.55) : 1; } for (let i = n - 2; i >= 0; i--) g[i] = Math.max(g[i], g[i + 1] * 0.5); out[t.id] = g;
  }
  return out;
}
// pause in cui tacciono tutti: restituisce i tagli da fare
export function findSilences(p, an, minGap, keep) {
  const T = sourceLength(p), n = Math.ceil(T * PPS), on = new Uint8Array(n);
  for (const c of p.clips) {
    const t = p.tracks.find((x) => x.id === c.track), a = an[c.id]; if (!t || t.kind === 'music' || !a || t.mute) continue;
    const th = Math.max(Math.pow(10, (a.speech - 17) / 20) * 1.6, Math.pow(10, (a.floor + 9) / 20) * 2), o = Math.round((c.start + (t.offset || 0)) * PPS);
    for (let i = 0; i < a.peaks.length; i++) if (Math.pow(a.peaks[i] / 255, 2) > th && o + i >= 0 && o + i < n) on[o + i] = 1;
  }
  const out = []; let s = 0;
  for (let i = 0; i <= n; i++) if (i === n || on[i]) { const g = (i - s) / PPS; if (g >= minGap) { const a = s / PPS + keep * 0.55, b = i / PPS - keep * 0.45; if (b - a > 0.08) out.push([s === 0 ? Math.max(0, i / PPS - 0.3 - (g - 0.3)) : a, i === n ? T : s === 0 ? Math.max(0, i / PPS - 0.3) : b]); } s = i + 1; }
  return out;
}
export function toInt16(f) { const o = new Int16Array(f.length); for (let i = 0; i < f.length; i++) { const v = Math.max(-1, Math.min(1, f[i])); o[i] = v < 0 ? v * 32768 : v * 32767; } return o; }
export function wavHeader(n, sr = SR) {
  const b = new ArrayBuffer(44), v = new DataView(b), s = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
  s(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); s(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); s(36, 'data'); v.setUint32(40, n * 2, true); return b;
}
