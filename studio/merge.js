// Attacca una seconda registrazione in coda alla prima. Le voci con lo stesso nome restano sulla stessa traccia.
import { rid } from './room.js';
export const recGaps = (recs, from = null) => { const r = (recs || []).filter((x) => x[1]), o = []; if (r.length && (from ?? r[0][0]) < r[0][0]) o.push([from, r[0][0]]); for (let i = 1; i < r.length; i++) o.push([r[i - 1][1], r[i][0]]); return o.filter(([a, b]) => b - a > 0.3); };
const key = (s) => String(s || '').trim().toLocaleLowerCase('it');
export async function append(p, q, { E, DB, work, move, prog }) {
  const len = E.sourceLength(p), D = len + 0.2, ql = E.sourceLength(q), made = [], map = {}, used = new Set(), tracks = p.tracks.map((t) => ({ ...t })), clips = [], hush = [];
  const src = q.clips.filter((c) => c.n && q.tracks.find((t) => t.id === c.track)?.kind !== 'music'); if (!src.length) throw new Error('vuota');
  const big = (l, id) => l.filter((c) => c.track === id && c.n).sort((a, b) => b.n - a.n)[0], info = async (c) => { const a = await DB.getAn(c.id); return a && a.n === c.n ? a : work('analyze', { clip: c }); };
  try {
    const tot = src.reduce((s, c) => s + c.n, 0); let did = 0;
    for (const tq of q.tracks) {
      const mine = src.filter((c) => c.track === tq.id); if (!mine.length) continue;
      const free = (t) => t.kind !== 'music' && !used.has(t.id); let t = tracks.find((x) => free(x) && key(x.name) === key(tq.name)) || (tq.id === 'h' && tracks.find((x) => free(x) && x.id === 'h')) || null, k = 1;
      if (t) { // stessa persona: porto la seconda registrazione al volume della prima
        const r = big(p.clips, t.id); if (r) { const a = (await info(r)).speech, b = (await info(big(src, tq.id))).speech; if (a > -80 && b > -80) { const d = Math.max(-18, Math.min(18, a - b)); if (Math.abs(d) >= 1) k = Math.pow(10, d / 20); } }
      } else { t = { ...tq, id: tracks.some((x) => x.id === tq.id) ? 't' + rid(8) : tq.id, solo: false }; if (q.fresh) { const s = (await info(big(src, tq.id))).speech; if (s > -80) t.gain = Math.round(Math.max(-15, Math.min(36, -23 - s)) * 2) / 2; } tracks.push(t); }
      used.add(t.id); map[tq.id] = t.id; const sh = (tq.offset || 0) - (t.offset || 0);
      for (const c of mine) {
        const same = move && k === 1, id = same ? c.id : 'c' + rid(15); made.push(id);
        for (let j = 0; j * E.CH < c.n; j++) {
          const b = await DB.getPcm(c.id, j); if (b && !same) { let o = b; if (k !== 1) { const x = new Int16Array(b), y = new Int16Array(x.length); for (let i = 0; i < x.length; i++) { let v = (x[i] / 32768) * k; const m = v < 0 ? -v : v; if (m > 0.85) v = (v < 0 ? -1 : 1) * (0.85 + 0.14 * Math.tanh((m - 0.85) / 0.14)); y[i] = v * 32767; } o = y.buffer; } await DB.putPcm(id, j, o); }
          did += E.CH; prog?.(Math.min(1, did / tot));
        }
        if (move && !same) await DB.dropClip(c.id); else if (k === 1 && !same) { const a = await DB.getAn(c.id); if (a) await DB.putAn(id, a); }
        clips.push({ id, track: t.id, start: c.start + D + sh, sr: c.sr, n: c.n, ratio: c.ratio || 1 });
      }
      if (tq.mute && !t.mute) hush.push({ track: t.id, a: D, b: D + ql });
    }
  } catch (e) { for (const id of made) await DB.dropClip(id).catch(() => {}); throw e; }
  const mv = (l) => (l || []).map(([a, b]) => [Math.max(0, a) + D, Math.min(ql, b) + D]).filter(([a, b]) => b > a), gaps = [[len, D], ...mv(recGaps(q.recs, 0)), ...mv(q.gaps)];
  return {
    at: D, own: made, joined: Object.values(map).filter((id) => p.tracks.some((t) => t.id === id)).length,
    set: { tracks, clips: [...p.clips, ...clips], gaps: [...(p.gaps || []), ...gaps], cuts: E.normCuts([...p.cuts, ...gaps, ...mv(q.cuts)], D + ql), hush: [...p.hush, ...hush, ...(q.hush || []).filter((h) => map[h.track]).map((h) => ({ track: map[h.track], a: h.a + D, b: h.b + D }))],
      marks: [...p.marks, ...(q.marks || []).map((m) => ({ ...m, t: m.t + D }))], text: [...p.text, ...(q.text || []).map((s) => ({ ...s, track: map[s.track] || s.track, a: s.a + D, b: s.b + D }))],
      recs: [...(p.recs?.length ? p.recs : [[0, len]]), [D, D + ql]], consents: [...(p.consents || []), ...(q.consents || [])] },
  };
}
