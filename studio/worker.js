// Lavori lunghi fuori dallo schermo: ascolto, analisi, esportazione.
import * as E from './engine.js';
import * as DB from './db.js';
import { Mp3Encoder } from './lib/lamejs.js';
let P = null, noises = {}, gates = {}, rd = new E.Reader(DB.getPcm), mix = null, sess = 0;
const prog = (id, v, w) => postMessage({ id, prog: v, w });
async function loadNoise(p) { noises = {}; for (const t of p.tracks) { const c = p.clips.filter((x) => x.track === t.id).sort((a, b) => b.n - a.n)[0]; if (c) { const a = await DB.getAn(c.id); if (a) noises[t.id] = a.noise; } } const an = {}; for (const c of p.clips) an[c.id] = await DB.getAn(c.id); gates = E.bleedGates(p, an); }
const cmd = {
  async open({ p }) { P = p; await loadNoise(p); mix = null; return E.outLength(p); },
  async play({ at, s }) { sess = s; mix = new E.Mixer(P, rd, noises, null, gates); mix.seek(at * E.SR); return mix.len / E.SR; },
  async pull({ n, s }) { if (s !== sess || !mix) return null; const m = mix, b = await m.pull(n); return b && s === sess ? { b, lv: m.levels } : null; },
  async analyze({ clip, id }) { const a = await E.analyze(clip, rd, (v) => prog(id, v)); await DB.putAn(clip.id, a); return a; },
  async spans({ track }) { // dove parla questa persona, a pezzi di 28 secondi al massimo
    const out = [], t = P.tracks.find((x) => x.id === track);
    for (const c of P.clips.filter((x) => x.track === track)) {
      const a = await DB.getAn(c.id); if (!a) continue; const th = Math.max(Math.pow(10, (a.speech - 20) / 20) * 1.6, Math.pow(10, (a.floor + 8) / 20) * 2), pk = a.peaks, runs = [], G = gates[track], g0 = Math.round((c.start + (t.offset || 0)) * E.PPS);
      for (let i = 0; i < pk.length; i++) if (Math.pow(pk[i] / 255, 2) > th && !(G && G[g0 + i] < 0.6)) { const l = runs[runs.length - 1]; if (l && i - l[1] < E.PPS * 0.7) l[1] = i; else runs.push([i, i]); }
      const base = c.start + (t.offset || 0); let cur = null;
      for (const [x, y] of runs) { if (y - x < 3) continue; const s = Math.max(0, x / E.PPS - 0.25), e = Math.min(pk.length / E.PPS, y / E.PPS + 0.35); if (cur && e - cur.s < 27 && s - cur.e < 1.2) cur.e = e; else { cur = { s, e }; out.push(cur); } cur.base = base; cur.clip = c.id; }
    }
    const cut = []; for (const o of out) for (let s = o.s; s < o.e - 0.05; s += 28) cut.push({ s, e: Math.min(o.e, s + 28), a: o.base + s, clip: o.clip }); return cut;
  },
  async pcm16({ span }) { const c = P.clips.find((x) => x.id === span.clip), n = Math.round((span.e - span.s) * E.SR), v = await rd.at(c, span.s, n), o = new Float32Array(Math.floor(n / 3)); let pk = 0; let a = 0, b = 0; for (let i = 0; i < o.length; i++) { const k = i * 3; const y = ((v[k - 1] || 0) + 2 * v[k] + 2 * (v[k + 1] || 0) + (v[k + 2] || 0)) / 6; o[i] = y; const m = Math.abs(y); if (m > pk) pk = m; } if (pk > 0.001) for (let i = 0; i < o.length; i++) o[i] *= 0.7 / pk; return o; },
  async silences({ gap, keep }) { const an = {}; for (const c of P.clips) an[c.id] = await DB.getAn(c.id); return E.findSilences(P, an, gap, keep); },
  async render({ id, fmt, lufs, kbps, tags, cover, only }) {
    const m = new E.Mixer(P, rd, noises, only || null, gates), L = new E.Loudness(), parts = []; let b; const w = fmt === 'mp3' ? 0.6 : 0.8;
    while ((b = await m.pull(48000 * 4))) { L.push(b); parts.push(new Blob([new Float32Array(b)])); prog(id, (m.pos / m.len) * w, 'Mescolo le voci'); }
    const v = L.value(), g = v > -69 && !only ? Math.pow(10, Math.max(-30, Math.min(30, lufs - v)) / 20) : 1, lim = new E.Limiter(g), out = [], enc = fmt === 'mp3' ? new Mp3Encoder(1, E.SR, kbps) : null; let tot = 0; const np = parts.length, after = new E.Loudness();
    for (let i = 0; i <= np; i++) {
      let f = i < np ? new Float32Array(await parts[i].arrayBuffer()) : new Float32Array(240); if (i < np) parts[i] = null; f = lim.process(f); if (i === 0) f = f.subarray(Math.min(240, f.length)); after.push(f); const s = E.toInt16(f); tot += s.length;
      if (enc) { for (let k = 0; k < s.length; k += 1152 * 40) { const z = enc.encodeBuffer(s.subarray(k, k + 1152 * 40)); if (z.length) out.push(new Blob([new Uint8Array(z)])); } } else out.push(new Blob([s])); prog(id, w + ((i + 1) / (np + 1)) * (1 - w), 'Scrivo il file');
    }
    if (enc) { const z = enc.flush(); if (z.length) out.push(new Blob([new Uint8Array(z)])); out.unshift(id3(tags || {}, cover)); } else out.unshift(E.wavHeader(tot));
    return { blob: new Blob(out, { type: fmt === 'mp3' ? 'audio/mpeg' : 'audio/wav' }), lufs: after.value(), dur: tot / E.SR };
  },
  async original({ id, clip }) { const n = Math.ceil(clip.n / E.CH), o = []; let left = clip.n; for (let k = 0; k < n; k++) { let b = await DB.getPcm(clip.id, k); const want = Math.min(E.CH, left) * 2; if (!b) b = new ArrayBuffer(want); o.push(new Blob([b])); left -= b.byteLength / 2; if (k % 40 === 0) prog(id, k / n, 'Preparo l’originale'); } return new Blob([E.wavHeader(clip.n, clip.sr), ...o], { type: 'audio/wav' }); },
};
function id3(t, cover) {
  const fr = [], u = (s) => { const a = new Uint8Array(2 + s.length * 2); a[0] = 255; a[1] = 254; for (let i = 0; i < s.length; i++) { a[2 + i * 2] = s.charCodeAt(i) & 255; a[3 + i * 2] = s.charCodeAt(i) >> 8; } return a; };
  const add = (id, ...p) => { const n = p.reduce((s, x) => s + x.length, 0), h = new Uint8Array(10); for (let i = 0; i < 4; i++) h[i] = id.charCodeAt(i); new DataView(h.buffer).setUint32(4, n); fr.push(h, ...p); };
  for (const [k, v] of Object.entries({ TIT2: t.title, TPE1: t.artist, TALB: t.album, TYER: t.year, TCON: 'Podcast', TLAN: 'ita' })) if (v) add(k, new Uint8Array([1]), u(String(v)));
  if (t.comment) add('COMM', new Uint8Array([1, 105, 116, 97]), u(''), new Uint8Array(2), u(t.comment));
  if (cover) add('APIC', new Uint8Array([0]), new TextEncoder().encode('image/jpeg'), new Uint8Array([0, 3, 0]), new Uint8Array(cover));
  const n = fr.reduce((s, x) => s + x.length, 0), h = new Uint8Array([73, 68, 51, 3, 0, 0, (n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127]); return new Blob([h, ...fr]);
}
let line = Promise.resolve();
onmessage = ({ data }) => { const run = async () => { try { postMessage({ id: data.id, ok: await cmd[data.c]({ ...data.a, id: data.id }) }); } catch (e) { postMessage({ id: data.id, err: String(e?.message || e) }); } }; if (data.c === 'pull' || data.c === 'play' || data.c === 'open') line = line.then(run); else run(); };
