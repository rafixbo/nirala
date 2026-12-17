# Research — Nirala

## Logic statement
Problem: AI companions (Replika, Character.AI) keep your most personal conversations on company servers; privacy incidents and policy changes can cut users off from "their" companion and its memory. User: someone who wants a close, remembering companion for lonely moments but will not hand their inner life to a cloud. Why now: small local models (1B-8B) run on ordinary PCs via Ollama/llama.cpp/LM Studio, WebCrypto is everywhere, and local-first is a proven demand (r/LocalLLaMA, r/selfhosted). Nirala exists so the companion, its memory, and its brain file belong to the user alone.

## Competitors
| Product | Model | Memory | Privacy gap |
|---|---|---|---|
| Replika | Cloud subscription | Server-side | Conversations on company servers; features removed by policy changes |
| Character.AI | Cloud | Server-side | Same; account-bound |
| Pi / Nomi / Kindroid | Cloud | Server-side | Same |
| Ollama / LM Studio / llama.cpp | Local LLM runners | None built-in | Great engines, no companion/memory/persona |
| Letta (MemGPT) | Agent memory framework | Developer-oriented | Not an end-user companion; setup heavy |
| **Nirala** | **Local-first companion** | **Encrypted .brain vault** | **No server at all; brain file is portable** |

## Hardware tiers (researched Dec 2026)
- Q4 quantization ≈ 0.6 GB per billion parameters + KV cache overhead.
- 8 GB RAM: 1B-3B models (llama3.2:3b ≈ 2 GB). 16 GB: 7B-8B (≈4.7 GB). 32 GB: 14B+.
- Ollama serves an OpenAI-compatible API on 127.0.0.1:11434; LM Studio on 1234; llama.cpp server on 8080. All bind localhost by default.
- Tier 0 built-in offline brain needs no download and runs on any PC/phone browser.

## Safety research
- Bangladesh crisis resources verified Dec 2026: Kaan Pete Roi 09612-119911 (daily 3pm-3am), emergency 999, NIMH Dhaka 02-9118171.
- Companion framing: friend, not therapist, not romantic partner; AI disclosure always visible; minor-safe defaults.

## Design decisions
- Brain = one encrypted file (.brain, AES-256-GCM, PBKDF2 210k) copyable PC↔phone; sync by file copy only.
- Autonomy by default: own moods/opinions/timing; user keeps only safety/privacy controls (lock, backup/restore/delete, quiet hours/pause, export).
- Online research optional, consent per lookup, topic-only sanitized queries; personal data never sent.
- Agent mode guarded: granted folders only, secret-file guards, diff approval, destructive commands blocked.
