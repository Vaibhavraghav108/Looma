#!/usr/bin/env node
'use strict';
// Try an answer engine from the terminal (no Electron needed):
//   node scripts/ask.js claude-cli "What is a closure in JavaScript?"
const { loadConfig } = require('../src/config');
const { buildSystem, buildUser } = require('../src/prompt');
const { createProvider } = require('../src/providers');

(async () => {
  const [name = 'claude-cli', ...q] = process.argv.slice(2);
  const question = q.join(' ') || 'Tell me about a time you disagreed with a teammate.';
  const cfg = loadConfig();
  const { system, warnings } = buildSystem(cfg);
  warnings.forEach((w) => console.error('warn:', w));
  const p = createProvider(name, cfg, system);
  p.prewarm();
  await new Promise((r) => setTimeout(r, 1500));   // simulate the process already being warm
  const t0 = Date.now();
  let first = null;
  await p.stream(buildUser([], question), { onDelta: (t) => { if (first === null) first = Date.now() - t0; process.stdout.write(t); } });
  console.error(`\n\n[${name}] first token ${first} ms, total ${Date.now() - t0} ms`);
  p.dispose();
})().catch((e) => { console.error('error:', e.message); process.exit(1); });
