# Architecture

- `src/core.js` — pure, testable core (UMD): memory, extraction, questions, vent/crisis, mutual dynamics, proactive scheduling, human-like sensing, autonomous self, online-research sanitization, agent guards, vault crypto. No network code.
- `public/` — flagship PWA (chat, memory, timeline, journal, agent, models, privacy). Relative assets for GitHub Pages. Service worker caches only same-origin assets.
- `desktop/` — Electron wrapper; GitHub Actions builds a portable unsigned Windows .exe.
- `scripts/serve.js` — zero-dependency local server bound to 127.0.0.1.
- Brain file: `{app:"nirala-vault", kdf, cipher, salt, iv, data}` — the whole state encrypted with the user passphrase. Same file restores on PC (.exe/web) and phone (PWA).
- Only optional network targets: user-configured localhost LLM endpoint (cloud refused in code) and consented Wikipedia research with sanitized topic-only queries.
