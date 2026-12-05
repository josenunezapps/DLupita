// Motor de síntesis de Locutor. Funciona igual dentro de un Web Worker (lo normal: la página no se congela)
// o en la página misma (respaldo si el navegador no deja usar el worker).
import { createPiperPhonemize } from './piper-phonemize.js?v=202612051500';
import { TextToSpeech, UnicodeProcessor, Style } from './supertonic.js?v=202612051500';

export const HF = 'https://huggingface.co/rhasspy/piper-voices/resolve/main/';
export const ORT_DIST = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/';
export const PHON_WASM = 'https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize';
export const PHON_FILES = [PHON_WASM + '.wasm', PHON_WASM + '.data'];
export const CACHE_NAME = 'locutor-voces-v1';
export const KOKORO = {
  model: 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/onnx/model_quantized.onnx',
  config: 'https://huggingface.co/hexgrad/Kokoro-82M/resolve/main/config.json',
  modelSize: 92_400_000, rate: 24000, espeak: 'es-419',
};
export const ST_BASE = 'https://huggingface.co/supertone-oss-archive/supertonic-3/resolve/aafc6e32416a594460b32413efc49d7fe4ce6d46/';
export const ST_MODELS = ['duration_predictor', 'text_encoder', 'vector_estimator', 'vocoder'];
const ST_STEPS = 5;

/* ---------- red y caché (compartido con la página) ---------- */
const memFiles = new Map(); // respaldo si el navegador no permite caché
export async function openCache() { try { return await caches.open(CACHE_NAME); } catch { return null; } }

export async function fetchWithProgress(url, expected, onProg) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`No se pudo descargar ${url.split('/').pop()} (error ${r.status}).`);
  const total = Number(r.headers.get('content-length')) || expected || 0;
  if (!r.body) { const b = await r.blob(); onProg && onProg(1); return b; }
  const reader = r.body.getReader(); const chunks = []; let got = 0;
  for (; ;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); got += value.length;
    if (total && onProg) onProg(Math.min(1, got / total));
  }
  onProg && onProg(1);
  return new Blob(chunks);
}

let extraBlobs = {}; // archivos que la página tiene solo en memoria (sin caché disponible)
export async function cachedBlob(url, expected, onProg) {
  if (extraBlobs[url]) return extraBlobs[url];
  if (memFiles.has(url)) return memFiles.get(url);
  const cache = await openCache();
  const hit = cache && await cache.match(url);
  if (hit) { onProg && onProg(1); return hit.blob(); }
  const blob = await fetchWithProgress(url, expected, onProg);
  if (cache) await cache.put(url, new Response(blob));
  else memFiles.set(url, blob);
  return blob;
}
export const memoryFiles = memFiles;

/* ---------- motor ONNX ---------- */
let threads = 1, ortPromise = null;
export function configure(opts) { threads = Math.max(1, opts?.threads || 1); }

function loadClassicScript(src) {
  return new Promise((res, rej) => {
    if ([...document.scripts].some(s => s.src === src)) return res();
    const s = document.createElement('script'); s.src = src; s.onload = res;
    s.onerror = () => rej(new Error('No se pudo cargar el motor de voz. Revisá la conexión.')); document.head.appendChild(s);
  });
}

export function ensureOrt() {
  if (!ortPromise) {
    ortPromise = (async () => {
      if (!globalThis.ort) {
        if (typeof document !== 'undefined') await loadClassicScript(ORT_DIST + 'ort.min.js');
        else globalThis.ort = await import(ORT_DIST + 'ort.min.mjs');
      }
      const ort = globalThis.ort;
      ort.env.wasm.wasmPaths = ORT_DIST;
      ort.env.wasm.numThreads = threads;
      return ort;
    })();
    ortPromise.catch(() => { ortPromise = null; });
  }
  return ortPromise;
}

async function createSession(blob) {
  const ort = await ensureOrt();
  const bytes = new Uint8Array(await blob.arrayBuffer());
  try {
    return await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  } catch (e) {
    if (threads > 1) { const err = new Error('El motor no pudo usar varios núcleos.'); err.code = 'THREADS'; throw err; }
    throw e;
  }
}

