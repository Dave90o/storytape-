// La stanza: chiamata diretta tra i telefoni, e ognuno registra la propria voce.
import * as DB from './db.js';
export const now = () => performance.timeOrigin + performance.now();
export const rid = (n = 10) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');
const HDR = 20;
class Emitter { constructor() { this.h = {}; } on(k, f) { (this.h[k] ||= []).push(f); return this; } emit(k, ...a) { for (const f of this.h[k] || []) f(...a); } }

/* ---------- microfono ---------- */
export class Mic extends Emitter {
  async open({ deviceId } = {}) {
    this.close(); try { if (navigator.audioSession) navigator.audioSession.type = 'play-and-record'; } catch {}
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false, channelCount: 1, ...(deviceId ? { deviceId: { exact: deviceId } } : {}) } });
    const AC = window.AudioContext || window.webkitAudioContext;
    const wire = async (o) => { this.ctx = new AC(o); await this.ctx.audioWorklet.addModule(new URL('./tap.js', import.meta.url)); this.src = this.ctx.createMediaStreamSource(this.stream); };
    try { await wire({ sampleRate: 48000 }); } catch { try { await this.ctx?.close(); } catch {} await wire({}); }
    const n = (this.node = new AudioWorkletNode(this.ctx, 'tap', { numberOfInputs: 2, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 1, channelCountMode: 'explicit' })), z = this.ctx.createGain(); z.gain.value = 0; this.fars = new Map(); const out = this.ctx.createMediaStreamDestination(); n.connect(out); this.send = out.stream;
    this.src.connect(n).connect(z).connect(this.ctx.destination); this.sr = this.ctx.sampleRate; await this.ctx.resume();
    n.port.onmessage = ({ data: d }) => { if (d.lv !== undefined) { this.seen = performance.now(); this.emit('level', d.lv); } if (d.howl) this.emit('howl'); if (d.first) this.emit('first'); if (d.pcm) this.emit('pcm', d.pcm); if (d.end !== undefined) this.emit('end', d.end); };
    this.stream.getAudioTracks()[0].onended = () => this.emit('lost'); this.seen = performance.now();
    this.dog = setInterval(() => { if (performance.now() - this.seen > 2500) { this.emit('lost'); this.ctx.resume().catch(() => {}); } }, 1000);
    return this;
  }
  // la voce che arriva serve a riconoscere il ritorno
  listen(id, stream) { try { this.fars.get(id)?.disconnect(); this.fars.delete(id); if (stream && this.ctx) { const m = this.ctx.createMediaStreamSource(stream); m.connect(this.node, 0, 1); this.fars.set(id, m); } } catch {} }
  go() { this.node.port.postMessage('go'); }
  stop() { this.node.port.postMessage('end'); }
  close() { clearInterval(this.dog); this.stream?.getTracks().forEach((t) => t.stop()); this.ctx?.close().catch(() => {}); this.stream = this.ctx = null; }
}
/* una clip in corso: scrive i blocchi in memoria man mano */
export class Take extends Emitter {
  constructor(mic, clock) { super(); this.mic = mic; this.clock = clock; this.id = 'c' + rid(15); this.k = 0; this.n = 0; this.open = true; const m = mic;
    m.h.first = [() => { this.start = this.clock(); this.emit('start', this); }];
    m.h.pcm = [(b) => { const k = this.k++; this.n += b.byteLength / 2; this.last = DB.putPcm(this.id, k, b).then(() => this.emit('saved', k), (e) => this.emit('full', e)); }];
    m.h.end = [async (n) => { this.stopAt = this.clock(); this.n = n; await this.last; this.finish(); }];
    m.go(); }
  stop() { if (this.open) { this.mic.stop(); this.t = setTimeout(() => this.finish(), 2500); } return new Promise((r) => this.on('close', r)); }
  async finish() { if (!this.open) return; this.open = false; clearTimeout(this.t); await this.last; this.stopAt ||= this.start + (this.n / this.mic.sr) * 1000; this.emit('close', this); }
  get ratio() { const e = (this.stopAt - this.start) / 1000, r = this.n / this.mic.sr / e; return e > 120 && Math.abs(r - 1) < 0.002 ? r : 1; }
}

