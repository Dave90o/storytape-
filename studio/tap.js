// Gira nel thread audio. Registra il microfono così com'è (blocchi da 24.000 campioni a 16 bit)
// e prepara a parte la voce da mandare in chiamata: volume costante, meno ritorno, blocco del fischio.
class Tap extends AudioWorkletProcessor {
  constructor() {
    super(); this.on = false; this.b = new Int16Array(24000); this.i = 0; this.n = 0; this.pk = 0; this.ok = 0; this.c = 0;
    this.e = 0; this.fl = 0.002; this.g = 3; this.max = 20; this.far = 0; this.dk = 1; this.gt = 1; this.mute = 0; this.hs = 0; this.hp = 0; this.hc = 0; this.hz = 0; this.hl = 0; this.hn = 0;
    this.port.onmessage = (e) => { if (e.data === 'go') { this.on = true; this.i = this.n = 0; this.first = true; } else if (e.data === 'end' && this.on) { this.on = false; this.flush(); this.port.postMessage({ end: this.n }); } };
  }
  flush() { if (!this.i) return; const o = this.b.slice(0, this.i); this.port.postMessage({ pcm: o.buffer }, [o.buffer]); this.i = 0; }
  process(inp, outs) {
    const x = inp[0], a = x && x[0], n = a ? a.length : 128, f = inp[1] && inp[1][0], o = outs[0] && outs[0][0]; let s = 0, q = 0;
    if (this.on && this.first) { this.first = false; this.port.postMessage({ first: 1 }); }
    for (let k = 0; k < n; k++) {
      const v = a ? a[k] : 0, m = v < 0 ? -v : v; if (m > this.pk) this.pk = m; s += v * v;
      if (this.on) { this.b[this.i++] = v <= -1 ? -32768 : v >= 1 ? 32767 : v * 32767; this.n++; if (this.i === 24000) this.flush(); }
    }
    if (f) for (let k = 0; k < f.length; k++) q += f[k] * f[k];
    // livelli: la mia voce, il fondo della stanza, la voce che arriva
    const r = Math.sqrt(s / n), dt = n / sampleRate, c = (t) => 1 - Math.exp(-dt / t); this.e += (r - this.e) * c(r > this.e ? 0.01 : 0.08);
    const fr = f ? Math.sqrt(q / f.length) : 0; this.far += (fr - this.far) * c(fr > this.far ? 0.005 : 0.25);
    this.fl += (this.e - this.fl) * (this.e < this.fl ? c(0.1) : c(12)); this.fl = Math.max(0.0002, Math.min(0.03, this.fl));
    const talk = this.e > Math.max(this.fl * 2.5, 0.0025), farOn = this.far > 0.02, mine = this.e * this.g > this.far * 0.5;
    if (talk && (!farOn || mine)) { const w = Math.max(0.5, Math.min(this.max, 0.14 / this.e)); this.g += (w - this.g) * c(w < this.g ? 0.05 : 0.7); }
    this.dk += ((farOn && !mine ? 0.18 : 1) - this.dk) * c(farOn && !mine ? 0.02 : 0.03); this.gt += ((talk ? 1 : 0.35) - this.gt) * c(talk ? 0.008 : 0.2);
    // fischio: un suono forte, fermo e senza respiro
    if (this.hc === 0) { this.hs = this.hp = this.hz = 0; } if (a) for (let k = 0; k < n; k++) { const v = a[k]; this.hs += v * v; if (Math.abs(v) > this.hp) this.hp = Math.abs(v); if (v * this.hl < 0) this.hz++; if (v) this.hl = v; }
    this.hc += n; if (this.hc >= 2048) { const w = Math.sqrt(this.hs / this.hc), hz = (this.hz / 2) * (sampleRate / this.hc); this.hn = w > 0.1 && this.hp / w < 1.75 && hz > 250 ? this.hn + 1 : 0; this.hc = 0; if (this.hn >= 9) { this.hn = 0; this.mute = 3; this.max = Math.max(2, this.max * 0.6); this.g = Math.min(this.g, this.max); this.port.postMessage({ howl: 1 }); } }
    this.mute = Math.max(0, this.mute - dt); const g = this.mute ? 0 : this.g * this.dk * this.gt, g0 = this.lg ?? g; this.lg = g;
    if (o) for (let k = 0; k < o.length; k++) { let y = (a ? a[k] : 0) * (g0 + ((g - g0) * k) / n); const z = y < 0 ? -y : y; if (z > 0.6) y = (y < 0 ? -1 : 1) * (0.6 + 0.35 * Math.tanh((z - 0.6) / 0.35)); o[k] = y; const u = Math.abs(y); if (u > this.ok) this.ok = u; }
    this.c += n; if (this.c >= 4800) { this.port.postMessage({ lv: this.pk > 0.97 ? 1 : Math.min(0.95, this.ok) }); this.pk = this.ok = 0; this.c = 0; }
    return true;
  }
}
registerProcessor('tap', Tap);
