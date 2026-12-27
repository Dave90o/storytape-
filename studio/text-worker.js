// Trascrizione sul dispositivo con Whisper. L'audio non esce da qui: si scarica solo il modello, una volta.
const LIB = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js';
let pipe = null, key = '';
onmessage = async ({ data: d }) => {
  try {
    if (d.c === 'load') {
      const { pipeline } = await import(d.lib || LIB); let gpu = false; try { gpu = !!(navigator.gpu && (await navigator.gpu.requestAdapter())); } catch {}
      if (key !== d.model) {
        const files = {}, progress_callback = (x) => { if (x.status === 'progress' && x.total) { files[x.file] = [x.loaded, x.total]; const s = Object.values(files); postMessage({ prog: s.reduce((a, b) => a + b[0], 0) / s.reduce((a, b) => a + b[1], 0), mb: Math.round(s.reduce((a, b) => a + b[1], 0) / 1e6) }); } };
        const mk = (g) => pipeline('automatic-speech-recognition', d.model, { device: g ? 'webgpu' : 'wasm', dtype: g ? { encoder_model: 'fp32', decoder_model_merged: 'q4' } : 'q8', progress_callback });
        try { pipe = await mk(gpu); } catch (e) { if (!gpu) throw e; gpu = false; pipe = await mk(false); } key = d.model;
      }
      postMessage({ id: d.id, ok: { gpu } });
    } else if (d.c === 'run') {
      const r = await pipe(d.pcm, { language: d.lang, task: 'transcribe', return_timestamps: true });
      postMessage({ id: d.id, ok: (r.chunks?.length ? r.chunks : [{ text: r.text, timestamp: [0, null] }]).map((c) => ({ s: c.text.trim(), a: c.timestamp[0] ?? 0, b: c.timestamp[1] })) });
    }
  } catch (e) { postMessage({ id: d.id, err: String(e?.message || e) }); }
};
