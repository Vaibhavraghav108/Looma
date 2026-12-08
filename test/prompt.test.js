'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { buildUser, buildSystem } = require('../src/prompt');
const { DEFAULTS } = require('../src/config');

test('buildUser includes recent transcript and the question', () => {
  const u = buildUser([{ speaker: 'them', text: 'Hi there' }, { speaker: 'me', text: 'Hello' }], 'What is a closure?');
  assert.match(u, /\[Them\] Hi there\n\[Me\] Hello/);
  assert.match(u, /Question to answer now:\nWhat is a closure\?$/);
});

test('buildUser trims old transcript to the char budget', () => {
  const t = Array.from({ length: 100 }, (_, i) => ({ speaker: 'them', text: `line ${i} `.repeat(10) }));
  const u = buildUser(t, 'q', 500);
  assert.ok(u.length < 700);
  assert.match(u, /line 99/);
});

test('buildSystem warns about missing context files', () => {
  const { system, warnings } = buildSystem({ ...DEFAULTS, context: { resumeFile: 'nope.txt' } });
  assert.match(system, /real-time conversation copilot/);
  assert.equal(warnings.length, 1);
});
