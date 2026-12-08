'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { isQuestion } = require('../src/detector');

test('detects questions', () => {
  for (const q of [
    'What is the difference between a process and a thread?',
    'so how would you design a rate limiter',
    'Tell me about yourself.',
    'Walk me through your last project.',
    'Can you explain how React reconciliation works',
    'Okay, and why did you leave your previous company',
    'We have a lot of traffic at peak. How would you scale the database.',
    'Give me an example of a time you handled conflict.'
  ]) assert.ok(isQuestion(q), q);
});

test('ignores non-questions', () => {
  for (const s of [
    'Yeah.', 'Okay', 'Got it, thanks.', 'Mhm', 'Right',
    'That makes sense to me.',
    'Let me share my screen real quick.',
    'Great, we are a team of twelve engineers.'
  ]) assert.ok(!isQuestion(s), s);
});