/* ---------- collegamento ---------- */
function peerOptions() { const q = new URLSearchParams(location.search).get('peer'); if (!q || !/^(localhost|127\.0\.0\.1):\d+$/.test(q)) return { debug: 0 }; const [host, port] = q.split(':'); return { host, port: +port, path: '/', secure: false, debug: 1, config: { iceServers: [] } }; }
function newPeer(id) { return new window.Peer(id, peerOptions()); }
class Net extends Emitter {
  constructor(code, mic) { super(); this.code = code; this.mic = mic; this.calls = new Map(); this.audio = new Map(); this.quiet = false; }
  boot(id) {
    if (this.dead) return; this.peer?.destroy(); const p = (this.peer = newPeer(id));
    p.on('open', () => { this.emit('net', 'ok'); this.ready?.(); });
    p.on('disconnected', () => { this.emit('net', 'riaggancio'); setTimeout(() => { if (!this.dead && this.peer === p && !p.destroyed) p.reconnect(); }, 1500); });
    p.on('error', (e) => { this.emit('neterr', e.type); if (this.dead || this.peer !== p) return; if (['unavailable-id', 'network', 'server-error', 'socket-error', 'socket-closed'].includes(e.type)) setTimeout(() => { if (this.peer === p) this.boot(id); }, 4000); });
    p.on('call', (c) => { c.answer(this.mic.send); this.hear(c); });
    p.on('connection', (c) => this.incoming?.(c));
  }
  call(id) { if (this.calls.has(id) || !this.peer || this.peer.destroyed) return; const c = this.peer.call(id, this.mic.send); if (c) this.hear(c); }
  hear(c) {
    this.calls.get(c.peer)?.close(); this.calls.set(c.peer, c);
    c.on('stream', (s) => { let a = this.audio.get(c.peer); if (!a) { a = document.createElement('audio'); a.autoplay = true; a.playsInline = true; a.muted = this.quiet; document.body.append(a); this.audio.set(c.peer, a); } if (a.srcObject !== s) { a.srcObject = s; a.play().catch(() => this.emit('tap')); } this.mic.listen(c.peer, s); this.emit('hearing', c.peer); });
    c.on('close', () => { if (this.calls.get(c.peer) === c) { this.calls.delete(c.peer); this.mic.listen(c.peer, null); this.audio.get(c.peer)?.remove(); this.audio.delete(c.peer); } });
  }
  setQuiet(q) { this.quiet = q; for (const a of this.audio.values()) a.muted = q; }
  hush(ms) { for (const a of this.audio.values()) a.muted = true; clearTimeout(this.ht); this.ht = setTimeout(() => this.setQuiet(this.quiet), ms); }
  playAll() { for (const a of this.audio.values()) a.play().catch(() => {}); }
  async swap() { const t = this.mic.send.getAudioTracks()[0]; for (const [id, a] of this.audio) if (a.srcObject) this.mic.listen(id, a.srcObject); for (const c of this.calls.values()) { const s = c.peerConnection?.getSenders().find((x) => x.track?.kind === 'audio' || !x.track); await s?.replaceTrack(t); } }
  close() { this.dead = true; this.peer?.destroy(); for (const a of this.audio.values()) a.remove(); }
}
const send = (c, o) => { try { if (c.open) c.send(JSON.stringify(o)); } catch {} };
const num = (x, a, b) => typeof x === 'number' && isFinite(x) && x >= a && x <= b;

