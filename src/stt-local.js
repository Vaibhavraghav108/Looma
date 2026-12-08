'use strict';
// Free, offline speech-to-text: Silero VAD finds where speech starts/stops and
// NVIDIA Parakeet-TDT (via sherpa-onnx, CPU) transcribes it. Same events as
// DeepgramStream: 'interim', 'utterance', 'status', 'error'.
const path = require('path');
const fs = require('fs');
const { EventEmitter } = require('events');
const { modelsDir } = require('./paths');

const SAMPLE_RATE = 16000;
const VAD_WINDOW = 512;            // Silero window size at 16 kHz
const PRE_ROLL = 0.3 * SAMPLE_RATE;

let sherpa = null;
let recognizerPromise = null;      // shared by all streams (the model is ~650 MB)
let decodeChain = Promise.resolve();

function resolveModel(p) { return path.isAbsolute(p) ? p : path.join(modelsDir(), p); }

function loadRecognizer(opts) {
  if (!recognizerPromise) {
    sherpa = sherpa || require('sherpa-onnx-node');
    const d = resolveModel(opts.modelDir);
    for (const f of ['encoder.int8.onnx', 'decoder.int8.onnx', 'joiner.int8.onnx', 'tokens.txt']) {
      if (!fs.existsSync(path.join(d, f))) {
        return Promise.reject(new Error(`Local STT model missing: ${path.join(d, f)}. Run: npm run models`));
      }
    }
    recognizerPromise = sherpa.OfflineRecognizer.createAsync({
      featConfig: { sampleRate: SAMPLE_RATE, featureDim: 80 },
      modelConfig: {
        transducer: {
          encoder: path.join(d, 'encoder.int8.onnx'),
          decoder: path.join(d, 'decoder.int8.onnx'),
          joiner: path.join(d, 'joiner.int8.onnx')
        },
        tokens: path.join(d, 'tokens.txt'),
        numThreads: opts.threads,
        provider: 'cpu',
        modelType: 'nemo_transducer',
        debug: 0
      },
      decodingMethod: 'greedy_search'
    });
    recognizerPromise.catch(() => { recognizerPromise = null; });
  }
  return recognizerPromise;
}

// Decodes run one at a time on a worker thread, so the UI never blocks.
function transcribe(rec, samples) {
  const job = decodeChain.then(async () => {
    const st = rec.createStream();
    st.acceptWaveform({ samples, sampleRate: SAMPLE_RATE });
    await rec.decodeAsync(st);
    return rec.getResult(st).text.trim();
  });
  decodeChain = job.catch(() => {});
  return job;
}

class LocalStream extends EventEmitter {
  constructor(opts) {
    super();
    this.opts = {
      modelDir: 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8',
      vadModel: 'silero_vad.onnx',
      threads: 4,
      endpointMs: 500,             // silence that ends an utterance
      interimEveryMs: 900,         // how often to refresh the live transcript while they talk
      ...opts
    };
    this.rec = null;
    this.vad = null;
    this.carry = new Float32Array(0);
    this.history = [];             // recent samples for pre-roll
    this.speech = [];              // samples of the utterance in progress
    this.speechLen = 0;
    this.lastInterimAt = 0;
    this.interimBusy = false;
    this.lastInterim = '';
    this.stopped = true;
  }

  async start() {
    this.stopped = false;
    this.emit('status', 'connecting');
    try {
      this.rec = await loadRecognizer(this.opts);
      const vadPath = resolveModel(this.opts.vadModel);
      if (!fs.existsSync(vadPath)) throw new Error(`VAD model missing: ${vadPath}. Run: npm run models`);
      this.vad = new sherpa.Vad({
        sileroVad: {
          model: vadPath,
          threshold: 0.5,
          minSilenceDuration: this.opts.endpointMs / 1000,
          minSpeechDuration: 0.25,
          maxSpeechDuration: 25,
          windowSize: VAD_WINDOW
        },
        sampleRate: SAMPLE_RATE,
        numThreads: 1,
        debug: 0
      }, 60);
      if (!this.stopped) this.emit('status', 'live');
    } catch (e) {
      this.stopped = true;
      this.emit('error', e);
      this.emit('status', 'off');
    }
  }

  // buf: 16 kHz mono signed 16-bit little-endian PCM
  send(buf) {
    if (this.stopped || !this.vad) return;
    const n = buf.length >> 1;
    const f = new Float32Array(this.carry.length + n);
    f.set(this.carry);
    for (let i = 0; i < n; i++) f[this.carry.length + i] = buf.readInt16LE(i * 2) / 32768;

    let off = 0;
    for (; off + VAD_WINDOW <= f.length; off += VAD_WINDOW) {
      const win = f.subarray(off, off + VAD_WINDOW);
      const wasSpeaking = this.speechLen > 0;
      this.vad.acceptWaveform(win);
      const speaking = this.vad.isDetected();

      if (speaking) {
        if (!wasSpeaking) {                      // speech just started: include pre-roll
          this.speech = this.history.slice();
          this.speechLen = this.speech.reduce((a, c) => a + c.length, 0);
          this.lastInterimAt = Date.now();
          this.emit('speech-start');
        }
        const copy = Float32Array.from(win);
        this.speech.push(copy);
        this.speechLen += copy.length;
      }
      this.history.push(Float32Array.from(win));
      while (this.history.length * VAD_WINDOW > PRE_ROLL) this.history.shift();

      while (!this.vad.isEmpty()) {              // a complete utterance
        const seg = this.vad.front(false);
        this.vad.pop();
        this.speech = [];
        this.speechLen = 0;
        this.finalize(Float32Array.from(seg.samples));
      }
    }
    this.carry = f.slice(off);
    this.maybeInterim();
  }

  maybeInterim() {
    if (!this.speechLen || this.interimBusy) return;
    if (Date.now() - this.lastInterimAt < this.opts.interimEveryMs) return;
    this.lastInterimAt = Date.now();
    this.interimBusy = true;
    const samples = concat(this.speech, this.speechLen);
    transcribe(this.rec, samples)
      .then((t) => { if (t && this.speechLen && !this.stopped) { this.lastInterim = t; this.emit('interim', t); } })
      .catch(() => {})
      .finally(() => { this.interimBusy = false; });
  }

  finalize(samples) {
    this.lastInterim = '';
    transcribe(this.rec, samples)
      .then((t) => { if (t && !this.stopped && /[a-z0-9]/i.test(t)) this.emit('utterance', t); })
      .catch((e) => this.emit('error', e));
  }

  // Text heard but not yet finished (used by the "answer now" hotkey).
  pending() { return this.speechLen ? this.lastInterim : ''; }

  stop() {
    this.stopped = true;
    this.vad = null;
    this.speech = [];
    this.speechLen = 0;
    this.emit('status', 'off');
  }
}

function concat(chunks, len) {
  const out = new Float32Array(len);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

module.exports = { LocalStream };
