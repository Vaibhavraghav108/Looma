'use strict';
const path = require('path');
const { app, BrowserWindow, globalShortcut, ipcMain, session, desktopCapturer, screen, systemPreferences } = require('electron');

const IS_LINUX = process.platform === 'linux';
const IS_MAC = process.platform === 'darwin';
const IS_WIN = process.platform === 'win32';
// Under Wayland, native Electron windows cannot stay on top or register global
// hotkeys, so `npm start` passes --ozone-platform=x11 (XWayland). It must be on
// the command line: setting it from here is too late for the browser process.
if (IS_LINUX) {
  // The GPU process crashes with transparent windows on many Linux setups; the overlay is light enough for software rendering.
  app.disableHardwareAcceleration();
}

const { loadConfig, controlSocketPath } = require('./config');
const { isQuestion } = require('./detector');
const { buildSystem, buildUser } = require('./prompt');
const { createProvider, PROVIDER_NAMES } = require('./providers');
const { DeepgramStream } = require('./stt-deepgram');
const { LocalStream } = require('./stt-local');
const { ensureModels, modelsReady } = require('./models');
const { ParecSource } = IS_LINUX ? require('./audio-linux') : {};

// One instance only: a second `npm start` just shows the existing overlay.
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
app.on('second-instance', () => runAction('show'));

const cfg = loadConfig();
let win = null;
let provider = null;
let system = '';
let contextWarnings = [];

const state = {
  provider: cfg.provider,
  listening: false,
  autoAnswer: cfg.autoAnswer,
  clickThrough: false,
  stt: 'off',
  hiddenFromCapture: IS_WIN,      // reliable on Windows; macOS 15+ ignores it; Linux has no API
  platform: process.platform
};

const transcript = [];              // { speaker: 'them'|'me', text, t }
const stt = {};                     // speaker -> DeepgramStream
const sources = [];                 // Linux parec processes
let current = null;                 // the answer being generated
let seq = 0;
let lastMeAt = 0;

// ---------- helpers ----------
function send(channel, payload) { if (win && !win.isDestroyed()) win.webContents.send(channel, payload); }
function pushState() { send('state', state); }
function notice(text, level = 'info') { send('notice', { text, level }); }

function initProvider() {
  provider?.dispose();
  provider = createProvider(state.provider, cfg, system);
  provider.prewarm();
}

// ---------- answering ----------
async function ask(question, source) {
  question = (question || '').trim();
  if (!question) return;
  current?.abort.abort();
  const id = ++seq;
  const abort = new AbortController();
  current = { id, question, source, startedAt: Date.now(), abort };
  send('answer:start', { id, question, provider: state.provider, source });

  const t0 = Date.now();
  let firstMs = null;
  // Context = transcript minus the lines that make up the question itself.
  const ctx = transcript.filter((l) => !question.includes(l.text));
  try {
    await provider.stream(buildUser(ctx, question), {
      signal: abort.signal,
      onDelta: (text) => {
        if (firstMs === null) firstMs = Date.now() - t0;
        send('answer:delta', { id, text });
      }
    });
    send('answer:done', { id, firstMs, totalMs: Date.now() - t0 });
  } catch (e) {
    if (e.name === 'AbortError' || abort.signal.aborted) return;
    send('answer:error', { id, message: e.message });
  } finally {
    if (current?.id === id) current.finishedAt = Date.now();
  }
}

function onUtterance(speaker, text) {
  transcript.push({ speaker, text, t: Date.now() });
  if (transcript.length > 60) transcript.splice(0, transcript.length - 60);
  send('transcript:final', { speaker, text });

  if (speaker === 'me') { lastMeAt = Date.now(); return; }
  if (!state.autoAnswer) return;

  // They kept talking right after a question: merge and restart the answer.
  const now = Date.now();
  if (current && current.source === 'auto' && now - current.startedAt < cfg.mergeWindowMs && lastMeAt < current.startedAt) {
    ask(`${current.question} ${text}`, 'auto');
    return;
  }
  if (isQuestion(text)) ask(text, 'auto');
}

// Hotkey: answer whatever they said most recently, detected as a question or not.
function answerNow() {
  const parts = [];
  for (let i = transcript.length - 1; i >= 0 && parts.length < 3; i--) {
    if (transcript[i].speaker === 'me') break;
    parts.unshift(transcript[i].text);
  }
  const pending = stt.them?.pending();
  if (pending) parts.push(pending);
  if (parts.length) ask(parts.join(' '), 'hotkey');
  else notice('Nothing heard from the other side yet. Type a question instead.');
}

