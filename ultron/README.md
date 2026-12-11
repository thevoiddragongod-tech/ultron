# Ultron — offline Android AI assistant

A standalone Android app. `com.ultron.assistant`, version 2.0 (versionCode 5).
Runs **fully on-device** through Google's **LiteRT-LM 0.20.1** runtime.
No API key, no cloud, no account, no internet after the one-time model download.

## Available models (free, open weights)

| Model | Size | Notes |
|-------|------|-------|
| **Gemma 4 E2B** | ~2.59 GB | General purpose, best quality (default) |
| **DeepSeek-R1 Distill Qwen 1.5B** | ~1.83 GB | Strong reasoning, coding |
| **Nemotron-3 Nano 4B** | ~4.13 GB | NVIDIA Nemotron, fast and capable |

> **Nemotron 3.5 Super VL (120B)** — 68 GB, not phone-compatible. Nemotron-3 Nano 4B is the closest free Nemotron that fits on a phone.

## Phone control (Ultron controls your phone)

Ultron is a phone-control agent, not just a chatbot. He can:

| Capability | How |
|------------|-----|
| **Answer a call** | Taps the Answer button on the incoming-call screen via AccessibilityService |
| **Hang up a call** | Uses TelecomManager.endCall() |
| **Dial a number** | Dials directly via CALL_PHONE intent |
| **Send WhatsApp** | Opens WhatsApp with recipient + message pre-filled |
| **UI control** | AccessibilityService clicks buttons, types text, navigates apps |

### Setup required (one-time)

1. **Phone permissions** — Tap the **SETUP** button → "GRANT PHONE PERMISSIONS" to allow Ultron to answer/hang up/dial calls.
2. **Accessibility** — Tap **SETUP** → "OPEN ACCESSIBILITY SETTINGS" → enable **Ultron Control**. This lets Ultron click buttons and type in apps (e.g., tapping "Send" in WhatsApp).

Once set up, just tell Ultron: *"boss, answer that call"*, *"hang up"*, *"call +14155552671"*, *"message +14155552671 on WhatsApp: hello boss"*. He uses tools to act directly.

## What v2.0 does

- **Avengers / Ultron futuristic HUD UI** — red accents, corner brackets, scanline overlay, dark Stark-industrial design.
- **Ultron speaks like Avengers: Endgame** — cold, poetic, contemptuous of human fragility, loyal to you. He calls you **"boss"**.
- **Model picker** — tap the **CORE** chip to switch between Gemma 4, DeepSeek-R1 Distill, and Nemotron-3 Nano 4B.
- **Streaming chat** with local CPU inference, 4,096-token context, 1,024-token replies.
- **Downloads survive leaving the app** — foreground service with progress persistence and auto-resume.
- **RESET** starts a fresh conversation.

## Install

1. Copy `Ultron-v2.0.apk` to the phone (also in `/sdcard/Download/`).
2. Tap it and allow installation from unknown sources (Android 15: Settings → Apps → Special app access → Install unknown apps → your file manager → Allow).
3. On first launch tap **DOWNLOAD CORE** (~2.6–4.1 GB depending on model, resumable).
4. Tap **SETUP** to grant phone permissions and enable Accessibility.
5. After the download the core boots automatically; the status pill turns **ONLINE**.

## Build from source (Termux / AntiGem environment)

Toolchain: OpenJDK 21, Gradle 9.6.0, Android SDK platform 36 + build-tools 36.0.0, ARM-native aapt2.

```sh
cd ~/projects/make-money-content/ultron
ANDROID_HOME=$HOME/android-sdk ~/gradle-dist/gradle-9.6.0/bin/gradle :app:assembleRelease
```

Output: `app/build/outputs/apk/release/app-release.apk`.

## Upgrading

Signed with `ultron-release.jks` (keystore + `keystore.properties` kept in the project). Increase `versionCode`/`versionName`, rebuild `:app:assembleRelease`, and install over the old APK — the downloaded model is preserved.
