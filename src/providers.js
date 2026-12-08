'use strict';
// Answer engines. Each exposes:
//   stream(userText, { onDelta, signal }) -> Promise<fullText>
//   prewarm()   start the next process ahead of time so answering skips CLI startup
//   setSystem() update the system prompt (drops any pre-warmed process)
//   dispose()
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const IS_WIN = process.platform === 'win32';

// Apps started from Finder / the Start menu get a minimal PATH. Add the usual
// places the claude and codex CLIs get installed.
(function extendPath() {
  const home = os.homedir();
  const extra = IS_WIN
    ? [path.join(home, '.local', 'bin'), process.env.APPDATA && path.join(process.env.APPDATA, 'npm')]
    : [path.join(home, '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin', path.join(home, '.npm-global', 'bin'), path.join(home, '.bun', 'bin')];
  const parts = (process.env.PATH || '').split(path.delimiter);
  for (const d of extra) if (d && !parts.includes(d) && fs.existsSync(d)) parts.push(d);
  process.env.PATH = parts.join(path.delimiter);
})();

// On Windows, npm installs CLIs as .cmd shims, which can't be spawned without a
// shell (and a shell would mangle the arguments). Find the real .exe, or the
// JavaScript entry point behind the shim and run it with Node.
const resolved = new Map();
function resolveCommand(bin) {
  if (!IS_WIN) return { cmd: bin, pre: [], env: {} };
  if (resolved.has(bin)) return resolved.get(bin);
  let r = { cmd: bin, pre: [], env: {} };
  let found = [];
  try { found = execFileSync('where', [bin], { encoding: 'utf8' }).split(/\r?\n/).filter(Boolean); } catch {}
  const exe = found.find((f) => /\.exe$/i.test(f));
  const shim = found.find((f) => /\.cmd$/i.test(f));
  if (exe) r = { cmd: exe, pre: [], env: {} };
  else if (shim) {
    const m = fs.readFileSync(shim, 'utf8').match(/"%~?dp0%?\\([^"]+\.[cm]?js)"/i);
    if (m) {
      // process.execPath is Electron; ELECTRON_RUN_AS_NODE makes it behave as plain Node.
      r = { cmd: process.execPath, pre: [path.join(path.dirname(shim), m[1])], env: { ELECTRON_RUN_AS_NODE: '1' } };
    }
  }
  resolved.set(bin, r);
  return r;
}

class AbortError extends Error { constructor() { super('aborted'); this.name = 'AbortError'; } }

function lineReader(onLine) {
  let buf = '';
  return (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      let json;
      try { json = JSON.parse(line); } catch { continue; }
      onLine(json);
    }
  };
}

// Shared logic for CLI engines: keep one spawned-but-idle process ready.
class WarmCli {
  constructor(opts, system) { this.opts = opts; this.system = system; this.next = null; }

  setSystem(system) { this.system = system; this.discardWarm(); this.prewarm(); }

  spawnProc() {
    const { cmd, pre, env } = resolveCommand(this.opts.bin);
    const p = spawn(cmd, [...pre, ...this.args()], { cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, ...env }, windowsHide: true });
    p.stdin.on('error', () => {});
    p.on('error', () => {});
    return p;
  }

  alive(p) { return p && p.exitCode === null && p.signalCode === null && !p.killed; }

  prewarm() { if (!this.alive(this.next)) this.next = this.spawnProc(); }

  take() {
    const p = this.alive(this.next) ? this.next : this.spawnProc();
    this.next = null;
    setTimeout(() => this.prewarm(), 50);   // ready for the following question
    return p;
  }

  discardWarm() { if (this.next) { try { this.next.kill(); } catch {} this.next = null; } }

  dispose() { this.discardWarm(); }

  // Runs one request on a process. `handle(json, api)` parses stdout events.
  run(p, input, { onDelta, signal }, handle) {
    return new Promise((resolve, reject) => {
      let full = '', stderr = '', done = false;
      const finish = (err) => {
        if (done) return;
        done = true;
        signal?.removeEventListener('abort', onAbort);
        try { p.stdin.end(); } catch {}
        err ? reject(err) : resolve(full);
      };
      const onAbort = () => { try { p.kill('SIGTERM'); } catch {} finish(new AbortError()); };
      if (signal?.aborted) return onAbort();
      signal?.addEventListener('abort', onAbort, { once: true });

      const api = {
        delta: (t) => { if (!t) return; full += t; onDelta?.(t); },
        done: () => finish(),
        fail: (msg) => finish(new Error(msg))
      };
      p.stdout.on('data', lineReader((j) => handle(j, api)));
      p.stderr.on('data', (d) => { stderr += d; });
      p.on('exit', (code) => finish(code === 0 || full ? null : new Error(stderr.trim().split('\n').slice(-3).join(' ') || `${this.opts.bin} exited with code ${code}`)));
      p.on('error', (e) => finish(new Error(`Cannot run "${this.opts.bin}": ${e.message}`)));
      input(p);
    });
  }
}

