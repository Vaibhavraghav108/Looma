<div align="center">

# Looma

**A real-time AI copilot for calls and meetings.**
Looma listens to the conversation, detects when you're asked a question, and streams an answer into a
small always-on-top overlay. It runs on your existing **Claude Code** or **Codex** CLI, and everything else is free and runs locally.

![Windows](https://img.shields.io/badge/Windows-10%20%7C%2011-0078D6?logo=windows&logoColor=white)
![macOS](https://img.shields.io/badge/macOS-supported-000000?logo=apple&logoColor=white)
![Linux](https://img.shields.io/badge/Linux-supported-FCC624?logo=linux&logoColor=black)
![Electron](https://img.shields.io/badge/Electron-45-47848F?logo=electron&logoColor=white)
![Node](https://img.shields.io/badge/Node.js-22%2B-339933?logo=node.js&logoColor=white)

</div>

---

## Features

- **Hears the other side.** Captures call audio from Google Meet, Zoom, Teams or anything else that plays through your speakers.
- **Free, offline speech-to-text.** NVIDIA **Parakeet-TDT 0.6B** + **Silero VAD** run on your CPU via sherpa-onnx. No API key, no per-minute cost, and audio never leaves your machine.
- **Automatic question detection.** Answers start as soon as the other person stops talking. If they keep going, the question is updated and the answer restarts.
- **Fast answers.** Pre-warmed CLI processes skip startup, so the first words appear in about 0.7 s with the Claude CLI.
- **Three answer engines.** Claude Code CLI, Codex CLI, or the Claude API. Switch with one key.
- **Personalised.** Feed it your resume, the job description, or notes, and answers are written in the first person, as you.
- **Out of the way.** Transparent always-on-top overlay, global hotkeys, click-through mode, and hidden from full-screen sharing on Windows.
- **Cross-platform.** Windows, macOS and Linux, with installers built by GitHub Actions.

## How it works

```mermaid
flowchart LR
    A[Call audio<br/>speakers / loopback] --> B[Silero VAD<br/>speech start & end]
    B --> C[Parakeet-TDT<br/>local transcription]
    C --> D{Question?}
    D -- yes --> E[Pre-warmed<br/>claude / codex]
    D -- no --> F[Context only]
    F --> E
    E -->|streamed tokens| G[Overlay]
    H[Resume · Job description · Notes] --> E
```

| Stage | Typical time (Ryzen 5 5600H, CPU only) |
|---|---|
| End-of-question detection | ~0.5 s of silence |
| Transcription (Parakeet, 7 s of speech) | ~0.35 s |
| First words from Claude CLI (pre-warmed) | ~0.7 s |
| Full answer from Codex CLI | ~5 s (Codex returns the whole message at once) |

## Platform support

| | Windows 10 (2004+) / 11 | macOS | Linux |
|---|---|---|---|
| Captures call audio | ✅ built-in loopback | ✅ via free [BlackHole](https://existential.audio/blackhole) driver | ✅ PulseAudio / PipeWire |
| Global hotkeys | ✅ | ✅ | ✅ (GNOME/Wayland: one-time setup) |
| Overlay hidden from **full-screen** share | ✅ reliable | ⚠️ macOS ≤ 14 only. macOS 15+ ScreenCaptureKit ignores it | ❌ no OS support |
| Overlay hidden from **window/tab** share | ✅ | ✅ | ✅ |

> **Tip:** On macOS 15+ and Linux, share a single window or browser tab instead of your entire screen.
> Before relying on it, join your own meeting from your phone, share your screen, and check what the other side sees.

## Quick start

**Requirements:** [Node.js 22+](https://nodejs.org), and at least one answer engine installed and logged in:

| Engine | Install | Login |
|---|---|---|
| Claude Code CLI | macOS/Linux: `curl -fsSL https://claude.ai/install.sh \| bash`<br>Windows: `irm https://claude.ai/install.ps1 \| iex` | run `claude` once |
| Codex CLI | `npm install -g @openai/codex` | run `codex` once |

```bash
git clone https://github.com/Vaibhavraghav108/Looma.git
cd Looma
npm install
node node_modules/electron/install.js   # newer npm skips Electron's download step; this runs it
npm start
```

On first launch Looma downloads the speech model (~500 MB, one time). To fetch it ahead of time, run `npm run models`.

### Windows
Nothing extra. Looma captures system audio through built-in loopback.

### macOS
macOS doesn't let apps record system audio directly, so route the call through BlackHole (free):

1. `brew install blackhole-2ch`
2. **Audio MIDI Setup** → **+** → **Create Multi-Output Device** → tick your speakers/headphones **and** BlackHole 2ch.
3. Select that Multi-Output Device as your system output (or as the speaker in Meet/Zoom).
4. Start Looma and allow microphone access when asked.

### Linux
Works out of the box with PulseAudio/PipeWire (`parec`). On **GNOME + Wayland**, register the hotkeys with GNOME once,
because Wayland doesn't let apps catch keys while another app is focused:

```bash
node scripts/gnome-shortcuts.js install     # 'uninstall' removes them
```

## Hotkeys

| Windows / Linux | macOS | Action |
|---|---|---|
| `Ctrl+Alt+Enter` | `⌘⌥Enter` | Answer what they just said |
| `Ctrl+Alt+Space` | `⌘⌥O` | Show / hide overlay |
| `Ctrl+Alt+M` | `⌘⌥M` | Start / stop listening |
| `Ctrl+Alt+P` | `⌘⌥P` | Switch engine (Claude CLI → Codex CLI → Claude API) |
| `Ctrl+Alt+X` | `⌘⌥X` | Click-through mode |
| `Ctrl+Alt+PageUp/PageDown` | `⌘⌥PageUp/PageDown` | Scroll answers |
| `Ctrl+Alt+Backspace` | `⌘⌥Backspace` | Stop and clear |

You can also type a question into the box at the bottom of the overlay, or drive Looma from a terminal:

```bash
node scripts/ctl.js toggle | answer | listen | provider | clickthrough | clear | status
```

## Configuration

Copy `config.example.json` to `config.json` (installed apps read it from `%APPDATA%\Looma` or
`~/Library/Application Support/Looma`). Every key is optional.

```jsonc
{
  "provider": "claude-cli",            // claude-cli | codex-cli | claude-api
  "autoAnswer": true,                  // answer detected questions automatically
  "stt": { "engine": "local" },        // local (free) | deepgram (cloud, needs DEEPGRAM_API_KEY)
  "audio": {
    "captureSystem": true,             // the other people on the call
    "captureMic": false,               // you (used as context only)
    "systemInputDevice": ""            // macOS: "BlackHole"; Windows: "" = loopback
  },
  "providers": {
    "claude-cli": { "model": "" },     // "" = your CLI default; "haiku" = fastest
    "codex-cli":  { "model": "", "reasoningEffort": "low" },
    "claude-api": { "model": "claude-opus-5-5", "effort": "low" }
  },
  "context": {
    "role": "Backend engineer, 3 years experience, interviewing for a senior role",
    "resumeFile": "context/resume.md",
    "jobFile": "context/job.md",
    "notesFile": ""
  },
  "hotkeys": { "answerNow": "CommandOrControl+Alt+Enter" }
}
```

**Personalising answers:** put plain-text or Markdown files in `context/` and point `context` at them.
Convert PDFs first, for example `pdftotext resume.pdf context/resume.md`.

**Answer engines:**

| Engine | Cost | Speed | Notes |
|---|---|---|---|
| `claude-cli` | Uses your Claude plan | ⚡ ~0.7 s to first words | Streams token by token. Recommended. |
| `codex-cli` | Uses your ChatGPT/Codex plan | ~5 s | Returns the full answer at once |
| `claude-api` | Pay per token | ⚡ Fastest | `ant auth login` or `ANTHROPIC_API_KEY` |

## Building installers

Installers must be built on their own OS, so the repo includes a GitHub Actions workflow:

**Actions → Build installers → Run workflow** produces:
- `Looma Setup x.y.z.exe` (Windows x64)
- `Looma-x.y.z-arm64.dmg` (Apple Silicon) and `Looma-x.y.z.dmg` (Intel)

Locally, on that OS: `npm run dist:win`, `npm run dist:mac` or `npm run dist:linux`.

Builds are unsigned. **Windows:** SmartScreen → *More info* → *Run anyway*.
**macOS:** right-click the app → *Open*, or run `xattr -dr com.apple.quarantine /Applications/Looma.app`.

## Troubleshooting

| Problem | Fix |
|---|---|
| `npm start` says Electron failed to install | `node node_modules/electron/install.js` |
| Overlay not visible on Linux | Start with `npm start`, which passes `--ozone-platform=x11`. Plain `electron .` won't work on Wayland. |
| Hotkeys do nothing on Linux | `node scripts/gnome-shortcuts.js install` |
| No transcript | Check `node scripts/ctl.js status` shows `"stt":"live"`. On Linux, make sure call audio plays through your default output (`pactl list short sources`). |
| macOS: "Input device BlackHole not found" | Install BlackHole and create the Multi-Output Device (see above) |
| `Cannot run "claude"` | Install the CLI and run it once to log in, or set `providers.claude-cli.bin` to its full path |
| Question not detected | Press `Ctrl+Alt+Enter` to answer the last thing they said |

## Try the engines without the UI

```bash
node scripts/ask.js claude-cli "How would you design a rate limiter?"
node scripts/ask.js codex-cli  "Explain the CAP theorem"
npm test
```

## Project structure

```
src/
  main.js          window, hotkeys, control socket, question → answer pipeline
  providers.js     claude-cli / codex-cli / claude-api engines (pre-warming, Windows CLI resolution)
  stt-local.js     offline speech-to-text: Silero VAD + Parakeet (sherpa-onnx)
  stt-deepgram.js  optional cloud speech-to-text
  detector.js      question detection
  prompt.js        system prompt + rolling transcript context
  models.js        first-run model download
  audio-linux.js   Linux audio capture (parec)
renderer/          overlay UI, Windows/macOS audio capture
scripts/           ctl.js · ask.js · download-models.js · gnome-shortcuts.js
.github/workflows/ installer builds for Windows and macOS
```

## Roadmap

- [ ] Screenshot hotkey: send the screen to Claude for coding and whiteboard questions
- [ ] Conversation summary and export after the call
- [ ] Multilingual speech recognition
- [ ] In-app settings panel

## Responsible use

Looma hides its window from screen capture where the OS allows it. It does not hide from software that
inspects running processes, and it does not stop people noticing you're reading. Many interviews, exams
and workplaces forbid AI assistance. Check the rules of whatever you use it in.

## Acknowledgements

[NVIDIA Parakeet-TDT](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v2) ·
[sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) ·
[Silero VAD](https://github.com/snakers4/silero-vad) ·
[Electron](https://www.electronjs.org/) ·
[Claude Code](https://claude.com/claude-code) ·
[Codex CLI](https://github.com/openai/codex)
