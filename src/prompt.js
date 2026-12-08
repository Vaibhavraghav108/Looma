'use strict';
const fs = require('fs');
const path = require('path');
const { homeDir } = require('./paths');

function readContextFile(p, label, warnings) {
  if (!p) return '';
  const abs = path.isAbsolute(p) ? p : path.join(homeDir(), p);
  if (!fs.existsSync(abs)) { warnings.push(`${label} file not found: ${abs}`); return ''; }
  if (/\.(pdf|docx?)$/i.test(abs)) { warnings.push(`${label}: convert ${path.basename(abs)} to .txt/.md first (e.g. pdftotext)`); return ''; }
  return fs.readFileSync(abs, 'utf8').slice(0, 20000);
}

function buildSystem(cfg) {
  const warnings = [];
  const c = cfg.context || {};
  const resume = readContextFile(c.resumeFile, 'Resume', warnings);
  const job = readContextFile(c.jobFile, 'Job description', warnings);
  const notes = readContextFile(c.notesFile, 'Notes', warnings);

  let s =
    'You are a real-time conversation copilot. You read a live transcript of a call and, when the other ' +
    'person asks a question, you write what the user should say in reply, in the first person, as the user. ' +
    'Answers are read off the screen mid-conversation, so they must be skimmable and immediately usable.\n\n' +
    `Style: ${cfg.answerStyle}\n` +
    'If the transcript is garbled, answer the most likely intended question. Never mention that you are an AI.';
  if (c.role) s += `\n\nThe user's situation: ${c.role}`;
  if (resume) s += `\n\n<resume>\n${resume}\n</resume>`;
  if (job) s += `\n\n<job_description>\n${job}\n</job_description>`;
  if (notes) s += `\n\n<notes>\n${notes}\n</notes>`;
  return { system: s, warnings };
}

const LABEL = { them: 'Them', me: 'Me' };

function buildUser(transcript, question, maxChars = 4000) {
  const lines = [];
  let used = 0;
  for (let i = transcript.length - 1; i >= 0; i--) {
    const line = `[${LABEL[transcript[i].speaker] || transcript[i].speaker}] ${transcript[i].text}`;
    if (used + line.length > maxChars) break;
    lines.unshift(line); used += line.length;
  }
  const convo = lines.length ? `Recent conversation:\n${lines.join('\n')}\n\n` : '';
  return `${convo}Question to answer now:\n${question.trim()}`;
}

module.exports = { buildSystem, buildUser };
