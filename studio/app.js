import * as E from './engine.js';
import * as DB from './db.js';
import { Mic, Take, HostRoom, GuestRoom, rid, now } from './room.js';
const $ = (s, r = document) => r.querySelector(s), app = $('#app');
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const COL = ['#F6EBB5', '#BFE3C0', '#BBD9F2', '#F5C6CF', '#D6C8F0', '#F8CFA6'];
const mmss = (t) => { t = Math.max(0, t); const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = Math.floor(t) % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0'); };
let tt; function toast(s, ms = 3200) { const t = $('#toast'); t.textContent = s; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), ms); }
function ask(title, body, yes, red) { return new Promise((r) => { const d = document.createElement('dialog'); d.innerHTML = `<h2>${esc(title)}</h2><p>${esc(body)}</p><div class="row" style="margin-top:18px"><button class="b gh f" value="0">Annulla</button><button class="b f ${red ? 'red' : 'pri'}" value="1">${esc(yes)}</button></div>`; document.body.append(d); d.addEventListener('click', (e) => { const v = e.target.value; if (v) { d.remove(); r(v === '1'); } }); d.addEventListener('cancel', () => { d.remove(); r(false); }); d.showModal(); }); }
const head = (t, back) => `<header>${back ? '<button class="b sq gh" id="back" aria-label="Indietro">‹</button>' : '<img src="/img/icona-64.png" alt="">'}<b>${esc(t)}</b><span id="hx" class="row"></span></header>`;
const store = (k, v) => { try { if (v === undefined) return localStorage.getItem('st-' + k) || ''; localStorage.setItem('st-' + k, v); } catch { return ''; } };
let lock; async function awake(on) { try { if (on) { lock = await navigator.wakeLock?.request('screen'); } else { await lock?.release(); lock = null; } } catch {} }
let wantAwake = false; document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && wantAwake) awake(true); });
let guard = false; window.addEventListener('beforeunload', (e) => { if (guard) { e.preventDefault(); e.returnValue = ''; } });
const micErr = (e) => e?.name === 'NotAllowedError' ? 'Il microfono è bloccato. Tocca l’icona accanto all’indirizzo della pagina, consenti il microfono e riprova.' : e?.name === 'NotFoundError' ? 'Non trovo nessun microfono.' : !navigator.mediaDevices ? 'Questo browser non può registrare. Copia il link e aprilo in Safari su iPhone o in Chrome su Android.' : 'Il microfono non parte. Chiudi le altre app che lo usano e riprova.';

/* ---------- lavori in sottofondo ---------- */
const W = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }), wait = new Map(); let wid = 0;
W.onmessage = ({ data: d }) => { const w = wait.get(d.id); if (!w) return; if (d.prog !== undefined) return w.p?.(d.prog, d.w); wait.delete(d.id); d.err ? w.n(new Error(d.err)) : w.o(d.ok); };
W.onerror = (e) => toast('Errore interno: ' + e.message);
const work = (c, a = {}, p) => new Promise((o, n) => { const id = ++wid; wait.set(id, { o, n, p }); W.postMessage({ id, c, a }); });

export const newTrack = (id, name, i, kind = 'voice') => ({ id, name, color: COL[i % COL.length], kind, gain: 0, mute: false, solo: false, offset: 0, ...(kind === 'voice' ? { denoise: 0.35, dereverb: 0.25, level: 0.35, deess: 0.25, low: 0, mid: 0, high: 0, pitch: 0, reverb: 0, size: 0.4 } : { at: 0, fadeIn: 0.5, fadeOut: 2, duck: 14, anchor: 'start', gain: -6 }) });
const newProject = (title, name) => ({ id: 'p' + rid(12), code: rid(10), title, created: Date.now(), tracks: [newTrack('h', name, 0)], clips: [], cuts: [], hush: [], marks: [], text: [], consents: [], lead: 0, tape: 0, questions: '', host: name });

