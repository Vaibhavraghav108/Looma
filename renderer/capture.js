// Windows/macOS audio capture (Linux uses parec in the main process).
// 'them' = the call audio, 'me' = microphone. Streams 16 kHz PCM to main.
//  - Windows: system audio loopback (everything your speakers play).
//  - macOS:   an input device that carries the call audio, e.g. BlackHole
//             (macOS has no loopback capture in Electron).
(function () {
  let ctx = null;
  const streams = [];
  const RAW = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };

  async function findInput(name) {
    // Device labels are only visible after audio permission has been granted once.
    const probe = await navigator.mediaDevices.getUserMedia({ audio: true });
    probe.getTracks().forEach((t) => t.stop());
    const inputs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput');
    const dev = inputs.find((d) => d.label.toLowerCase().includes(name.toLowerCase()));
    if (!dev) {
      throw new Error(`Input device "${name}" not found. Available: ${inputs.map((d) => d.label).join(', ') || 'none'}.` +
        ' On macOS install BlackHole (see README) or set audio.systemInputDevice in config.json.');
    }
    return dev.deviceId;
  }

  async function openThem(systemDevice, platform) {
    if (systemDevice) {
      const id = await findInput(systemDevice);
      return navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: id }, ...RAW } });
    }
    if (platform === 'win32') {
      const s = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      s.getVideoTracks().forEach((t) => { t.enabled = false; });
      if (!s.getAudioTracks().length) throw new Error('System audio loopback is not available on this Windows version.');
      return s;
    }
    throw new Error('Set audio.systemInputDevice in config.json (e.g. "BlackHole") so the app can hear the call.');
  }

  async function start({ kinds, systemDevice, platform }) {
    try {
      ctx = new AudioContext({ sampleRate: 16000 });
      await ctx.audioWorklet.addModule('pcm-worklet.js');
      const sink = ctx.createGain();
      sink.gain.value = 0;
      sink.connect(ctx.destination);
      for (const kind of kinds) {
        const stream = kind === 'them'
          ? await openThem(systemDevice, platform)
          : await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
        streams.push(stream);
        const src = ctx.createMediaStreamSource(new MediaStream(stream.getAudioTracks()));
        const node = new AudioWorkletNode(ctx, 'pcm16');
        node.port.onmessage = (e) => window.looma.sendAudio(kind, e.data);
        src.connect(node);
        node.connect(sink);
      }
    } catch (e) {
      window.looma.captureError(e.message || String(e));
      stop();
    }
  }

  function stop() {
    for (const s of streams.splice(0)) s.getTracks().forEach((t) => t.stop());
    if (ctx) { ctx.close().catch(() => {}); ctx = null; }
  }

  window.looma.on('capture:start', start);
  window.looma.on('capture:stop', stop);
})();
