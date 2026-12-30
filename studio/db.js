// Tutto resta nel telefono o nel PC: progetti e audio stanno nella memoria del browser.
import { CH } from './engine.js';
let _p; const open = () => _p || (_p = new Promise((ok, no) => {
  const r = indexedDB.open('storytape-studio', 1);
  r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('projects', { keyPath: 'id' }); d.createObjectStore('pcm'); d.createObjectStore('an'); };
  r.onsuccess = () => ok(r.result); r.onerror = () => { _p = null; no(r.error); };
}));
const req = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const st = async (n, m = 'readonly') => (await open()).transaction(n, m).objectStore(n);
const done = (s) => new Promise((ok, no) => { s.transaction.oncomplete = ok; s.transaction.onerror = s.transaction.onabort = () => no(s.transaction.error); });
export const putProject = async (p) => { const s = await st('projects', 'readwrite'); s.put(JSON.parse(JSON.stringify(p))); return done(s); };
export const getProject = async (id) => req((await st('projects')).get(id));
export const listProjects = async () => (await req((await st('projects')).getAll())).sort((a, b) => b.created - a.created);
export const putPcm = async (clip, k, buf) => { const s = await st('pcm', 'readwrite'); s.put(buf, [clip, k]); return done(s); };
export const getPcm = async (clip, k) => req((await st('pcm')).get([clip, k]));
export const pcmKeys = async (clip) => (await req((await st('pcm')).getAllKeys(IDBKeyRange.bound([clip, 0], [clip, 1e9])))).map((k) => k[1]);
export const putAn = async (clip, a) => { const s = await st('an', 'readwrite'); s.put(a, clip); return done(s); };
export const getAn = async (clip) => req((await st('an')).get(clip));
export async function dropClip(id) { const s = await st('pcm', 'readwrite'); s.delete(IDBKeyRange.bound([id, 0], [id, 1e9])); await done(s); const a = await st('an', 'readwrite'); a.delete(id); return done(a); }
export async function dropProject(p) { for (const id of new Set([...p.clips.map((c) => c.id), ...(p.own || [])])) await dropClip(id); const s = await st('projects', 'readwrite'); s.delete(p.id); return done(s); }
export async function putLong(clip, int16) { for (let k = 0; k * CH < int16.length; k++) await putPcm(clip, k, int16.slice(k * CH, (k + 1) * CH).buffer); }