/* ================= INIZIO ================= */
async function home() {
  history.replaceState(null, '', location.pathname + location.search); document.title = 'Storytape Studio'; const ps = (await DB.listProjects()).filter((p) => !p.guest); for (const p of ps) if (p.clips.some((c) => c.start === undefined)) await repair(p);
  app.innerHTML = head('Storytape Studio') + `<main class="nar"><h1>Un’intervista, ognuno dal suo telefono.</h1><p>Mandi un link, parlate, e ogni voce resta su una traccia sua, col suo nome. Poi la monti qui.</p>
  <div class="st" style="margin:20px 0"><button class="b pri w" id="new">Nuova intervista</button><button class="b w" id="imp">Apri un file audio o un progetto</button><input type="file" id="file" hidden multiple accept="audio/*,video/mp4,.m4a,.mp3,.wav,.storystudio"></div>
  ${ps.length ? '<h2>Le tue interviste</h2>' : ''}<div class="st" id="list">${ps.map((p) => `<div class="it"><button class="t" data-o="${esc(p.id)}"><b>${esc(p.title)}</b><small>${new Date(p.created).toLocaleDateString('it-IT', { day: 'numeric', month: 'long' })} · ${p.clips.length ? mmss(E.sourceLength(p)) : 'niente di registrato'} · ${p.tracks.filter((t) => t.kind !== 'music').map((t) => esc(t.name)).join(', ')}</small></button><button class="b sq gh" data-r="${esc(p.id)}" aria-label="Riapri la stanza di ${esc(p.title)}">●</button><button class="b sq gh" data-d="${esc(p.id)}" aria-label="Elimina ${esc(p.title)}">✕</button></div>`).join('')}</div>
  <p class="sm" style="margin-top:28px">L’audio resta sui vostri telefoni: passa direttamente dall’uno all’altro, senza essere conservato su un server. Per mettervi in contatto la pagina usa il servizio pubblico PeerJS e un server STUN di Google, che vedono gli indirizzi IP ma non ascoltano. Se la rete blocca il collegamento diretto, l’audio passa cifrato da un ripetitore di PeerJS.</p></main>`;
  $('#new').onclick = setup; $('#imp').onclick = () => $('#file').click(); $('#file').onchange = (e) => importNew([...e.target.files]);
  $('#list').onclick = async (e) => { const b = e.target.closest('button'); if (!b) return; const id = b.dataset.o || b.dataset.r || b.dataset.d, p = await DB.getProject(id); if (b.dataset.o) p.clips.length ? editor(p) : studio(p); else if (b.dataset.r) studio(p); else if (await ask('Eliminare «' + p.title + '»?', 'Si cancellano la registrazione, il montaggio e il testo. Non si può annullare.', 'Elimina', true)) { await DB.dropProject(p); home(); } };
}
function setup() {
  app.innerHTML = head('Nuova intervista', true) + `<main class="nar"><form class="st" style="margin-top:10px"><label class="fl">Titolo<input type="text" id="ti" required maxlength="90" placeholder="Il canile di Mantova"></label><label class="fl">Il tuo nome<input type="text" id="na" required maxlength="40" value="${esc(store('name'))}"></label><label class="fl">Scaletta, una domanda per riga<textarea id="qu" placeholder="Chi è stato il primo cane che avete preso?&#10;- Raccontami quel giorno&#10;- Dov’è finito poi?"></textarea></label><p class="sm">Le righe che cominciano con un trattino diventano rilanci. La scaletta la vedi solo tu.</p><button class="b pri w">Apri la stanza</button></form></main>`;
  $('#back').onclick = home; $('form').onsubmit = async (e) => { e.preventDefault(); const n = $('#na').value.trim(); store('name', n); const p = newProject($('#ti').value.trim(), n); p.questions = $('#qu').value; await DB.putProject(p); studio(p); };
}

