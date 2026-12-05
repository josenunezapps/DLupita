// Worker de Locutor: corre el motor de voz en segundo plano para que la página no se trabe.
import * as engine from './engine.js?v=202612051500';

self.onmessage = async e => {
  const { id, cmd, args } = e.data;
  const progress = p => self.postMessage({ id, progress: p });
  try {
    let result, transfer = [];
    if (cmd === 'init') {
      engine.configure(args);
      await engine.ensureOrt();
      result = { threads: args.threads, isolated: self.crossOriginIsolated === true };
    } else if (cmd === 'loadVoice') result = await engine.loadVoice(args.desc, args.blobs);
    else if (cmd === 'warmPhonemizer') result = await engine.warmPhonemizer(progress);
    else if (cmd === 'phonemize') result = await engine.phonemize(args.texts, args.lang);
    else if (cmd === 'synth') { result = await engine.synth(args); transfer = [result.buffer]; }
    else if (cmd === 'unload') result = engine.unload(args);
    else throw new Error('Comando desconocido: ' + cmd);
    self.postMessage({ id, ok: true, result }, transfer);
  } catch (err) {
    self.postMessage({ id, ok: false, error: { message: err?.message || String(err), code: err?.code } });
  }
};
self.postMessage({ ready: true });
