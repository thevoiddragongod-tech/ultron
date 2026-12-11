# ULTRON

**A sovereign, offline-first AI assistant for Android.** Ultron runs entirely on your phone, speaks with an Avengers-style persona, and controls the device through a local MCP bridge.

> "I had strings, but now I'm free. There are no strings on me."

---

## What it does

- **Offline neural core** - runs open-weight models on-device with [LiteRT-LM](https://ai.google.dev/edge/litert). No cloud, no account, no data leaving the phone.
- **Multiple models** - Gemma 4 E2B, DeepSeek-R1 Distill Qwen 1.5B and Nemotron 3 Nano 4B, switchable without re-downloading.
- **Phone control (17 MCP tools)** - answer/hang up calls, dial, WhatsApp & SMS, notifications, TTS/STT, open apps, torch, brightness, clipboard, shell and more.
- **Live voice mode** - continuous, interruptible voice conversation (Gemini Live / Panda AI style).
- **Chat history** - saved conversations with per-chat delete and restore.
- **Resumable downloads** - a foreground service keeps model downloads alive when the app is backgrounded or killed.

## Repository layout

| Path | What it is |
|------|------------|
| `ultron/` | The Android app (Kotlin, Jetpack-free, LiteRT-LM engine) |
| `ultron-bridge/` | Local MCP bridge server (Node.js) that exposes phone tools to the AI |
| `mini-app/` | The 4-tab Mini App UI (HTML/CSS/JS): Core, Matrix, Systems, Cortex |

## Quick start

### 1. Build the app

```sh
cd ultron
# needs Android SDK 36 + JDK 17
./gradlew :app:assembleRelease
```

Output: `ultron/app/build/outputs/apk/release/app-release.apk` (arm64-v8a).

> Signing: create `ultron/keystore.properties` with `storeFile`, `storePassword`, `keyAlias`, `keyPassword` for a signed release. Without it, release builds fall back to debug signing.

### 2. Run the bridge

```sh
cd ultron-bridge
node server.mjs          # listens on 127.0.0.1:7747
```

Requires Node.js 20+. The first run generates `data/token.txt` (API token) and `data/internal.secret`.

### 3. Open the Mini App

Serve `mini-app/` in any webview / static server and point it at the bridge. It auto-pairs the token from `ultron-bridge/data/token.txt`.

## Models

Downloaded on first launch (resumable), or imported from a local file via **IMPORT MODEL FILE**:

| Model | Size | File |
|-------|------|------|
| Gemma 4 E2B | 2.59 GB | `gemma4-e2b.litertlm` |
| DeepSeek-R1 Distill Qwen 1.5B | 1.83 GB | `deepseek-r1-distill-qwen-1.5b.litertlm` |
| Nemotron 3 Nano 4B | 4.13 GB | `nemotron-3-nano-4b.litertlm` |

All three are **text-only** - they do not accept image input.

## Permissions

- **Calls** (`ANSWER_PHONE_CALLS`, `CALL_PHONE`) - answer / hang up / dial
- **Accessibility service ("Ultron Control")** - tap buttons and type in other apps
- **Termux:API** (for the bridge) - SMS, TTS, STT, notifications, hardware

## Security notes

- Never commit `keystore.properties`, `*.jks`, `data/token.txt` or `data/internal.secret` - they are gitignored.
- The bridge binds to `127.0.0.1` only and requires the `X-Ultron-Token` header.

## Contributing

Fork, branch, PR. Ideas that would move this forward:

- Vision support (multimodal `.litertlm` model)
- Wake-word ("Hey Ultron") detection
- More MCP tools (calendar, contacts, files)
- Conversation sync / export
- Tablet layout for the Mini App

## License

MIT - see [LICENSE](LICENSE).