// ---------- listening ----------
let preparing = false;
async function startListening() {
  if (state.listening || preparing) return;
  const useDeepgram = cfg.stt.engine === 'deepgram';
  if (useDeepgram && !cfg.stt.deepgramApiKey) {
    notice('Set DEEPGRAM_API_KEY, or set stt.engine to "local" in config.json for free offline listening.', 'error');
    return;
  }
  preparing = true;
  try {
    if (!useDeepgram && !modelsReady()) {
      notice('First run: downloading the free speech model (~500 MB, one time)…');
      let lastPct = -10;
      await ensureModels((label, f) => {
        const pct = Math.floor(f * 100);
        if (pct >= lastPct + 10 || label.startsWith('unpacking')) { lastPct = pct; notice(`Downloading ${label}: ${pct}%`); }
      });
      notice('Speech model ready.');
    }
    if (IS_MAC && !(await systemPreferences.askForMediaAccess('microphone'))) {
      notice('Microphone access is off. Enable it in System Settings → Privacy & Security → Microphone.', 'error');
      return;
    }
  } catch (e) {
    notice(`Could not prepare listening: ${e.message}`, 'error');
    return;
  } finally {
    preparing = false;
  }
  const kinds = [];
  if (cfg.audio.captureSystem) kinds.push('them');
  if (cfg.audio.captureMic) kinds.push('me');

  for (const speaker of kinds) {
    const s = useDeepgram ? new DeepgramStream(cfg.stt) : new LocalStream(cfg.stt.local);
    s.on('interim', (text) => send('transcript:interim', { speaker, text }));
    s.on('utterance', (text) => onUtterance(speaker, text));
    s.on('status', (st) => { if (speaker === 'them' || !cfg.audio.captureSystem) { state.stt = st; pushState(); } });
    s.on('error', (e) => notice(`Speech-to-text: ${e.message}`, 'error'));
    s.start();
    stt[speaker] = s;
  }

  if (IS_LINUX) {
    for (const speaker of kinds) {
      const src = new ParecSource(speaker === 'them' ? cfg.audio.linuxSystemDevice : cfg.audio.linuxMicDevice);
      src.on('data', (buf) => stt[speaker]?.send(buf));
      src.on('error', (e) => notice(e.message, 'error'));
      src.start();
      sources.push(src);
    }
  } else {
    // Windows/macOS: the renderer captures system audio and mic.
    send('capture:start', { kinds, systemDevice: cfg.audio.systemInputDevice, platform: process.platform });
  }
  state.listening = true;
  pushState();
}

function stopListening() {
  if (!state.listening) return;
  for (const s of sources.splice(0)) s.stop();
  if (!IS_LINUX) send('capture:stop');
  for (const k of Object.keys(stt)) { stt[k].stop(); delete stt[k]; }
  state.listening = false;
  state.stt = 'off';
  pushState();
}

// ---------- window ----------
function createWindow() {
  const { workArea } = screen.getPrimaryDisplay();
  const { width, height, opacity } = cfg.window;
  win = new BrowserWindow({
    width, height,
    x: workArea.x + workArea.width - width - 24,
    y: workArea.y + 24,
    frame: false,
    transparent: true,
    resizable: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    title: 'Looma',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false }
  });
  // Excludes the window from screen capture and screen sharing on Windows 10 2004+
  // (WDA_EXCLUDEFROMCAPTURE) and macOS (NSWindowSharingNone). No effect on Linux.
  win.setContentProtection(true);
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setOpacity(opacity);
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  const log = (...a) => console.log('[window]', ...a);
  win.webContents.on('did-fail-load', (_e, code, desc) => log('load failed', code, desc));
  win.webContents.on('render-process-gone', (_e, d) => log('renderer gone', d.reason));
  win.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) log('console:', e.message); });
  win.once('ready-to-show', () => {
    win.showInactive();
    log('shown', JSON.stringify(win.getBounds()), 'visible=' + win.isVisible());
    pushState();
    if (IS_LINUX) notice('Linux cannot hide windows from screen share. Share a single window or tab, not your whole screen.', 'warn');
    if (IS_MAC) notice('macOS 15+ may still show this window in screen shares. Test before relying on it, or share a single window.', 'warn');
    for (const w of contextWarnings) notice(w, 'warn');
  });
}

// Hiding = fully transparent + click-through, never unmapped. Re-showing an
// unmapped window on Linux either fails or steals focus from the meeting app.
let hidden = false;
function setHidden(on) {
  if (!win) return;
  hidden = on;
  win.setOpacity(on ? 0 : cfg.window.opacity);
  win.setIgnoreMouseEvents(on || state.clickThrough, { forward: true });
  win.setFocusable(!(on || state.clickThrough));
  if (!on && !win.isVisible()) win.showInactive();
}
function toggleWindow() { setHidden(!hidden); }

