'use strict';
// Downloads the free offline speech models on first use (any OS).
const fs = require('fs');
const path = require('path');
const { once } = require('events');
const { spawn } = require('child_process');
const { modelsDir } = require('./paths');

const BASE = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models';
const ASR_DIR = 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8';
const VAD_FILE = 'silero_vad.onnx';

function status() {
  const dir = modelsDir();
  return {
    dir,
    vad: fs.existsSync(path.join(dir, VAD_FILE)),
    asr: fs.existsSync(path.join(dir, ASR_DIR, 'encoder.int8.onnx')) && fs.existsSync(path.join(dir, ASR_DIR, 'tokens.txt'))
  };
}

function modelsReady() { const s = status(); return s.vad && s.asr; }

async function download(url, dest, onProgress) {
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`Download failed (${res.status}): ${url}`);
  const total = Number(res.headers.get('content-length')) || 0;
  const part = `${dest}.part`;
  const out = fs.createWriteStream(part);
  let got = 0;
  for await (const chunk of res.body) {
    got += chunk.length;
    if (!out.write(chunk)) await once(out, 'drain');
    onProgress?.(got, total);
  }
  out.end();
  await once(out, 'finish');
  fs.renameSync(part, dest);
}

function untar(file, dir) {
  // tar ships with Windows 10+ and macOS (bsdtar) and every Linux distro; all handle .bz2.
  return new Promise((resolve, reject) => {
    const p = spawn('tar', ['-xjf', file, '-C', dir], { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', reject);
    p.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`tar failed: ${err.trim()}`))));
  });
}

// onProgress(label, fraction 0..1)
async function ensureModels(onProgress) {
  const s = status();
  fs.mkdirSync(s.dir, { recursive: true });
  if (!s.vad) {
    await download(`${BASE}/${VAD_FILE}`, path.join(s.dir, VAD_FILE), (g, t) => onProgress?.('voice detector', t ? g / t : 0));
  }
  if (!s.asr) {
    const tarFile = path.join(s.dir, `${ASR_DIR}.tar.bz2`);
    await download(`${BASE}/${ASR_DIR}.tar.bz2`, tarFile, (g, t) => onProgress?.('speech model', t ? g / t : 0));
    onProgress?.('unpacking speech model', 1);
    await untar(tarFile, s.dir);
    fs.unlinkSync(tarFile);
  }
  return s.dir;
}

module.exports = { ensureModels, modelsReady, status, ASR_DIR, VAD_FILE };