/* ---------- voces ---------- */
const loaded = new Map();   // clave -> promesa de entrada lista
let kokoroPromise = null, stPromise = null;

// desc: { key, engine: 'piper'|'kokoro'|'supertonic', id, onnxUrl, jsonUrl }
export function loadVoice(desc, blobs) {
  if (blobs) extraBlobs = { ...extraBlobs, ...blobs };
  if (!loaded.has(desc.key)) {
    const p = buildEntry(desc);
    loaded.set(desc.key, p);
    p.catch(() => loaded.delete(desc.key));
  }
  return loaded.get(desc.key).then(e => ({ rate: e.rate, espeak: e.espeak }));
}

async function buildEntry(v) {
  await ensureOrt();
  if (v.engine === 'piper') {
    const config = JSON.parse(await (await cachedBlob(v.jsonUrl)).text());
    const session = await createSession(await cachedBlob(v.onnxUrl));
    return { engine: 'piper', session, config, rate: config.audio?.sample_rate || 22050, espeak: config.espeak?.voice || 'es' };
  }
  if (v.engine === 'kokoro') {
    if (!kokoroPromise) {
      kokoroPromise = (async () => {
        const cfg = JSON.parse(await (await cachedBlob(KOKORO.config)).text());
        const session = await createSession(await cachedBlob(KOKORO.model));
        return { session, vocab: cfg.vocab || {} };
      })();
      kokoroPromise.catch(() => { kokoroPromise = null; });
    }
    const model = await kokoroPromise;
    const r = await fetch(new URL(`./kokoro/${v.id}.bin`, import.meta.url));
    if (!r.ok) throw new Error('No se encontró el estilo de la voz Kokoro.');
    return { engine: 'kokoro', model, style: new Float32Array(await r.arrayBuffer()), rate: KOKORO.rate, espeak: KOKORO.espeak };
  }
  if (!stPromise) {
    stPromise = (async () => {
      const cfgs = JSON.parse(await (await cachedBlob(ST_BASE + 'onnx/tts.json')).text());
      const indexer = JSON.parse(await (await cachedBlob(ST_BASE + 'onnx/unicode_indexer.json')).text());
      const sessions = [];
      for (const m of ST_MODELS) sessions.push(await createSession(await cachedBlob(`${ST_BASE}onnx/${m}.onnx`)));
      return new TextToSpeech(cfgs, new UnicodeProcessor(indexer), ...sessions);
    })();
    stPromise.catch(() => { stPromise = null; });
  }
  const model = await stPromise;
  const sj = JSON.parse(await (await cachedBlob(`${ST_BASE}voice_styles/${v.id}.json`)).text());
  const ort = globalThis.ort;
  const tensor = s => new ort.Tensor('float32', Float32Array.from(s.data.flat(Infinity)), s.dims);
  return { engine: 'supertonic', model, style: new Style(tensor(sj.style_ttl), tensor(sj.style_dp)), rate: model.sampleRate, espeak: null };
}

export function unload({ key, engine, shared, urls = [] }) {
  if (engine === 'kokoro' && shared) kokoroPromise = null;
  if (engine === 'supertonic' && shared) stPromise = null;
  for (const k of [...loaded.keys()]) if (k === key || (shared && k.startsWith(engine + ':'))) loaded.delete(k);
  for (const u of urls) { delete extraBlobs[u]; memFiles.delete(u); }
}

/* ---------- pronunciación (fonemizador oficial de Piper, eSpeak NG) ---------- */
let phonPromise = null, phonOut = [];
export function warmPhonemizer(onProg) {
  if (!phonPromise) {
    phonPromise = (async () => {
      const wasm = new Uint8Array(await (await cachedBlob(PHON_WASM + '.wasm', 635_212)).arrayBuffer());
      const data = await (await cachedBlob(PHON_WASM + '.data', 18_077_249, onProg)).arrayBuffer();
      return createPiperPhonemize({
        print: line => phonOut.push(line),
        printErr: msg => console.warn('[fonemizador]', msg),
        wasmBinary: wasm,
        getPreloadedPackage: () => data,
        locateFile: url => url.endsWith('.wasm') ? PHON_WASM + '.wasm' : url.endsWith('.data') ? PHON_WASM + '.data' : url,
      });
    })();
    phonPromise.catch(() => { phonPromise = null; });
  }
  return phonPromise.then(() => true);
}