// Claude Code CLI in streaming JSON mode. With --input-format stream-json the
// process starts up and then waits for a message, so it can be pre-warmed.
class ClaudeCli extends WarmCli {
  constructor(opts, system) { super(opts, system); this.writeSystemFile(); }

  // Passed as a file: a resume + job description can exceed Windows' command-line limit.
  writeSystemFile() {
    this.systemFile = path.join(os.tmpdir(), `looma-system-${process.pid}.txt`);
    fs.writeFileSync(this.systemFile, this.system);
  }

  setSystem(system) { this.system = system; this.writeSystemFile(); this.discardWarm(); this.prewarm(); }

  dispose() { super.dispose(); try { fs.unlinkSync(this.systemFile); } catch {} }

  args() {
    const a = ['-p',
      '--input-format', 'stream-json',
      '--output-format', 'stream-json',
      '--include-partial-messages', '--verbose',
      '--tools', '',                       // plain Q&A: no agent tools
      '--no-session-persistence',
      '--strict-mcp-config',               // skip MCP servers (faster startup)
      '--setting-sources', '',             // ignore hooks/settings from disk
      '--system-prompt-file', this.systemFile];
    if (this.opts.model) a.push('--model', this.opts.model);
    return a;
  }

  stream(userText, opts) {
    const p = this.take();
    return this.run(p,
      (proc) => proc.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: userText } }) + '\n'),
      opts,
      (j, api) => {
        if (j.type === 'stream_event' && j.event?.type === 'content_block_delta' && j.event.delta?.type === 'text_delta') {
          api.delta(j.event.delta.text);
        } else if (j.type === 'result') {
          j.is_error ? api.fail(String(j.result || j.subtype || 'Claude CLI error')) : api.done();
        }
      });
  }
}

// Codex CLI. `codex exec -` reads the prompt from stdin, so the process is
// spawned early and the prompt is written when the question arrives. Codex
// returns the message whole (no token streaming).
class CodexCli extends WarmCli {
  args() {
    const a = ['exec', '--json', '--skip-git-repo-check', '--ephemeral', '-s', 'read-only', '-C', os.tmpdir()];
    if (this.opts.model) a.push('-m', this.opts.model);
    if (this.opts.reasoningEffort) a.push('-c', `model_reasoning_effort="${this.opts.reasoningEffort}"`);
    a.push('-');
    return a;
  }

  stream(userText, opts) {
    const p = this.take();
    return this.run(p,
      (proc) => proc.stdin.end(`${this.system}\n\n---\n\n${userText}\n\nReply with the answer only. Do not run commands.`),
      opts,
      (j, api) => {
        if (j.type === 'item.completed' && j.item?.type === 'agent_message') api.delta(j.item.text);
        else if (j.type === 'turn.completed') api.done();
        else if (j.type === 'turn.failed' || j.type === 'error') api.fail(j.error?.message || j.message || 'Codex error');
      });
  }
}

// Claude API through the official SDK. Lowest latency option.
class ClaudeApi {
  constructor(opts, system) { this.opts = opts; this.system = system; this.client = null; }
  setSystem(system) { this.system = system; }
  prewarm() {
    if (this.client) return;
    const Anthropic = require('@anthropic-ai/sdk');
    this.client = new (Anthropic.default || Anthropic)();
  }
  dispose() {}

  async stream(userText, { onDelta, signal }) {
    this.prewarm();
    const params = {
      model: this.opts.model,
      max_tokens: this.opts.maxTokens,
      system: [{ type: 'text', text: this.system, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: userText }]
    };
    if (this.opts.effort) params.output_config = { effort: this.opts.effort };
    // Server-side fallback if the model declines (supported on Opus 5.5 / Sonnet 5.5 / Fable).
    if (/^claude-(opus-5|sonnet-5-5|fable)/.test(this.opts.model)) {
      params.betas = ['server-side-fallback-2026-07-01'];
      params.fallbacks = 'default';
    }
    const s = this.client.beta.messages.stream(params, { signal });
    let full = '';
    try {
      for await (const ev of s) {
        if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') { full += ev.delta.text; onDelta?.(ev.delta.text); }
      }
      const msg = await s.finalMessage();
      if (msg.stop_reason === 'refusal' && !full) throw new Error('The model declined to answer this one.');
    } catch (e) {
      if (signal?.aborted) throw new AbortError();
      if (/authentication method|api[_ ]?key|401/i.test(e.message)) throw new Error('Claude API: run `ant auth login` or set ANTHROPIC_API_KEY, or switch to Claude CLI.');
      throw e;
    }
    return full;
  }
}

const ENGINES = { 'claude-cli': ClaudeCli, 'codex-cli': CodexCli, 'claude-api': ClaudeApi };
const PROVIDER_NAMES = Object.keys(ENGINES);

function createProvider(name, cfg, system) {
  const E = ENGINES[name];
  if (!E) throw new Error(`Unknown provider "${name}". Use one of: ${PROVIDER_NAMES.join(', ')}`);
  return new E(cfg.providers[name] || {}, system);
}

module.exports = { createProvider, PROVIDER_NAMES, AbortError };