// se la pagina si è chiusa a metà registrazione, rimette in ordine quello che era già salvato
async function repair(p) {
  for (const c of p.clips) { if (c.open && c.track === 'h') { const k = await DB.pcmKeys(c.id); c.n = Math.max(c.n, k.length ? (Math.max(...k) + 1) * 24000 : 0); c.open = false; } if (c.abs) c.start = (c.abs - p.t0) / 1000; }
  for (const r of p.recs || []) if (!r[1]) r[1] = Math.max(r[0], ...p.clips.filter((c) => c.start >= r[0] - 1).map((c) => c.start + c.n / c.sr)); await DB.putProject(p);
}
/* ================= STANZA, CHI CONDUCE ================= */
async function studio(p) {
  await repair(p);
  try { await navigator.storage?.persist?.(); } catch {} const link = location.origin + location.pathname + location.search + '#' + p.code; let mic = new Mic(), room, take = null, rec = false, hp = store('hp') !== '0', msgs = '', t0rec = 0;
  const save = (() => { let t; return () => { clearTimeout(t); t = setTimeout(() => DB.putProject(p), 300); }; })();
  app.innerHTML = head(p.title, true) + `<main id="st"><div class="two"><div><div class="clock" id="ck">0:00</div><div class="lamp" id="lamp">Pronto</div><div id="al"></div>
  <div class="card st inv"><b>Invita</b><p class="sm">Chi riceve il link lo apre in Safari su iPhone o in Chrome su Android, scrive il nome ed entra. Se siete in più persone nella stessa stanza, ognuno usa il suo telefono e i suoi auricolari.</p><div class="row"><button class="b pri f" id="sh">Manda il link</button><button class="b" id="cp">Copia</button></div></div><div class="tapes" id="tp"></div>
  <div class="card"><label class="ck"><input type="checkbox" id="hp" ${hp ? 'checked' : ''}><span>Ho gli auricolari<small>Senza, la voce passa dal filtro anti-eco e perde qualità.</small></span></label><label class="ck"><input type="checkbox" id="qt"><span>Sono nella stessa stanza di un altro<small>Spegne l’audio in arrivo, così non rientra nel microfono.</small></span></label></div></div>
  <div><div class="row" style="margin-top:14px"><button class="b f" id="m1">★ Bello</button><button class="b f" id="m2">✂ Da tagliare</button></div><h2>Scaletta</h2><ul class="qs" id="qs"></ul><details><summary>Modifica la scaletta</summary><textarea id="qe"></textarea></details></div></div>
  <div class="bar"><button class="b red" id="rb" disabled>● Registra</button><button class="b" id="fin">Vai al montaggio</button></div></main>`;
  const lv = { h: 0 }; let neterr = false;
  const people = () => { const l = [{ id: 'h', name: p.tracks[0].name, on: true, me: true }, ...[...(room?.guests.values() || [])].map((g) => ({ id: g.pid, name: g.name, on: g.on, left: g.left, dev: g.dev }))]; $('#tp').innerHTML = l.map((x) => { const t = p.tracks.find((q) => q.id === x.id); return `<div class="tape ${x.on ? '' : 'off'}" data-t="${esc(x.id)}" style="--c:${t?.color || COL[1]}"><div class="nm">${esc(x.name)}</div><div class="wd"><i></i><i></i></div><div class="vu"><i></i></div><small></small></div>`; }).join(''); levels(); };
  const levels = () => { for (const el of $('#tp').children) { const id = el.dataset.t, g = room?.guests.get(id), v = id === 'h' ? lv.h : g?.lv || 0, i = $('.vu i', el); i.style.width = Math.min(100, Math.sqrt(v) * 100) + '%'; i.className = v > 0.97 ? 'hot' : ''; el.classList.toggle('sp', v > 0.06); const hot = v > 0.97, sm = $('small', el); const s = id === 'h' ? (hot ? 'Troppo forte: allontana il microfono' : 'Tu') : !g?.on ? 'Collegamento perso, sta riprovando' : hot ? 'Troppo forte' : g.left > 3 ? `Arriva con ${Math.round(g.left / 2)} s di ritardo` : g.dev || 'Collegato'; if (sm.textContent !== s) sm.textContent = s; } };
  const alert = (s, good) => { $('#al').innerHTML = s ? `<div class="alert ${good ? 'good' : ''}">${esc(s)}</div>` : ''; };
  const qs = () => { const l = p.questions.split('\n').filter((x) => x.trim()); $('#qs').innerHTML = l.length ? l.map((x, i) => `<li tabindex="0" class="${/^\s*[-–•]/.test(x) ? 'sub' : ''} ${(p.asked || []).includes(i) ? 'dn' : ''}" data-i="${i}">${esc(x.replace(/^\s*[-–•]\s*/, ''))}</li>`).join('') : '<p class="sm">Nessuna domanda. Aggiungile qui sotto.</p>'; };
  const qt = (e) => { const li = e.target.closest('li'); if (!li) return; const i = +li.dataset.i; p.asked = p.asked || []; p.asked = p.asked.includes(i) ? p.asked.filter((x) => x !== i) : [...p.asked, i]; qs(); save(); }; $('#qs').onclick = qt; $('#qs').onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); qt(e); } };
  $('#qe').value = p.questions; $('#qe').oninput = (e) => { p.questions = e.target.value; p.asked = []; qs(); save(); }; qs(); people();
  $('#sh').onclick = async () => { const text = `Ciao! Per l’intervista apri questo link, meglio con gli auricolari:`; if (navigator.share) try { await navigator.share({ title: p.title, text, url: link }); return; } catch (e) { if (e.name === 'AbortError') return; } await navigator.clipboard.writeText(link); toast('Link copiato: incollalo in WhatsApp'); };
  $('#cp').onclick = async () => { try { await navigator.clipboard.writeText(link); toast('Link copiato'); } catch { prompt('Copia il link', link); } }; $('#cp').dataset.link = link;
  const T = () => (p.t0 ? (now() - p.t0) / 1000 : 0), mark = (k) => { if (!rec) return toast('I segni si mettono mentre registri'); p.marks.push({ t: T(), k }); save(); toast(k === 'ok' ? 'Segnato: momento bello' : 'Segnato: da tagliare'); }; $('#m1').onclick = () => mark('ok'); $('#m2').onclick = () => mark('no');
  async function openMic() {
    try { await mic.open({ headphones: hp }); } catch (e) { alert(micErr(e)); $('#rb').disabled = true; return false; }
    mic.h.level = [(v) => { lv.h = v; levels(); }]; mic.h.lost = [() => { if (rec && take?.open) { alert('Il tuo microfono si è fermato. Riprendo con una clip nuova.'); const t = take; take = null; t.finish(); setTimeout(async () => { if (rec && (await openMic())) { await room.swap(mic.stream); start(); alert(''); } }, 800); } }]; $('#rb').disabled = false; return true;
  }
  function start() { const t = (take = new Take(mic, now)), c = { id: t.id, track: 'h', sr: mic.sr, n: 0, ratio: 1, open: true }; t.on('start', () => { c.abs = t.start; p.clips.push(c); save(); }).on('saved', (k) => { c.n = t.n; if (k % 10 === 0) save(); }).on('full', () => alert('Memoria del telefono piena: ferma la registrazione e libera spazio.')).on('close', () => { c.n = t.n; c.ratio = t.ratio; c.open = false; save(); }); }
  const settle = () => { for (const c of p.clips) if (c.abs) c.start = (c.abs - p.t0) / 1000; };
  async function toggle() {
    const b = $('#rb'); b.disabled = true;
    if (!rec) { rec = true; guard = true; wantAwake = true; awake(true); p.t0 ||= now(); (p.recs ||= []).push([T(), null]); t0rec = now(); start(); room.record(true); }
    else { rec = false; p.recs[p.recs.length - 1][1] = T(); room.record(false); await take?.stop(); take = null; settle(); await DB.putProject(p); guard = false; toast('Registrazione salvata'); }
    $('#st').classList.toggle('rec', rec); $('#lamp').textContent = rec ? 'In registrazione' : 'In pausa'; b.textContent = rec ? '■ Ferma' : '● Riprendi'; b.disabled = false;
  }
  $('#rb').onclick = toggle; $('#hp').onchange = async (e) => { if (rec) { e.target.checked = hp; return toast('Cambialo quando non registri'); } hp = e.target.checked; store('hp', hp ? '1' : '0'); if (await openMic()) await room?.swap(mic.stream); }; $('#qt').onchange = (e) => room?.setQuiet(e.target.checked);
  const clock = setInterval(() => { const d = (p.recs || []).reduce((s, [a, b]) => s + ((b ?? T()) - a), 0); $('#ck').textContent = mmss(d); }, 300);
  const out = () => { room?.close(); mic.close(); guard = false; wantAwake = false; awake(false); };
  const quiet = () => { clearInterval(clock); mic.h = {}; if (room) room.h = {}; };
  const pending = () => p.clips.some((c) => c.open && c.track !== 'h');
  $('#back').onclick = async () => { if (rec) return toast('Prima ferma la registrazione'); if (pending() && !(await ask('Uscire adesso?', 'Sta ancora arrivando l’audio degli ospiti. Se esci, puoi riaprire la stanza e lo riprende da dov’era, se l’ospite ha ancora la pagina aperta.', 'Esci'))) return; settle(); await DB.putProject(p); quiet(); out(); home(); };
  $('#fin').onclick = async () => {
    if (rec) return toast('Prima ferma la registrazione'); if (!p.clips.some((c) => c.n)) return toast('Non c’è ancora niente da montare');
    if (pending()) { const b = $('#fin'); b.disabled = true; b.textContent = 'Aspetto l’audio…'; const lim = now() + 600000; let stuck = 0, was = 0; while (pending() && now() < lim && stuck < 40) { await new Promise((r) => setTimeout(r, 250)); const s = p.clips.reduce((x, c) => x + c.n, 0); stuck = s === was ? stuck + 1 : 0; was = s; } b.disabled = false; b.textContent = 'Vai al montaggio'; if (pending() && !(await ask('Manca un pezzo', 'L’audio di un ospite non è arrivato tutto. Chiedigli di riaprire il link: riparte da solo. Oppure monta con quello che c’è.', 'Monta lo stesso'))) return; }
    room.bye(); settle(); const r = (p.recs || []).filter((x) => x[1]); if (r.length) { const ex = [[0, r[0][0]]]; for (let i = 1; i < r.length; i++) ex.push([r[i - 1][1], r[i][0]]); p.cuts = [...p.cuts, ...ex.filter(([a, b]) => b - a > 0.3)]; } p.fresh = true; await DB.putProject(p); quiet(); setTimeout(out, 600); editor(p);
  };
  try { const q = await navigator.storage.estimate(), f = (q.quota - q.usage) / 1e6; if (f < 1500) alert(`Spazio libero per circa ${Math.floor(f / 6 / 3)} minuti con tre voci. Elimina qualche vecchia intervista se ti serve di più.`); } catch {}
  if (!(await openMic())) return; room = new HostRoom(p.code, mic, p, save);
  room.on('track', ({ id, name }) => { p.tracks.push(newTrack(id, name, p.tracks.length)); toast(name + ' è entrato'); }).on('people', people).on('levels', levels).on('warn', (g, w) => alert(g.name + ': ' + w)).on('fullhost', () => alert('Memoria piena: non riesco a salvare l’audio degli ospiti.')).on('tap', () => document.addEventListener('click', () => room.playAll(), { once: true })).on('neterr', (t) => { if (t !== 'peer-unavailable') neterr = true; if (t === 'unavailable-id') alert('La stanza è ancora aperta altrove. Riprovo tra poco.'); else if (['network', 'server-error', 'socket-error'].includes(t)) alert('Non riesco a collegarmi. Controlla internet, riprovo da solo.'); }).on('net', (s) => { if (s === 'ok' && neterr) { alert(''); neterr = false; } });
  people();
}

