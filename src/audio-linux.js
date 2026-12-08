'use strict';
// Linux audio capture via parec (works with PulseAudio and PipeWire-pulse).
// "@DEFAULT_MONITOR@" is whatever your speakers/headphones are playing, i.e.
// the other people on the call. Output: 16 kHz mono signed 16-bit PCM chunks.
const { spawn } = require('child_process');
const { EventEmitter } = require('events');

class ParecSource extends EventEmitter {
  constructor(device) { super(); this.device = device; this.proc = null; this.stopped = false; }

  start() {
    this.stopped = false;
    const p = spawn('parec', [
      `--device=${this.device}`, '--format=s16le', '--rate=16000', '--channels=1',
      '--raw', '--latency-msec=50'
    ], { stdio: ['ignore', 'pipe', 'pipe'] });
    this.proc = p;
    p.stdout.on('data', (c) => this.emit('data', c));
    p.stderr.on('data', (d) => this.emit('log', String(d)));
    p.on('error', (e) => this.emit('error', new Error(`parec not available: ${e.message} (install pulseaudio-utils)`)));
    p.on('exit', (code) => {
      this.proc = null;
      if (!this.stopped) this.emit('error', new Error(`parec (${this.device}) exited with code ${code}`));
    });
  }

  stop() { this.stopped = true; try { this.proc?.kill(); } catch {} }
}

module.exports = { ParecSource };
