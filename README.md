# Nirala

![Nirala banner](docs/assets/banner.png)

**Your private local AI companion.** Sharp memory, mutual-friend warmth, proactive check-ins — and everything stays on your device. No cloud, no account, no key, no telemetry.

![CI](https://github.com/rafixbo/nirala/actions/workflows/ci.yml/badge.svg)
![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)

**Live demo (fictional data):** https://rafixbo.github.io/nirala/?demo=1
**Release (.exe + source):** https://github.com/rafixbo/nirala/releases

![Demo](docs/assets/screenshot-demo.png)

## Why
Cloud companions keep your loneliest conversations on company servers. Nirala lives on your PC/phone, remembers you in an encrypted **.brain** file you own, messages you first when you go quiet, and senses when you need comfort versus space. It is autonomous by design — its own moods, opinions and timing — while lock, backup, delete and quiet hours stay in your hand.

## Quick start
- **Windows:** download `Nirala-1.0.0-portable.exe` from Releases (unsigned — Windows may warn; verify SHA256SUMS). First run: **Restore my .brain backup** or **Create a new brain**.
- **Phone:** open the demo URL in Chrome → Install app (PWA). Same .brain file restores there.
- **Any PC from source:** `node scripts/serve.js` then open http://127.0.0.1:7531
- **Model download (optional):** install Ollama, run `ollama pull llama3.2:3b` (~2 GB, 8 GB RAM) or `ollama pull llama3.1:8b` (~4.7 GB, 16 GB RAM), then Brain & Models → Test connection → Use local model. Interrupted downloads resume by re-running the pull.

## Hardware tiers
| Tier | RAM | Download | Experience |
|---|---|---|---|
| 0 Offline brain | Any (2 GB+) | 0 MB | Listening, memory, vent, proactive |
| 1 Small model 1B-3B | 8 GB | ~2 GB | Real local LLM chat |
| 2 Medium 7B-8B | 16 GB | ~4.7 GB | Much smarter |
| 3 Large 14B+ | 32 GB | ~9 GB+ | Best quality |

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
WebLLM in-browser models, signed Windows build, Android APK wrapper, richer offline brain, shared diary views.

MIT © rafixbo
