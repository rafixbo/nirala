# Nirala

![Nirala banner](docs/assets/banner.png)

**Your private local AI companion.** Sharp memory, mutual-friend warmth, proactive check-ins — and everything stays on your device. No cloud, no account, no key, no telemetry.

![CI](https://github.com/rafixbo/nirala/actions/workflows/ci.yml/badge.svg)
![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)

**Live demo (fictional data, real LLM download):** https://rafixbo.github.io/nirala/?demo=1
**Release (Android APK + Windows .exe + Linux AppImage):** https://github.com/rafixbo/nirala/releases

![Demo](docs/assets/screenshot-demo.png)

## Why
Cloud companions keep your loneliest conversations on company servers. Nirala lives on your PC/phone, remembers you in an encrypted **.brain** file you own, messages you first when you go quiet, and senses when you need comfort versus space. It is autonomous by design — its own moods, opinions and timing — while lock, backup, delete and quiet hours stay in your hand.

## Quick start
- **Android:** download `Nirala-v1.2.0.apk` from Releases (debug-signed; allow install from unknown sources). First run: **Restore my .brain backup** or **Create a new brain**, then download the LLM for your hardware.
- **Windows:** download `Nirala-1.2.0-portable.exe` from Releases (unsigned — Windows may warn; verify SHA256SUMS).
- **Linux:** `Nirala-1.2.0.AppImage` from Releases.
- **Demo/phone browser:** open the demo URL, tap **Download LLM** in chat. The real model downloads once, then chats fully offline.
- **Any PC from source:** `node scripts/serve.js` then open http://127.0.0.1:7531

## Real LLM, chosen for all languages
Nirala ships a built-in LLM engine (Transformers.js/ONNX, WebGPU with WASM fallback, streaming). The model family is **Qwen3 — 100+ languages** including Bangla, English, Hindi, Urdu and Arabic, Apache-2.0. It matches your language automatically. Memory, personality, vent mode and proactive dynamics are wired into every prompt.

Model downloads **according to your hardware** (auto-recommended from RAM/WebGPU/phone/storage, manual override in Brain & Models):

| Hardware | Built-in model (demo/APK/exe) | GGUF (llama.cpp/Ollama) |
|---|---|---|
| Weak phone/PC, 4 GB RAM | SmolLM2-360M, 272 MB | Qwen3-0.6B Q4_K_M, 397 MB |
| Mid, 6-8 GB+ RAM (recommended) | Qwen3-0.6B, 570 MB WebGPU / 618 MB WASM | Qwen3-1.7B Q4_K_M, 1,107 MB |
| Strong desktop, 12 GB+ RAM + WebGPU | Qwen3-1.7B, 1,426 MB | Qwen3-4B-Instruct Q4_K_M, 2,497 MB |

GGUF manager in Brain & Models: download with progress, cache, delete, SHA-256 listed, or load your own `.gguf`. Ollama auto-detect + one-click pull also included. After download everything runs offline; only public model files are ever fetched, personal data never leaves the device.

## Hardware tiers
| Tier | RAM | Download | Experience |
|---|---|---|---|
| 0 Scripted brain | Any (2 GB+) | 0 MB | Instant fallback while a model downloads |
| 1 Weak | 4 GB | 272-397 MB | Real small LLM chat |
| 2 Mid (recommended) | 6-8 GB+ | 570 MB-1.1 GB | Qwen3 multilingual companion |
| 3 Strong | 12 GB+ + WebGPU | 1.4-2.5 GB | Best quality, long context |

## Privacy, honestly
- Data never leaves the device. Cloud LLM endpoints are refused in code; only localhost models allowed.
- Online research is off by default, consent per lookup, topic-only sanitized queries, sources cited.
- .brain backup is AES-256-GCM encrypted with your passphrase. Forget it and the data is unrecoverable — there is no server and no reset.
- Agent mode touches only folders you grant; secret files are never opened; destructive commands are blocked.

## Safety
Nirala is an AI companion, not a human and not a therapist. Crisis resources (Bangladesh): Kaan Pete Roi 09612-119911 (3pm-3am), emergency 999.

## Develop
```bash
npm test   # core test suite
npm run lint
npm start
```
Docs: [Research](docs/RESEARCH.md) · [Architecture](docs/ARCHITECTURE.md) · [Features](docs/FEATURES.md)

## Roadmap
Signed Windows/Android builds, native llama.cpp GGUF inference inside the APK, richer offline brain, shared diary views.

MIT © rafixbo