/* ================= STANZA, OSPITE ================= */
function guest(code) {
  document.title = 'Intervista · Storytape'; let pid = store('pid-' + code); if (!pid) { pid = rid(8); store('pid-' + code, pid); }
  app.innerHTML = head('Intervista') + `<main class="nar"><h1>Ciao! Come ti chiami?</h1><form class="st"><label class="fl">Nome<input type="text" id="na" required maxlength="40" autocomplete="given-name" value="${esc(store('name'))}"></label><label class="ck"><input type="checkbox" id="hp" checked><span>Ho gli auricolari<small>Fanno la differenza più grande: vanno bene anche quelli del telefono.</small></span></label><label class="ck"><input type="checkbox" id="qt"><span>Sono nella stessa stanza di un altro partecipante<small>Spegne l’audio in arrivo, così le voci non si mescolano.</small></span></label><label class="ck"><input type="checkbox" id="ok" required><span>Accetto che la mia voce venga registrata per questa intervista</span></label><button class="b pri w" id="go">Entra</button></form><div id="al"></div><p class="sm" style="margin-top:18px">Prima di entrare: stanza piccola e silenziosa, porta chiusa, telefono in «Non disturbare».</p></main>`;
  $('form').onsubmit = async (e) => { e.preventDefault(); const b = $('#go'); b.disabled = true; const name = $('#na').value.trim(), hp = $('#hp').checked, mic = new Mic(); store('name', name); try { await mic.open({ headphones: hp }); } catch (x) { b.disabled = false; $('#al').innerHTML = `<div class="alert">${esc(micErr(x))}</div>`; return; } inside(code, { pid, name, dev: /iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad/.test(navigator.userAgent) ? 'iPad' : /Android/.test(navigator.userAgent) ? 'Android' : 'Computer' }, mic, hp, $('#qt').checked); };
}
function inside(code, me, mic, hp, quiet) {
  try { navigator.storage?.persist?.(); } catch {} let take = null, rec = false, since = 0, bye = false; wantAwake = true; awake(true);
  app.innerHTML = head('Intervista') + `<main class="nar" id="st"><div class="clock" id="ck">0:00</div><div class="lamp" id="lamp">Mi collego…</div><div id="al"></div><div class="tapes"><div class="tape" id="me"><div class="nm">${esc(me.name)}</div><div class="wd"><i></i><i></i></div><div class="vu"><i></i></div><small>La tua voce</small></div></div><p id="who" style="margin-bottom:12px"></p><div class="card" id="up"><b id="ut">Tieni questa pagina aperta e lo schermo acceso.</b><p class="sm" id="us">Puoi parlare normalmente: ti sentono tutti.</p></div></main>`;
  const room = new GuestRoom(code, mic, me); room.setQuiet(quiet); const alert = (s) => { $('#al').innerHTML = s ? `<div class="alert">${esc(s)}</div>` : ''; }; let lt = 0, joined = false, hostName = '';
  const wire = () => { mic.h.level = [(v) => { const i = $('#me .vu i'); i.style.width = Math.min(100, Math.sqrt(v) * 100) + '%'; i.className = v > 0.97 ? 'hot' : ''; $('#me').classList.toggle('sp', v > 0.06); if (now() - lt > 180) { lt = now(); room.level(v); } }]; mic.h.lost = [async () => { if (wire.busy) return; wire.busy = true; const t = take; take = null; if (t) { t.finish(); room.warn('microfono interrotto, riprende da solo'); } try { await mic.open({ headphones: hp }); wire(); await room.swap(mic.stream); if (rec) start(); alert(''); } catch { alert('Il microfono si è fermato, forse per una chiamata. Tocca lo schermo per riprendere.'); document.addEventListener('click', () => { wire.busy = false; mic.emit('lost'); }, { once: true }); } setTimeout(() => (wire.busy = false), 1500); }]; }; wire();
  function start() { if (take) return; take = new Take(mic, () => room.clock()); const t = take; t.on('start', () => room.begin(t)).on('saved', (k) => room.saved(t, k)).on('full', () => { alert('Il telefono non ha più spazio.'); room.warn('memoria piena'); }).on('close', () => { room.finish(t); left(); }); }
  const lamp = (s) => { $('#lamp').textContent = s; };
  const left = () => { const n = room.left(); guard = rec || n > 0; if (bye && !rec && !n && !take && !room.dead) setTimeout(() => { mic.h = {}; room.close(); mic.close(); awake(false); }, 500); if (rec) { $('#ut').textContent = 'Tieni questa pagina aperta e lo schermo acceso.'; $('#us').textContent = n > 8 ? 'La linea è lenta, ma la tua voce è al sicuro sul telefono e arriva dopo.' : 'La tua voce viene salvata man mano.'; } else if (n) { $('#ut').textContent = 'Non chiudere ancora.'; $('#us').textContent = `Mando gli ultimi ${Math.ceil(n / 2)} secondi.`; } else if (take === null && room.q.size) { $('#ut').textContent = bye ? 'Finito, grazie! Puoi chiudere la pagina.' : 'Tutto inviato.'; $('#us').textContent = bye ? 'La tua voce è arrivata tutta.' : 'Resta qui finché l’intervista non è finita.'; } };
  room.on('state', (s, m) => { if (s === 'dentro') { joined = true; hostName = m.host; lamp(rec ? 'In registrazione' : 'Collegato'); alert(''); } else if (s === 'pieno') lamp('La stanza è piena'); else if (!bye) lamp(rec ? 'Continuo a registrare, cerco la linea' : 'Cerco la linea…'); })
    .on('rec', (on, s) => { if (on === rec) return; rec = on; since = s; $('#st').classList.toggle('rec', on); lamp(on ? 'In registrazione' : 'In pausa'); if (on) start(); else { const t = take; t?.stop().then(() => { if (take === t) take = null; left(); }); } left(); })
    .on('roster', (l) => { const o = l.filter((x) => x.id !== room.peer.id).map((x) => x.name); if (hostName) o.unshift(hostName); $('#who').textContent = o.length ? 'Con te: ' + o.join(', ') : ''; }).on('left', left).on('bye', () => { bye = true; lamp('Intervista finita'); wantAwake = false; left(); }).on('tap', () => { alert('Tocca lo schermo per sentire gli altri.'); document.addEventListener('click', () => { room.playAll(); alert(''); }, { once: true }); }).on('neterr', (t) => { if (t === 'peer-unavailable' && !joined) lamp('Chi conduce non è ancora entrato. Aspetto…'); else if (t === 'network') lamp('Manca internet, riprovo'); });
  setInterval(() => { if (rec) $('#ck').textContent = mmss((room.clock() - since) / 1000); }, 300);
}