export async function phonemize(texts, espeakVoice) {
  if (!texts.length) return [];
  await warmPhonemizer();
  const mod = await phonPromise;
  const run = list => {
    phonOut = [];
    try { mod.callMain(['-l', espeakVoice, '--input', JSON.stringify(list.map(text => ({ text }))), '--espeak_data', '/espeak-ng-data']); }
    catch (e) { if (!(e && e.name === 'ExitStatus')) throw e; }
    return phonOut.map(l => JSON.parse(l));
  };
  const all = run(texts);
  if (all.length === texts.length) return all;
  return texts.map(t => run([t])[0] || { phoneme_ids: [], phonemes: [] });
}

/* ---------- síntesis ---------- */
// Erre fuerte: repite el fonema /r/ (vibrante múltiple) para que la voz lo marque más.
function strengthenR(ids, map) {
  const r = map?.r?.[0], pad = map?._?.[0] ?? 0;
  if (r == null) return ids;
  const out = [];
  for (let i = 0; i < ids.length; i++) {
    out.push(ids[i]);
    if (ids[i] === r && ids[i + 1] === pad) out.push(pad, r);
  }
  return out;
}

async function synthPiper(entry, ph, sid, speed, vary, strongR) {
  const ort = globalThis.ort;
  const { session, config } = entry;
  let ids = (ph?.phoneme_ids || []).map(Number);
  if (strongR) ids = strengthenR(ids, config.phoneme_id_map);
  if (ids.length < 3) return new Float32Array(0);
  const inf = config.inference || {};
  const feeds = {
    input: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
    input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
    scales: new ort.Tensor('float32', Float32Array.from([(inf.noise_scale ?? 0.667) * vary, (inf.length_scale ?? 1) / speed, (inf.noise_w ?? 0.8) * vary]), [3]),
  };
  if ((config.num_speakers || 1) > 1) feeds.sid = new ort.Tensor('int64', BigInt64Array.from([BigInt(sid || 0)]), [1]);
  const out = await session.run(feeds);
  return out[session.outputNames[0]].data;
}

async function synthKokoro(entry, phRes, speed) {
  const ort = globalThis.ort;
  const { session, vocab } = entry.model;
  const ph = (phRes?.phonemes || []).join('');
  const tokens = Array.from(ph).map(c => vocab[c]).filter(v => v != null).slice(0, 510);
  if (!tokens.length) return new Float32Array(0);
  const ids = [0, ...tokens, 0];
  const row = Math.min(tokens.length, 509) * 256;
  const out = await session.run({
    input_ids: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
    style: new ort.Tensor('float32', entry.style.slice(row, row + 256), [1, 256]),
    speed: new ort.Tensor('float32', Float32Array.from([speed]), [1]),
  });
  return (out.waveform || out[session.outputNames[0]]).data;
}

// Las llamadas al modelo van de a una: así ninguna pisa a otra.
let queue = Promise.resolve();
export function synth({ key, ph, text, sid = 0, speed = 1, vary = 1, strongR = false }) {
  const job = queue.then(async () => {
    const p = loaded.get(key);
    if (!p) throw new Error('La voz no está cargada.');
    const entry = await p;
    let audio;
    if (entry.engine === 'piper') audio = await synthPiper(entry, ph, sid, speed, vary, strongR);
    else if (entry.engine === 'kokoro') audio = await synthKokoro(entry, ph, speed);
    else audio = (await entry.model._infer([text], ['es'], entry.style, ST_STEPS, 1.05 * speed)).wav;
    return Float32Array.from(audio); // copia propia (se puede transferir sin tocar la memoria del motor)
  });
  queue = job.catch(() => { });
  return job;
}
