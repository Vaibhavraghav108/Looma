'use strict';
const fs = require('fs');
const path = require('path');

const { ROOT, homeDir } = require('./paths');

const IS_MAC = process.platform === 'darwin';
const CONFIG_PATH = path.join(homeDir(), 'config.json');

const DEFAULTS = {
  // Which engine answers: 'claude-cli' | 'codex-cli' | 'claude-api'
  provider: 'claude-cli',
  // Answer automatically when the other person asks a question.
  autoAnswer: true,
  // If they keep talking within this window after an auto-answer started,
  // the new speech is merged into the question and the answer restarts.
  mergeWindowMs: 4000,

  stt: {
    // 'local' = free, offline (Parakeet on your CPU). 'deepgram' = cloud, needs a key.
    engine: 'local',
    local: {
      modelDir: 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8',   // inside the models folder
      vadModel: 'silero_vad.onnx',
      threads: 4,
      endpointMs: 500,           // silence that ends their question
      interimEveryMs: 900
    },
    deepgramApiKey: '',          // or env DEEPGRAM_API_KEY
    model: 'nova-3',
    language: 'en',
    endpointingMs: 300,          // silence that ends a phrase
    utteranceEndMs: 1000         // silence that ends an utterance (min 1000)
  },

  audio: {
    captureSystem: true,         // the other person (system/speaker output)
    captureMic: false,           // you (used only as context, never triggers answers)
    // Name (or part of it) of an input device that carries the call audio.
    // Windows: leave '' to use built-in system-audio loopback.
    // macOS: install the free BlackHole driver and route call audio to it (see README).
    systemInputDevice: IS_MAC ? 'BlackHole' : '',
    // Linux (PulseAudio / PipeWire-pulse) device names for parec
    linuxSystemDevice: '@DEFAULT_MONITOR@',
    linuxMicDevice: '@DEFAULT_SOURCE@'
  },

  providers: {
    'claude-cli': { bin: 'claude', model: '' },                        // '' = your CLI default; 'haiku' is fastest
    'codex-cli':  { bin: 'codex',  model: '', reasoningEffort: 'low' },
    'claude-api': { model: 'claude-opus-5-5', effort: 'low', maxTokens: 2048 } // uses ANTHROPIC_API_KEY or `ant auth login`
  },

  // Plain-text / markdown files that personalise answers.
  context: {
    role: '',            // e.g. "Senior backend engineer interviewing at Acme"
    resumeFile: '',
    jobFile: '',
    notesFile: ''
  },

  answerStyle:
    'Start with a one-sentence direct answer I can say out loud. Then 2-4 short bullet points with ' +
    'supporting details or an example. For coding questions: approach, time/space complexity, then ' +
    'concise code. No preamble, no restating the question.',

  // Ctrl+Alt combos: free on stock GNOME/Windows/macOS and in VS Code / browsers.
  hotkeys: {
    toggleWindow: IS_MAC ? 'Command+Alt+O' : 'CommandOrControl+Alt+Space',   // Cmd+Opt+Space is Finder search
    answerNow: 'CommandOrControl+Alt+Enter',
    toggleListen: 'CommandOrControl+Alt+M',
    cycleProvider: 'CommandOrControl+Alt+P',
    toggleClickThrough: 'CommandOrControl+Alt+X',
    scrollUp: 'CommandOrControl+Alt+PageUp',
    scrollDown: 'CommandOrControl+Alt+PageDown',
    clear: 'CommandOrControl+Alt+Backspace'
  },

  window: { width: 520, height: 640, opacity: 0.94 }
};

function isObj(v) { return v && typeof v === 'object' && !Array.isArray(v); }
function merge(base, over) {
  const out = { ...base };
  for (const [k, v] of Object.entries(over || {})) out[k] = isObj(v) && isObj(base[k]) ? merge(base[k], v) : v;
  return out;
}

function loadConfig() {
  let user = {};
  if (fs.existsSync(CONFIG_PATH)) {
    try { user = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')); }
    catch (e) { console.error(`[config] ${CONFIG_PATH} is not valid JSON: ${e.message}`); }
  }
  const cfg = merge(DEFAULTS, user);
  if (process.env.DEEPGRAM_API_KEY) cfg.stt.deepgramApiKey = process.env.DEEPGRAM_API_KEY;
  if (process.env.LOOMA_STT) cfg.stt.engine = process.env.LOOMA_STT;
  if (process.env.LOOMA_PROVIDER) cfg.provider = process.env.LOOMA_PROVIDER;
  return cfg;
}

function controlSocketPath() {
  if (process.platform === 'win32') return '\\\\.\\pipe\\looma';
  const os = require('os');
  return path.join(process.env.XDG_RUNTIME_DIR || os.tmpdir(), 'looma.sock');
}

module.exports = { loadConfig, controlSocketPath, DEFAULTS, ROOT, CONFIG_PATH };
