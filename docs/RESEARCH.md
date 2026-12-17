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

## Built-in LLM + GGUF model choice (2026-12-17, v1.2.0)
Requirement: real LLM in the demo/app itself, best multilingual GGUF (all languages, not only Bangla), model download according to hardware, Android APK.

Candidates compared (sizes verified from Hugging Face file metadata 2026-12-17):
| Family | Languages | Licence | Small GGUF Q4_K_M | Verdict |
|---|---|---|---|---|
| **Qwen3** | **100+ languages/dialects** incl. Bangla, Hindi, Urdu, Arabic | Apache-2.0 | 0.6B = 397 MB, 1.7B = 1,107 MB, 4B = 2,497 MB | **Chosen** — broadest language coverage per MB, strong instruction following, 32K-256K context |
| Qwen2.5 | 29 languages | Apache-2.0 (0.5B/1.5B) | 0.5B = 491 MB, 1.5B = 1,117 MB | Good, but fewer languages than Qwen3 at same size |
| Llama-3.2 1B/3B | 8 official languages | Llama licence | 1B Q4_K_M = 808 MB | Weak Bangla/multilingual for size |
| Gemma 3 1B | 140 languages claimed | Gemma licence | Q4_0 = 1,004 MB | Larger, restrictive licence, weaker small-model chat |
| SmolLM2 360M | English-first | Apache-2.0 | ONNX q4f16 = 272 MB | Weak-device fallback only |

Chosen tiers (hardware auto-recommend + manual override):
- Weak (≤4 GB RAM / weak phone): GGUF Qwen3-0.6B Q4_K_M, 397 MB, SHA-256 ac2d9771…; in-browser SmolLM2-360M ONNX 272 MB (WebGPU) / Qwen3-0.6B ONNX 570 MB.
- Mid (6-8 GB+, recommended): GGUF Qwen3-1.7B Q4_K_M, 1,107 MB, SHA-256 b139949c…; in-browser Qwen3-0.6B ONNX 570 MB (WebGPU q4f16) / 618 MB (WASM q8).
- Strong (12 GB+ desktop WebGPU): GGUF Qwen3-4B-Instruct-2507 Q4_K_M, 2,497 MB, SHA-256 3605803b…; in-browser Qwen3-1.7B ONNX 1,426 MB.

Engine: Transformers.js (ONNX) in browser/demo/APK WebView/desktop — WebGPU with WASM fallback, streaming, browser cache, offline after download. GGUF files run in llama.cpp/Ollama on desktop/Android; the app downloads/caches/deletes GGUF and accepts the user's own .gguf. Qwen3 thinking tags are suppressed (/no_think + output filter) for companion chat.