export class HostRoom extends Net {
  constructor(code, mic, project, save) { super(code, mic); this.p = project; this.save = save; this.guests = new Map(); this.rec = false; this.base = 'stp-' + code; this.boot(this.base); this.roll = setInterval(() => this.roster(), 5000); }
  incoming(c) {
    let g = null; c.on('data', (d) => { if (typeof d === 'string') { let m; try { m = JSON.parse(d); } catch { return; } if (m.k === 'hello') g = this.hello(c, m) || g; else if (g) this.msg(g, m); } else if (g) this.bin(g, d); });
    c.on('close', () => { if (g && g.c === c) { g.on = false; g.lv = 0; this.emit('people'); this.roster(); } }); c.on('error', () => {});
  }
  hello(c, m) {
    if (!/^[a-z0-9]{6,16}$/.test(m.pid || '')) return null; const name = String(m.name || 'Ospite').slice(0, 40).trim() || 'Ospite'; let g = this.guests.get(m.pid);
    if (!g && [...this.guests.values()].filter((x) => x.on).length >= 5) { send(c, { k: 'full' }); return null; }
    if (!g) this.guests.set(m.pid, (g = { pid: m.pid, have: new Map(), up: new Map() })); g.c = c; g.on = true; g.name = name; g.peer = c.peer; g.dev = String(m.dev || '').slice(0, 40);
    let t = this.p.tracks.find((x) => x.id === m.pid); if (!t) this.emit('track', { id: m.pid, name }); else if (t.name !== name && !t.renamed) { t.name = name; }
    if (m.ok && !this.p.consents.some((x) => x.id === m.pid)) this.p.consents.push({ id: m.pid, name, at: Date.now() });
    this.save(); send(c, { k: 'welcome', title: this.p.title, host: this.p.tracks[0]?.name || '', rec: this.rec, since: this.since || 0 }); this.call(c.peer); this.roster(); this.emit('people'); return g;
  }
  roster() { const l = [...this.guests.values()].filter((g) => g.on).map((g) => ({ id: g.peer, name: g.name })); for (const g of this.guests.values()) if (g.on) send(g.c, { k: 'roster', l }); }
  async msg(g, m) {
    if (m.k === 'ping') send(g.c, { k: 'pong', t: m.t, h: now() });
    else if (m.k === 'lv') { g.lv = +m.v || 0; g.left = +m.left || 0; this.emit('levels'); }
    else if (m.k === 'warn') this.emit('warn', g, String(m.w).slice(0, 80));
    else if (m.k === 'clip' && /^c[a-z0-9]{15}$/.test(m.id) && num(m.start, 1e12, 1e14) && num(m.sr, 8000, 96000)) {
      let c = this.p.clips.find((x) => x.id === m.id); if (c && c.track !== g.pid) return; if (!c) this.p.clips.push((c = { id: m.id, track: g.pid, abs: m.start, sr: m.sr, n: 0, ratio: 1, open: true }));
      const have = new Set(await DB.pcmKeys(m.id)); g.have.set(m.id, have); if (m.n) await this.end(g, m); else send(g.c, { k: 'have', id: m.id, l: ranges(have) }); this.save();
    } else if (m.k === 'end') this.end(g, m);
  }
  async end(g, m) {
    const c = this.p.clips.find((x) => x.id === m.id && x.track === g.pid), have = g.have.get(m.id); if (!c || !have || !num(m.n, 1, 48000 * 3600 * 8)) return; c.want = m.n; if (num(m.ratio, 0.998, 1.002)) c.ratio = m.ratio;
    const tot = Math.ceil(m.n / 24000), miss = []; for (let k = 0; k < tot && miss.length < 4000; k++) if (!have.has(k)) miss.push(k);
    if (miss.length) send(g.c, { k: 'have', id: m.id, l: ranges(have) }); else { c.n = m.n; c.open = false; send(g.c, { k: 'done', id: m.id }); this.emit('people'); } this.save();
  }
  async bin(g, d) {
    const b = d instanceof ArrayBuffer ? d : d.buffer ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : await d.arrayBuffer(); if (b.byteLength <= HDR || b.byteLength > HDR + 48000) return;
    const id = String.fromCharCode(...new Uint8Array(b, 0, 16)), k = new DataView(b).getUint32(16), have = g.have.get(id), c = this.p.clips.find((x) => x.id === id && x.track === g.pid); if (!have || !c || k > 60000) return;
    try { await DB.putPcm(id, k, b.slice(HDR)); } catch (e) { this.emit('fullhost', e); return; }
    have.add(k); c.n = Math.max(c.n, k * 24000 + (b.byteLength - HDR) / 2); send(g.c, { k: 'ack', id, i: k });
    if (c.want && have.size >= Math.ceil(c.want / 24000)) { c.n = c.want; if (c.open) { c.open = false; send(g.c, { k: 'done', id }); this.save(); this.emit('people'); } }
  }
  record(on) { this.rec = on; this.since = on ? now() : 0; for (const g of this.guests.values()) if (g.on) send(g.c, { k: 'rec', on, since: this.since }); }
  tell(text) { for (const g of this.guests.values()) if (g.on) send(g.c, { k: 'note', text }); }
  bye() { for (const g of this.guests.values()) if (g.on) send(g.c, { k: 'bye' }); }
  close() { clearInterval(this.roll); super.close(); }
}
const ranges = (set) => { const s = [...set].sort((a, b) => a - b), o = []; for (const k of s) { const l = o[o.length - 1]; if (l && k === l[1] + 1) l[1] = k; else o.push([k, k]); } return o; };

