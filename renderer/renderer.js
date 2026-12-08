(function () {
  const $ = (id) => document.getElementById(id);
  const api = window.looma;
  const LABELS = { 'claude-cli': 'Claude CLI', 'codex-cli': 'Codex CLI', 'claude-api': 'Claude API' };
  const cards = new Map();   // id -> { el, text }

  // ---------- state ----------
  function applyState(s) {
    $('dot').className = 'dot ' + (s.listening ? s.stt : '');
    $('dot').title = s.listening ? `Listening (${s.stt})` : 'Not listening';
    $('listen').classList.toggle('on', s.listening);
    $('listen').textContent = s.listening ? 'Listening' : 'Listen';
    $('auto').classList.toggle('on', s.autoAnswer);
    $('provider').value = s.provider;
    $('shield').textContent = s.hiddenFromCapture ? '🛡 hidden from share' : '';
    document.body.style.cursor = s.clickThrough ? 'default' : '';
  }

  api.getState().then((s) => {
    for (const p of s.providers) {
      const o = document.createElement('option');
      o.value = p; o.textContent = LABELS[p] || p;
      $('provider').appendChild(o);
    }
    const k = s.hotkeys;
    const short = (a) => a.replace('CommandOrControl', navigator.platform.startsWith('Mac') ? '⌘' : 'Ctrl').replace(/\+/g, ' ');
    $('keys').innerHTML =
      `${short(k.answerNow)} answer now · ${short(k.toggleWindow)} show/hide<br>` +
      `${short(k.toggleListen)} listen · ${short(k.cycleProvider)} switch engine · ${short(k.toggleClickThrough)} click-through`;
    applyState(s);
  });
  api.on('state', applyState);

  // ---------- notices ----------
  api.on('notice', ({ text, level }) => {
    const el = document.createElement('div');
    el.className = `notice ${level}`;
    el.textContent = text;
    $('notices').appendChild(el);
    setTimeout(() => el.remove(), level === 'error' ? 12000 : 8000);
  });

  // ---------- live transcript ----------
  function addLine(speaker, text) {
    const el = document.createElement('div');
    el.className = `line ${speaker}`;
    const b = document.createElement('b');
    b.textContent = speaker === 'me' ? 'Me: ' : 'Them: ';
    el.append(b, document.createTextNode(text));
    $('lines').appendChild(el);
    while ($('lines').children.length > 3) $('lines').firstChild.remove();
  }
  api.on('transcript:interim', ({ speaker, text }) => { if (speaker === 'them') $('interim').textContent = text; });
  api.on('transcript:final', ({ speaker, text }) => { if (speaker === 'them') $('interim').textContent = ''; addLine(speaker, text); });

  // ---------- answers ----------
  api.on('answer:start', ({ id, question, provider, source }) => {
    $('empty')?.remove();
    for (const c of cards.values()) c.el.classList.add('old');
    const el = document.createElement('div');
    el.className = 'card';
    const q = document.createElement('div');
    q.className = 'q';
    const tag = document.createElement('span');
    tag.className = 'tag';
    tag.textContent = `${LABELS[provider] || provider}${source === 'auto' ? ' · auto' : ''}`;
    q.append(tag, document.createTextNode(question));
    const a = document.createElement('div');
    a.className = 'a cursor';
    el.append(q, a);
    $('answers').appendChild(el);
    cards.set(id, { el, a, text: '' });
    $('latency').textContent = '…';
    el.scrollIntoView({ block: 'start' });
    // Keep the DOM small.
    while (cards.size > 15) { const [k, c] = cards.entries().next().value; c.el.remove(); cards.delete(k); }
  });

  api.on('answer:delta', ({ id, text }) => {
    const c = cards.get(id);
    if (!c) return;
    c.text += text;
    c.a.innerHTML = window.renderMarkdown(c.text);
  });

  api.on('answer:done', ({ id, firstMs, totalMs }) => {
    const c = cards.get(id);
    if (c) c.a.classList.remove('cursor');
    $('latency').textContent = firstMs != null ? `${(firstMs / 1000).toFixed(1)}s first · ${(totalMs / 1000).toFixed(1)}s` : '';
  });

  api.on('answer:error', ({ id, message }) => {
    const c = cards.get(id);
    if (!c) return;
    c.a.classList.remove('cursor');
    const e = document.createElement('div');
    e.className = 'err';
    e.textContent = message;
    c.el.appendChild(e);
    $('latency').textContent = '';
  });

  api.on('scroll', (dir) => { $('answers').scrollBy({ top: dir * 120 }); });
  api.on('clear', () => { for (const c of cards.values()) c.el.remove(); cards.clear(); $('latency').textContent = ''; });

  // ---------- controls ----------
  $('listen').onclick = () => api.toggleListen();
  $('auto').onclick = () => api.toggleAuto();
  $('provider').onchange = (e) => api.setProvider(e.target.value);
  $('close').onclick = () => api.hide();
  $('now').onclick = () => api.answerNow();
  $('askForm').onsubmit = (e) => {
    e.preventDefault();
    const v = $('askInput').value.trim();
    if (v) { api.ask(v); $('askInput').value = ''; }
  };
})();
