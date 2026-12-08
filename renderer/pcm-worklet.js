// Converts the AudioContext's 16 kHz float samples to 16-bit PCM, 100 ms per chunk.
class PCM16 extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Int16Array(1600); this.i = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) {
      for (let k = 0; k < ch.length; k++) {
        const s = Math.max(-1, Math.min(1, ch[k]));
        this.buf[this.i++] = s < 0 ? s * 0x8000 : s * 0x7fff;
        if (this.i === this.buf.length) { this.port.postMessage(this.buf.buffer.slice(0)); this.i = 0; }
      }
    }
    return true;
  }
}
registerProcessor('pcm16', PCM16);