/* ================= FILE ================= */
async function decode(f) {
  const AC = window.OfflineAudioContext || window.webkitOfflineAudioContext, c = new AC(1, 1, E.SR), b = await c.decodeAudioData(await f.arrayBuffer()), n = b.length, o = new Int16Array(n), chs = Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i));
  for (let i = 0; i < n; i++) { let v = 0; for (const x of chs) v += x[i]; v /= chs.length; o[i] = v < -1 ? -32768 : v > 1 ? 32767 : v * 32767; } const id = 'c' + rid(15); await DB.putLong(id, o); return { id, start: 0, sr: E.SR, n, ratio: 1 };
}
async function addFile(p, f, kind) { const t = newTrack('t' + rid(8), f.name.replace(/\.[^.]+$/, '').slice(0, 40), p.tracks.length, kind), c = await decode(f); c.track = t.id; p.tracks.push(t); p.clips.push(c); return t; }
async function importNew(files) {
  if (!files.length) return; const pf = files.find((f) => f.name.endsWith('.storystudio')); toast('Apro il file…', 60000);
  try { let p; if (pf) p = await readBundle(pf); else { p = newProject(files[0].name.replace(/\.[^.]+$/, '').slice(0, 80), 'Voce'); p.tracks = []; for (const f of files) await addFile(p, f, 'voice'); p.fresh = true; } await DB.putProject(p); toast('Aperto'); editor(p); } catch (e) { console.error(e); toast(/quota/i.test(e.name + e.message) ? 'Non c’è abbastanza spazio in memoria per questi file.' : 'Non riesco ad aprire questo file. Prova con MP3, M4A o WAV.', 5000); }
}
async function bundle(p) { const j = new TextEncoder().encode(JSON.stringify({ v: 1, p })), h = new Uint8Array(12); h.set(new TextEncoder().encode('STSTUDIO')); new DataView(h.buffer).setUint32(8, j.length); const parts = [h, j]; for (const c of p.clips) { let left = c.n; for (let k = 0; left > 0; k++) { const w = Math.min(E.CH, left) * 2, b = (await DB.getPcm(c.id, k)) || new ArrayBuffer(w); parts.push(new Blob([b.slice(0, w)])); left -= w / 2; } } return new Blob(parts, { type: 'application/octet-stream' }); }
async function readBundle(f) {
  const h = await f.slice(0, 12).arrayBuffer(); if (new TextDecoder().decode(h.slice(0, 8)) !== 'STSTUDIO') throw new Error('formato'); const n = new DataView(h).getUint32(8), { p } = JSON.parse(await f.slice(12, 12 + n).text()); let at = 12 + n; const map = {}; for (const c of p.clips) { const id = 'c' + rid(15); map[c.id] = id; let left = c.n; for (let k = 0; left > 0; k++) { const w = Math.min(E.CH, left) * 2; await DB.putPcm(id, k, await f.slice(at, at + w).arrayBuffer()); at += w; left -= w / 2; } c.id = id; }
  p.id = 'p' + rid(12); p.created = Date.now(); for (const t of p.tracks) if (!/^#[0-9a-f]{6}$/i.test(t.color)) t.color = COL[0]; return p;
}
function download(blob, name) { const u = URL.createObjectURL(blob), a = document.createElement('a'); a.href = u; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); }
const fname = (s) => s.normalize('NFC').replace(/[^\p{L}\p{N} _.-]+/gu, '').trim().slice(0, 70) || 'intervista';

import('./editor.js').then((m) => { ed = m.default; ready(); }); let ed, ready; const loaded = new Promise((r) => (ready = r));
async function editor(p) { await loaded; await repair(p); ed({ p, app, $, esc, head, mmss, toast, ask, work, DB, E, home, studio, addFile, bundle, download, fname, COL, store, rid }); }
const code = location.hash.slice(1); /^[a-z0-9]{10}$/.test(code) ? guest(code) : home();
window.addEventListener('hashchange', () => { if (/^#[a-z0-9]{10}$/.test(location.hash)) location.reload(); });