function setClickThrough(on) {
  state.clickThrough = on;
  win.setIgnoreMouseEvents(on || hidden, { forward: true });
  win.setFocusable(!(on || hidden));
  pushState();
}

function cycleProvider() {
  const i = PROVIDER_NAMES.indexOf(state.provider);
  setProvider(PROVIDER_NAMES[(i + 1) % PROVIDER_NAMES.length]);
}

function setProvider(name) {
  if (!PROVIDER_NAMES.includes(name)) return;
  state.provider = name;
  initProvider();
  pushState();
}

// Every action has a name so it can be triggered by an in-app hotkey or by the
// control socket (used for desktop-level shortcuts, e.g. GNOME on Wayland).
const ACTIONS = {
  toggle: toggleWindow,
  show: () => setHidden(false),
  hide: () => setHidden(true),
  answer: answerNow,
  listen: () => (state.listening ? stopListening() : startListening()),
  provider: cycleProvider,
  clickthrough: () => setClickThrough(!state.clickThrough),
  up: () => send('scroll', -1),
  down: () => send('scroll', 1),
  clear: () => { current?.abort.abort(); send('clear'); }
};

// The same key can arrive twice (desktop shortcut + in-app hotkey): ignore repeats.
const lastRun = {};
function runAction(name) {
  const fn = ACTIONS[name];
  if (!fn) return false;
  const now = Date.now();
  if (now - (lastRun[name] || 0) < 250) return true;
  lastRun[name] = now;
  fn();
  return true;
}

function registerHotkeys() {
  const h = cfg.hotkeys;
  const map = {
    [h.toggleWindow]: 'toggle',
    [h.answerNow]: 'answer',
    [h.toggleListen]: 'listen',
    [h.cycleProvider]: 'provider',
    [h.toggleClickThrough]: 'clickthrough',
    [h.scrollUp]: 'up',
    [h.scrollDown]: 'down',
    [h.clear]: 'clear'
  };
  for (const [acc, action] of Object.entries(map)) {
    if (!acc) continue;
    if (!globalShortcut.register(acc, () => runAction(action)) && !IS_LINUX) notice(`Hotkey ${acc} is taken by another app`, 'warn');
  }
}

// Control socket: `node scripts/ctl.js <action>` sends an action to the running app.
function startControlServer() {
  const net = require('net');
  const fs = require('fs');
  const sock = controlSocketPath();
  if (!IS_WIN) { try { fs.unlinkSync(sock); } catch {} }
  const server = net.createServer((c) => {
    c.setEncoding('utf8');
    c.on('data', (d) => {
      const name = d.trim();
      if (name === 'status') return c.end(JSON.stringify(state) + '\n');
      c.end(runAction(name) ? 'ok\n' : `unknown action "${name}". Actions: ${Object.keys(ACTIONS).join(', ')}\n`);
    });
    c.on('error', () => {});
  });
  server.on('error', (e) => console.error('[control]', e.message));
  server.listen(sock);
  app.on('will-quit', () => { server.close(); if (!IS_WIN) { try { fs.unlinkSync(sock); } catch {} } });
}

// ---------- IPC ----------
ipcMain.on('ask', (_e, text) => ask(text, 'typed'));
ipcMain.on('answer-now', answerNow);
ipcMain.on('toggle-listen', () => (state.listening ? stopListening() : startListening()));
ipcMain.on('toggle-auto', () => { state.autoAnswer = !state.autoAnswer; pushState(); });
ipcMain.on('set-provider', (_e, name) => setProvider(name));
ipcMain.on('cycle-provider', cycleProvider);
ipcMain.on('stop-answer', () => current?.abort.abort());
ipcMain.on('hide', () => setHidden(true));
ipcMain.on('audio', (_e, speaker, data) => stt[speaker]?.send(Buffer.from(data)));
ipcMain.on('capture-error', (_e, msg) => notice(`Audio capture: ${msg}`, 'error'));
ipcMain.handle('get-state', () => ({ ...state, providers: PROVIDER_NAMES, hotkeys: cfg.hotkeys }));

// ---------- app ----------
app.whenReady().then(() => {
  ({ system, warnings: contextWarnings } = buildSystem(cfg));
  if (IS_MAC) app.dock?.hide();

  // Windows: system audio comes from loopback, granted here without a picker.
  if (IS_WIN) {
    session.defaultSession.setDisplayMediaRequestHandler((_req, callback) => {
      desktopCapturer.getSources({ types: ['screen'] })
        .then((s) => callback({ video: s[0], audio: 'loopback' }))
        .catch(() => callback({}));
    });
  }

  initProvider();
  createWindow();
  registerHotkeys();
  startControlServer();
  win.webContents.once('did-finish-load', startListening);
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  stopListening();
  provider?.dispose();
});
app.on('window-all-closed', () => app.quit());
