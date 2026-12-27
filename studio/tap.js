// Gira nel thread audio: consegna blocchi da 24.000 campioni a 16 bit, più il livello.
class Tap extends AudioWorkletProcessor {
  constructor() { super(); this.on = false; this.b = new Int16Array(24000); this.i = 0; this.n = 0; this.pk = 0; this.c = 0; this.port.onmessage = (e) => { if (e.data === 'go') { this.on = true; this.i = this.n = 0; this.first = true; } else if (e.data === 'end' && this.on) { this.on = false; this.flush(); this.port.postMessage({ end: this.n }); } }; }
  flush() { if (!this.i) return; const o = this.b.slice(0, this.i); this.port.postMessage({ pcm: o.buffer }, [o.buffer]); this.i = 0; }
  process(inp) {
    const x = inp[0]; const a = x && x[0], n = a ? a.length : 128;
    if (this.on && this.first) { this.first = false; this.port.postMessage({ first: 1 }); }
    for (let k = 0; k < n; k++) {
      const v = a ? a[k] : 0, m = v < 0 ? -v : v; if (m > this.pk) this.pk = m;
      if (this.on) { this.b[this.i++] = v <= -1 ? -32768 : v >= 1 ? 32767 : v * 32767; this.n++; if (this.i === 24000) this.flush(); }
    }
    this.c += n; if (this.c >= 4800) { this.port.postMessage({ lv: this.pk, n: this.n }); this.pk = 0; this.c = 0; }
    return true;
  }
}
registerProcessor('tap', Tap);