export class GuestRoom extends Net {
  constructor(code, mic, me) {
    super(code, mic); this.me = me; this.off = 0; this.best = []; this.store = { id: 'g-' + code, created: Date.now(), guest: true, clips: [] }; this.q = new Map(); this.busy = false;
    DB.getProject('g-' + code).then(async (s) => { if (s) this.store.clips = s.clips.filter((c) => !this.store.clips.some((x) => x.id === c.id)).concat(this.store.clips); for (const c of this.store.clips) if (!c.n && !c.done) { const k = await DB.pcmKeys(c.id); c.n = k.length ? (Math.max(...k) + 1) * 24000 : 0; if (!c.n) c.done = true; } this.boot('stp-' + code + '-' + me.pid + rid(4)); });
    this.ready = () => this.dial(); this.tick = setInterval(() => { if (this.c?.open) send(this.c, { k: 'ping', t: now() }); else if (!this.dead && this.peer?.open && now() - (this.tried || 0) > 6000) this.dial(); }, 2000);
  }
  clock() { return now() + this.off; }
  dial() {
    this.tried = now(); this.c?.close(); const c = (this.c = this.peer.connect('stp-' + this.code, { reliable: true, serialization: 'raw' })); if (!c) return;
    c.on('open', () => { send(c, { k: 'hello', pid: this.me.pid, name: this.me.name, ok: true, dev: this.me.dev }); for (let i = 0; i < 5; i++) setTimeout(() => send(c, { k: 'ping', t: now() }), i * 150); });
    c.on('data', (d) => { if (this.c === c && typeof d === 'string') this.msg(JSON.parse(d)); }); c.on('close', () => { if (this.c === c) this.emit('state', 'cerco'); }); c.on('error', () => {});
  }
  msg(m) {
    if (m.k === 'pong') { const r = now() - m.t; this.best.push([r, m.h + r / 2 - now()]); if (this.best.length > 12) this.best.shift(); this.off = this.best.reduce((a, b) => (b[0] < a[0] ? b : a))[1]; }
    else if (m.k === 'welcome') { this.emit('state', 'dentro', m); setTimeout(() => { for (const c of this.store.clips) if (!c.done) this.offer(c); }, 900); this.emit('rec', m.rec, m.since); }
    else if (m.k === 'roster') { for (const x of m.l) if (x.id !== this.peer.id && this.peer.id < x.id) this.call(x.id); this.emit('roster', m.l); }
    else if (m.k === 'rec') this.emit('rec', m.on, m.since);
    else if (m.k === 'have') { const q = this.q.get(m.id); if (q) { q.got = new Set(); for (const [a, b] of m.l) for (let k = a; k <= b; k++) q.got.add(k); q.sent = new Set(q.got); q.live = true; this.pump(); } }
    else if (m.k === 'ack') { this.q.get(m.id)?.got.add(m.i); this.emit('left'); }
    else if (m.k === 'done') { const c = this.store.clips.find((x) => x.id === m.id); if (c) { c.done = true; const q = this.q.get(m.id); if (q) for (let k = 0; k < q.tot; k++) q.got.add(k); DB.putProject(this.store); this.emit('left'); } }
    else if (m.k === 'note') this.emit('note', m.text); else if (m.k === 'bye') this.emit('bye'); else if (m.k === 'full') this.emit('state', 'pieno');
  }
  offer(c) { let q = this.q.get(c.id); if (!q) this.q.set(c.id, (q = { got: new Set(), sent: new Set(), tot: 0 })); q.live = false; if (c.n) q.tot = Math.ceil(c.n / 24000); if (this.c) send(this.c, { k: 'clip', id: c.id, start: c.start, sr: c.sr, n: c.n || 0, ratio: c.ratio || 1 }); }
  begin(take) { const c = { id: take.id, start: take.start, sr: take.mic.sr }; this.store.clips.push(c); DB.putProject(this.store); this.offer(c); }
  saved(take, k) { const q = this.q.get(take.id); if (q) { q.tot = Math.max(q.tot, k + 1); this.pump(); } }
  finish(take) { const c = this.store.clips.find((x) => x.id === take.id); if (!c) return; c.n = take.n; c.ratio = take.ratio; const q = this.q.get(c.id); if (q) q.tot = Math.ceil(c.n / 24000); DB.putProject(this.store); if (this.c) send(this.c, { k: 'end', id: c.id, n: c.n, ratio: c.ratio }); this.pump(); }
  left() { let n = 0; for (const q of this.q.values()) n += Math.max(0, q.tot - q.got.size); return n; }
  async pump() {
    if (this.busy) return; this.busy = true;
    try {
      for (const [id, q] of this.q) for (let k = 0; k < q.tot; k++) {
        if (!q.live || q.sent.has(k)) continue; const c = this.c; if (!c?.open) return;
        while (c.open && c.dataChannel.bufferedAmount > 400000) await new Promise((r) => setTimeout(r, 60)); if (!c.open) return;
        const b = await DB.getPcm(id, k); if (!b) continue; const o = new Uint8Array(HDR + b.byteLength); for (let i = 0; i < 16; i++) o[i] = id.charCodeAt(i); new DataView(o.buffer).setUint32(16, k); o.set(new Uint8Array(b), HDR); q.sent.add(k); c.send(o.buffer);
      }
    } finally { this.busy = false; }
  }
  level(v) { if (this.c?.open) send(this.c, { k: 'lv', v: Math.round(v * 1000) / 1000, left: this.left() }); }
  warn(w) { if (this.c) send(this.c, { k: 'warn', w }); }
  close() { clearInterval(this.tick); super.close(); }
}
