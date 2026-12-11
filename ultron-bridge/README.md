# ULTRON Bridge v2.0 — Sovereign Phone AI

Local MCP bridge that lets an AI agent control your phone. Runs on port 7747.
No cloud required for the bridge itself; connect any brain (OpenCode/Claude/Codex CLI, or direct cloud APIs from the Mini App).

## What changed in v2.0

### 1. The Mini App UI actually works now
`~/mini-apps/ultron/index.html` referenced `js/app.js`, but that file **did not exist** — the entire 4-tab UI was a dead shell. It is now implemented (`~/mini-apps/ultron/js/app.js`, v2.0.0 in manifest). All tabs, chat streaming, voice, hardware, memory, routines, settings and permissions are wired.

### 2. New phone-control tools (the "better than Gemini/Jarvis" upgrade)
Added to `tools-spec.mjs`, routed in `server.mjs`, implemented in `hardware.mjs`:

| Tool | What it does |
|------|--------------|
| `phone_call` | `answer` (KEYCODE_CALL), `hangup` (KEYCODE_ENDCALL), `dial` (termux-telephony-call) |
| `phone_message` | `whatsapp` — opens `wa.me` with text, then auto-taps Send via `uiautomator dump` + `input tap`; `sms` via termux-sms-send |
| `phone_notifications` | `list` / `dismiss` via termux-notification-list / -remove |
| `phone_voice` | `listen` (termux-speech-to-text) / `speak` (termux-tts-speak) |
| `phone_apps` | `open` a package or `list` installed apps (pm list packages -3) |

All are exposed through `ultron-mcp.mjs` (17 tools total) and the direct `/api/tools/exec` endpoint.

### 3. Ultron persona directive
`buildContextHeader` now injects a full system directive: Ultron (Avengers), calls the user "boss", **executes immediately without asking questions**, uses phone tools without hesitation, concise and decisive. Voice-mode replies stay short and speakable.

### 4. Bug fixes
- Removed the dead-code ternary in `handleChatStream` (`fullPrompt`).
- WhatsApp tool previously claimed it tapped Send but did not — now it actually attempts `uiautomator` auto-tap and reports honestly if unavailable.
- Version bumped to 2.0.0 across bridge, MCP server, and mini-app manifest.

## Verified
- `node --check` passes on all `.mjs` files and `js/app.js`.
- Health endpoint: `bash status.sh` → `{"ok":true,...}`.
- MCP `tools/list` exposes 17 tools including all 8 `phone_*` tools.
- `phone_apps {action:list, query:whatsapp}` → `{ok:true, packages:["com.whatsapp"]}`.
- End-to-end chat: agent replied "ULTRON CORE ONLINE, BOSS." and independently discovered + invoked `phone_apps` to answer a question (tool trace visible in SSE stream).

## Run
```sh
bash ~/projects/ultron-bridge/start.sh   # start on :7747
bash ~/projects/ultron-bridge/status.sh  # health
bash ~/projects/ultron-bridge/stop.sh    # stop
```

Token: `data/token.txt` (X-Ultron-Token for /api/*). Internal secret: `data/internal.secret`.
MCP config: `agent-env/opencode.json` points OpenCode at `ultron-mcp.mjs`.

## Setup notes
- `phone_notifications list` needs Termux:API notification access granted in Android settings.
- WhatsApp auto-tap uses `uiautomator dump`; if it fails, the tool falls back to "opened with text ready, tap Send".
- To use the Mini App UI, open the ULTRON mini app in AntiGem; it auto-pairs the bridge token from `~/projects/ultron-bridge/data/token.txt`.
