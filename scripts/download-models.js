#!/usr/bin/env node
'use strict';
// npm run models  — downloads the offline speech models (~500 MB, one time).
const { ensureModels } = require('../src/models');
let last = '';
ensureModels((label, f) => {
  const line = `${label}: ${Math.round(f * 100)}%`;
  if (line !== last) { process.stdout.write(`\r${line}      `); last = line; }
}).then((dir) => console.log(`\nModels ready in ${dir}`))
  .catch((e) => { console.error(`\n${e.message}`); process.exit(1); });
