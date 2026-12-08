'use strict';
// Streaming speech-to-text over Deepgram's websocket API.
// Events: 'interim' (text so far), 'utterance' (finished text), 'status', 'error'
const { EventEmitter } = require('events');
const WebSocket = require('ws');

class DeepgramStream extends EventEmitter {
  constructor({ apiKey, model, language, endpointingMs, utteranceEndMs }) {
    super();
    this.opts = { apiKey, model, language, endpointingMs, utteranceEndMs };
    this.ws = null;
    this.finals = [];
    this.queue = [];
    this.stopped = false;
    this.retry = 0;
  }

  start() { this.stopped = false; this.connect(); }

  connect() {
    const o = this.opts;
    const qs = new URLSearchParams({
      model: o.model, language: o.language,
      encoding: 'linear16', sample_rate: '16000', channels: '1',
      interim_results: 'true', smart_format: 'true', punctuate: 'true',
      endpointing: String(o.endpointingMs), utterance_end_ms: String(Math.max(1000, o.utteranceEndMs)),
      vad_events: 'true'
    });
    const ws = new WebSocket(`wss://api.deepgram.com/v1/listen?${qs}`, { headers: { Authorization: `Token ${o.apiKey}` } });
    this.ws = ws;
    this.emit('status', 'connecting');

    ws.on('open', () => {
      this.retry = 0;
      this.emit('status', 'live');
      for (const b of this.queue.splice(0)) ws.send(b);
      this.keepAlive = setInterval(() => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'KeepAlive' })); }, 5000);
    });

    ws.on('message', (raw) => {
      let m;
      try { m = JSON.parse(raw); } catch { return; }
      if (m.type === 'Results') {
        const text = (m.channel?.alternatives?.[0]?.transcript || '').trim();
        if (m.is_final) {
          if (text) this.finals.push(text);
          if (m.speech_final) this.flush();
          else if (this.finals.length) this.emit('interim', this.finals.join(' '));
        } else if (text) {
          this.emit('interim', [...this.finals, text].join(' '));
        }
      } else if (m.type === 'UtteranceEnd') {
        this.flush();
      } else if (m.type === 'SpeechStarted') {
        this.emit('speech-start');
      }
    });

    ws.on('unexpected-response', (_req, res) => {
      this.emit('error', new Error(res.statusCode === 401 ? 'Deepgram rejected the API key (401)' : `Deepgram HTTP ${res.statusCode}`));
      if (res.statusCode === 401) this.stopped = true;
    });
    ws.on('error', (e) => this.emit('error', e));
    ws.on('close', () => {
      clearInterval(this.keepAlive);
      this.flush();
      if (this.stopped) { this.emit('status', 'off'); return; }
      const delay = Math.min(5000, 300 * 2 ** this.retry++);
      this.emit('status', 'reconnecting');
      setTimeout(() => { if (!this.stopped) this.connect(); }, delay);
    });
  }

  flush() {
    const t = this.finals.join(' ').trim();
    this.finals = [];
    if (t) this.emit('utterance', t);
  }

  // Text heard but not yet finalised (used by the "answer now" hotkey).
  pending() { return this.finals.join(' ').trim(); }

  send(buf) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(buf);
    else if (this.queue.length < 50) this.queue.push(buf);   // ~5 s of audio while connecting
  }

  stop() {
    this.stopped = true;
    clearInterval(this.keepAlive);
    try {
      if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ type: 'CloseStream' }));
      this.ws?.close();
    } catch {}
  }
}

module.exports = { DeepgramStream };
